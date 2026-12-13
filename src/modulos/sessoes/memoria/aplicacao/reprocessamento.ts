/**
 * O reprocessamento da memória da persona no encerramento da demanda: a própria persona revisa a pasta `memoria/` com as
 * entradas pendentes; no sucesso, a diferença da pasta para a memória atual vira uma versão por arquivo e as entradas
 * ficam incorporadas, tudo numa transação. A falha, da execução ou do resultado, não grava nada além dela mesma, e as
 * entradas seguem pendentes para o reprocessamento seguinte.
 */
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { encontrado, ErroDeRegra, mensagem } from "../../../../shared/nucleo/erros.ts";
import { motivo } from "../../../../shared/nucleo/primitivos.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";
import { buscarPersona, type Persona } from "../../personas/publico.ts";
import { inserirReprocessamentoDaMemoria, incorporarEntradasDaMemoria } from "../armazenamento/entradas.ts";
import { inserirVersaoDaMemoria } from "../armazenamento/memoria.ts";
import { ConteudoDoArquivoDaMemoria, nomeValidoDoArquivoDaMemoria } from "../nucleo/memoria.ts";
import { ARQUIVO_DAS_PENDENTES } from "./entrega_da_memoria.ts";
import { listarMemoriaDaPersona } from "./memoria_da_persona.ts";
import { listarEntradasDaPersona } from "./registro_de_entradas.ts";

/** O que a execução da persona deixou: a pasta com a memória revisada, ou o motivo de a execução ter falhado. */
export type ExecucaoDoReprocessamento =
  { execucao_id: string; pastaDaMemoria: string } | { execucao_id?: string; falha: string };

/** Roda a persona sobre a própria memória e devolve o que ela deixou; quem roda é quem conhece as Sessões. */
type ExecutarReprocessamentoDaPersona = (persona: Persona) => Promise<ExecucaoDoReprocessamento>;

interface PedidoDeReprocessamentoDaDemanda {
  demanda_id: string;
  /** As personas que atuaram na demanda; só reprocessa a que tem entradas pendentes, de qualquer demanda. */
  personasQueAtuaram: readonly number[];
  relogio: Relogio;
  executar: ExecutarReprocessamentoDaPersona;
}

interface MudancaNaMemoria {
  arquivo: string;
  conteudo?: string;
}

function exigirPastaDaMemoriaQueSejaDiretorioReal(pastaDaMemoria: string): void {
  if (!lstatSync(pastaDaMemoria, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ErroDeRegra(
      `a pasta da memória ${JSON.stringify(pastaDaMemoria)} não é um diretório real`,
      "mantenha memoria/ como pasta comum, sem apagá-la nem trocá-la por link simbólico ou arquivo",
    );
  }
}

function mudancasDaPastaSobreAMemoria(
  banco: DatabaseSync,
  personaId: number,
  pastaDaMemoria: string,
): MudancaNaMemoria[] {
  exigirPastaDaMemoriaQueSejaDiretorioReal(pastaDaMemoria);
  const naPasta = new Map(
    readdirSync(pastaDaMemoria, { withFileTypes: true })
      .filter(({ name }) => name !== ARQUIVO_DAS_PENDENTES)
      .map((entrada) => {
        const nome = entrada.name;
        if (!entrada.isFile()) {
          throw new ErroDeRegra(
            `a entrada ${JSON.stringify(nome)} da pasta da memória não é um arquivo regular`,
            "deixe só arquivos .md comuns na pasta, sem links simbólicos nem pastas",
          );
        }
        return nome;
      })
      .map((nome) => [
        nomeValidoDoArquivoDaMemoria(nome),
        ConteudoDoArquivoDaMemoria.parse(readFileSync(join(pastaDaMemoria, nome), "utf8")),
      ]),
  );
  const atuais = new Map(
    listarMemoriaDaPersona(banco, personaId)
      .filter(({ arquivo }) => arquivo !== ARQUIVO_DAS_PENDENTES)
      .map(({ arquivo, conteudo }) => [arquivo, conteudo]),
  );
  return [
    ...[...naPasta]
      .filter(([arquivo, conteudo]) => atuais.get(arquivo) !== conteudo)
      .map(([arquivo, conteudo]) => ({ arquivo, conteudo })),
    ...[...atuais.keys()].filter((arquivo) => !naPasta.has(arquivo)).map((arquivo) => ({ arquivo })),
  ];
}

function gravarMemoriaReprocessada(
  banco: DatabaseSync,
  persona: Persona,
  pendentes: readonly { id: number }[],
  execucao: { execucao_id: string; pastaDaMemoria: string },
  { demanda_id, relogio }: PedidoDeReprocessamentoDaDemanda,
): void {
  const mudancas = mudancasDaPastaSobreAMemoria(banco, persona.id, execucao.pastaDaMemoria);
  const em = relogio.agora();
  escrever(banco, () => {
    const { id } = inserirReprocessamentoDaMemoria(banco, {
      persona_id: persona.id,
      demanda_id,
      execucao_id: execucao.execucao_id,
      resultado: "sucesso",
      em,
    });
    for (const mudanca of mudancas) {
      inserirVersaoDaMemoria(banco, {
        persona_id: persona.id,
        ...mudanca,
        origem: "reprocessamento",
        referencia: demanda_id,
        em,
      });
    }
    incorporarEntradasDaMemoria(
      banco,
      pendentes.map((entrada) => entrada.id),
      id,
    );
  });
}

async function reprocessarMemoriaDaPersona(
  banco: DatabaseSync,
  persona: Persona,
  pendentes: readonly { id: number }[],
  pedido: PedidoDeReprocessamentoDaDemanda,
): Promise<void> {
  let execucaoId: string | undefined;
  try {
    const execucao = await pedido.executar(persona);
    execucaoId = execucao.execucao_id;
    if ("falha" in execucao) throw new Error(execucao.falha);
    gravarMemoriaReprocessada(banco, persona, pendentes, execucao, pedido);
  } catch (erro) {
    inserirReprocessamentoDaMemoria(banco, {
      persona_id: persona.id,
      demanda_id: pedido.demanda_id,
      ...(execucaoId !== undefined && { execucao_id: execucaoId }),
      resultado: "falha",
      motivo: motivo(mensagem(erro)),
      em: pedido.relogio.agora(),
    });
  }
}

/**
 * Reprocessa, uma persona por vez, a memória de cada persona de `personasQueAtuaram` que tem entradas pendentes; a persona
 * sem pendentes não roda, e a falha de uma fica registrada sem impedir as outras.
 */
export async function reprocessarMemoriasDaDemanda(
  banco: DatabaseSync,
  pedido: PedidoDeReprocessamentoDaDemanda,
): Promise<void> {
  for (const personaId of new Set(pedido.personasQueAtuaram)) {
    const persona = encontrado(
      buscarPersona(banco, personaId),
      `não existe a persona ${String(personaId)}`,
      "liste as personas",
    );
    const pendentes = listarEntradasDaPersona(banco, personaId).filter(
      (entrada) => entrada.reprocessamento_id === undefined,
    );
    if (pendentes.length > 0) await reprocessarMemoriaDaPersona(banco, persona, pendentes, pedido);
  }
}
