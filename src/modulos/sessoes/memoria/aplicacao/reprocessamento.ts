/**
 * O reprocessamento da memória da persona no encerramento da demanda: a própria persona revisa o `memoria.md` da pasta
 * `memoria/`, com as entradas pendentes; no sucesso, a diferença para a memória atual vira uma versão e as entradas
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
import { ARQUIVO_DA_MEMORIA, ConteudoDoArquivoDaMemoria } from "../nucleo/memoria.ts";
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
  /** As personas que atuaram na demanda; todas são reprocessadas, e as entradas pendentes, de qualquer demanda, entram. */
  personasQueAtuaram: readonly number[];
  relogio: Relogio;
  executar: ExecutarReprocessamentoDaPersona;
}

function exigirPastaDaMemoriaQueSejaDiretorioReal(pastaDaMemoria: string): void {
  if (!lstatSync(pastaDaMemoria, { throwIfNoEntry: false })?.isDirectory()) {
    throw new ErroDeRegra(
      `a pasta da memória ${JSON.stringify(pastaDaMemoria)} não é um diretório real`,
      "mantenha memoria/ como pasta comum, sem apagá-la nem trocá-la por link simbólico ou arquivo",
    );
  }
}

function novoConteudoDaMemoriaNaPasta(
  banco: DatabaseSync,
  personaId: number,
  pastaDaMemoria: string,
): string | undefined {
  exigirPastaDaMemoriaQueSejaDiretorioReal(pastaDaMemoria);
  const entradas = readdirSync(pastaDaMemoria, { withFileTypes: true }).filter(
    ({ name }) => name !== ARQUIVO_DAS_PENDENTES,
  );
  const alheia = entradas.find(({ name }) => name !== ARQUIVO_DA_MEMORIA);
  if (alheia !== undefined) {
    throw new ErroDeRegra(
      `a pasta da memória tem ${JSON.stringify(alheia.name)}, e a memória só tem o ${ARQUIVO_DA_MEMORIA}`,
      `deixe só o ${ARQUIVO_DA_MEMORIA} na pasta, sem criar outros arquivos, pastas nem links simbólicos`,
    );
  }
  if (!entradas.some((entrada) => entrada.isFile())) {
    throw new ErroDeRegra(
      `o ${ARQUIVO_DA_MEMORIA} não está na pasta da memória como arquivo regular`,
      `mantenha o ${ARQUIVO_DA_MEMORIA} na pasta, sem apagá-lo nem trocá-lo por link simbólico`,
    );
  }
  const conteudo = ConteudoDoArquivoDaMemoria.parse(readFileSync(join(pastaDaMemoria, ARQUIVO_DA_MEMORIA), "utf8"));
  const atual = listarMemoriaDaPersona(banco, personaId).find(({ arquivo }) => arquivo === ARQUIVO_DA_MEMORIA);
  return atual?.conteudo === conteudo ? undefined : conteudo;
}

function gravarMemoriaReprocessada(
  banco: DatabaseSync,
  persona: Persona,
  pendentes: readonly { id: number }[],
  execucao: { execucao_id: string; pastaDaMemoria: string },
  { demanda_id, relogio }: PedidoDeReprocessamentoDaDemanda,
): void {
  const novoConteudo = novoConteudoDaMemoriaNaPasta(banco, persona.id, execucao.pastaDaMemoria);
  const em = relogio.agora();
  escrever(banco, () => {
    const { id } = inserirReprocessamentoDaMemoria(banco, {
      persona_id: persona.id,
      demanda_id,
      execucao_id: execucao.execucao_id,
      resultado: "sucesso",
      em,
    });
    if (novoConteudo !== undefined) {
      inserirVersaoDaMemoria(banco, {
        persona_id: persona.id,
        arquivo: ARQUIVO_DA_MEMORIA,
        conteudo: novoConteudo,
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
 * Reprocessa, uma persona por vez, a memória de cada persona de `personasQueAtuaram`, com ou sem entradas pendentes; a
 * falha de uma fica registrada sem impedir as outras.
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
    await reprocessarMemoriaDaPersona(banco, persona, pendentes, pedido);
  }
}
