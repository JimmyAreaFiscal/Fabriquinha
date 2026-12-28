/**
 * O serviço de longa duração (F4 §2, §4, §7): a porta como trava de instância única e o web (F7 §4), o reinício que
 * encerra as execuções de uma instância anterior, o agendador e o "Executar agora" da demanda.
 */
import { rmSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { ErroDeRegra, existe, mensagem } from "../../shared/nucleo/erros.ts";
import { relogioDoSistema } from "../../shared/nucleo/relogio.ts";
import { abrirBancoDaFabriquinha, demandasDoCicloDeVida, montarDemandasDoBanco } from "./banco_da_fabriquinha.ts";
import { comprimirAnexosAntigos } from "../../shared/armazenamento/compressao_dos_anexos_antigos.ts";
import { garantirPacoteDoAgente } from "./pacote_do_agente.ts";
import { noLog } from "../../shared/infra/registro.ts";
import { servirWeb } from "./api/servidor.ts";
import {
  anexosDeTexto,
  type CicloDeVida,
  montarCicloDeVida,
  type MotivoDeRecusa,
} from "../../modulos/ciclo_de_vida/publico.ts";
import {
  calcularVetoresPendentes,
  type ModeloDeSemelhanca,
  modeloDeSemelhancaLocal,
  montarSessoesDeAgente,
  type SessoesDeAgente,
} from "../../modulos/sessoes/publico.ts";
import { montarRepositorio, type RepositorioDoProjeto } from "../../modulos/repositorio/publico.ts";
import type { AmbientesDoServico } from "./api/rotas.ts";
import { montarAmbientesDoServico } from "./ambientes_do_servico.ts";

/** @testes tipo que o teste usa para montar a entrada */
export interface Servico {
  banco: DatabaseSync;
  /** A porta em que o serviço escuta: a pedida, ou a que ele escolheu na porta 0. */
  porta: number;
  /** O "Executar agora" do ticket de uma demanda: mesma seleção e limite do ciclo; o Despacho que recusa devolve o motivo. */
  executarAgora(ref: { demanda_id: string; ticket_id: number }): Promise<MotivoDeRecusa | undefined>;
  /** Quando o agendador procura trabalho de novo, se estiver ligado (F7 §4.4, Configuração). */
  proximaBusca(): Date;
  parar(): Promise<void>;
}

/** A porta do serviço e trava de instância única: `$FABRIQUINHA_PORTA`, padrão 4317 (F4 §10). */
/** @testes o teste confere a leitura da porta do ambiente */
export const portaDoServico = (env: NodeJS.ProcessEnv = process.env): number => Number(env.FABRIQUINHA_PORTA || 4317);

function calcularVetoresEmSegundoPlano(
  banco: DatabaseSync,
  modelo: ModeloDeSemelhanca,
  registrarErro: (erro: unknown) => void,
): { parar(): Promise<void> } {
  const interrupcao = new AbortController();
  const interrompido = new Promise<void>((pronto) => {
    interrupcao.signal.addEventListener("abort", () => {
      pronto();
    });
  });
  const calculo = Promise.race([
    calcularVetoresPendentes(banco, modelo, { sinal: interrupcao.signal }),
    interrompido,
  ]).catch((erro: unknown) => {
    registrarErro(`os vetores dos fatos da memória não foram calculados: ${mensagem(erro)}`);
  });
  return {
    parar() {
      interrupcao.abort();
      return calculo;
    },
  };
}

/**
 * Sobe o serviço: ocupa `127.0.0.1:<portaDoServico>` como trava de instância única antes de tocar no banco (uma
 * segunda instância, mesmo de versão mais nova, sai com erro sem migrar nada), abre o banco, encerra as execuções da
 * instância anterior e liga o agendador. A porta 0 escolhe uma livre, sem a trava, e o `web.url` leva a escolhida: os
 * testes sobem várias instâncias juntas sem disputar porta. Antes da porta, garante o CLI do agente em
 * `pastaDoPacote` (a pasta bin do pacote-pi): sem ele os agentes rodam sem poder submeter evidências, então a falha
 * em gerá-lo impede a subida.
 */
export async function iniciarServico(raiz: string, pastaDoPacote: string): Promise<Servico> {
  const pedida = portaDoServico();
  await garantirPacoteDoAgente(join(pastaDoPacote, "fabriquinha")).catch((erro: unknown) => {
    throw new ErroDeRegra(`não foi possível gerar o CLI do agente (pacote-pi/bin/fabriquinha): ${mensagem(erro)}`);
  });
  const relogio = relogioDoSistema;
  const modelo = modeloDeSemelhancaLocal({
    pasta: join(raiz, "modelos"),
    baixar: process.env.FABRIQUINHA_SEM_DOWNLOAD_DO_MODELO !== "1",
  });
  const noLogDoServico = (erro: unknown): void => {
    noLog(erro, relogio);
  };
  const web = createServer();
  await new Promise<void>((pronto, falhou) => {
    web.once("error", (erro) => {
      falhou(
        new ErroDeRegra(
          `a Fabriquinha não conseguiu abrir 127.0.0.1:${String(pedida)}: ${erro.message}`,
          "se outra Fabriquinha já está rodando, use-a; senão, libere a porta ou troque FABRIQUINHA_PORTA",
        ),
      );
    });
    web.listen(pedida, "127.0.0.1", pronto);
  });
  const { port: porta } = web.address() as AddressInfo;
  let aberto: DatabaseSync | undefined;
  let ambientesMontados: AmbientesDoServico | undefined;
  let repositorioMontado: RepositorioDoProjeto | undefined;
  let cicloMontado: CicloDeVida | undefined;
  let sessoesDaSubida: SessoesDeAgente | undefined;
  try {
    aberto = abrirBancoDaFabriquinha(raiz);
    ambientesMontados = await montarAmbientesDoServico({
      banco: aberto,
      raiz,
      porta,
      registrarErro: noLogDoServico,
      relogio,
    });
    const bancoAberto = aberto;
    const gestaoDosAmbientes = ambientesMontados.gestao;
    const demandasDoBanco = montarDemandasDoBanco(aberto);
    // ponytail: o projeto cuja varredura falha (remoto fora do ar) é tentado de novo a cada intervalo, com uma linha de
    // log em cada; guardar a última tentativa se o log incomodar.
    repositorioMontado = montarRepositorio({
      banco: aberto,
      ambientes: gestaoDosAmbientes,
      varredura: {
        projetos: () => demandasDoBanco.projetos(),
        cadencia: () => existe(cicloMontado, "o Ciclo de Vida ainda não subiu", "espere a subida").configuracao(),
        relogio,
        registrarErro: noLogDoServico,
      },
    });
    cicloMontado = await montarCicloDeVida({
      banco: aberto,
      demandas: demandasDoCicloDeVida,
      ambientes: gestaoDosAmbientes,
      repositorio: repositorioMontado,
      relogio,
      modelo,
      registrarErro: noLogDoServico,
      subirSessoes: async (subida) =>
        (sessoesDaSubida = await montarSessoesDeAgente({
          banco: bancoAberto,
          ambientes: gestaoDosAmbientes,
          urlDaApi: `http://127.0.0.1:${String(porta)}`,
          catalogo: { relogio, registrarErro: noLogDoServico },
          subida,
        })),
    });
    web.on(
      "request",
      servirWeb({
        banco: aberto,
        raiz,
        porta,
        cicloDeVida: cicloMontado,
        ambientes: ambientesMontados,
        demandas: demandasDoBanco,
        repositorio: repositorioMontado,
        relogio,
        registrarErro: noLogDoServico,
      }),
    );
  } catch (error_) {
    await cicloMontado?.parar();
    await repositorioMontado?.parar();
    await ambientesMontados?.gestao.parar();
    aberto?.close();
    web.close();
    throw error_;
  }
  const banco = aberto;
  const ambientes = ambientesMontados.gestao;
  const repositorio = repositorioMontado;
  const cicloDeVida = cicloMontado;
  const sessoes = existe(sessoesDaSubida, "a subida não montou as Sessões", "confira a montagem");
  const interrupcaoDaCompressao = new AbortController();
  const compressaoDosAnexosAntigos = comprimirAnexosAntigos(
    banco,
    anexosDeTexto(banco),
    noLogDoServico,
    interrupcaoDaCompressao.signal,
  )
    .then(({ convertidos, bytesLiberados }) => {
      if (convertidos > 0) {
        noLogDoServico(
          `anexos de texto convertidos para zstd: ${String(convertidos)} arquivos, ${String(bytesLiberados)} bytes liberados`,
        );
      }
    })
    .catch(noLogDoServico);
  const vetoresDosFatos = calcularVetoresEmSegundoPlano(banco, modelo, noLogDoServico);

  function executarAgoraDaDemanda(ref: { demanda_id: string; ticket_id: number }): Promise<MotivoDeRecusa | undefined> {
    try {
      return Promise.resolve(cicloDeVida.executarAgora(ref)).then((recusa) => recusa ?? undefined);
    } catch (error_) {
      const erro = error_ as Error;
      return Promise.reject(erro);
    }
  }

  return {
    banco,
    porta,
    executarAgora: executarAgoraDaDemanda,
    proximaBusca: () => new Date(cicloDeVida.proximaBusca()),
    async parar() {
      interrupcaoDaCompressao.abort();
      const paradaDosVetores = vetoresDosFatos.parar();
      const paradaDoCiclo = cicloDeVida.parar();
      const paradaDasSessoes = sessoes.parar();
      const fechou = new Promise((pronto) => web.close(pronto));
      web.closeAllConnections();
      await fechou;
      rmSync(join(raiz, "web.url"), { force: true });
      await repositorio.parar();
      await ambientes.parar();
      await paradaDoCiclo;
      await paradaDasSessoes;
      await compressaoDosAnexosAntigos;
      await paradaDosVetores;
      banco.close();
    },
  };
}
