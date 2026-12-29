/**
 * O reprocessamento da memória da persona no encerramento da demanda: a própria persona reflete sobre o trabalho e grava
 * o que aprendeu com as ferramentas `refletir` e `aprender`, cada chamada atômica. No sucesso da execução, as entradas
 * pendentes ficam incorporadas ao reprocessamento; na falha, seguem pendentes para o seguinte, e o que as ferramentas já
 * gravaram continua gravado.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { encontrado, mensagem } from "../../../../shared/nucleo/erros.ts";
import { motivo } from "../../../../shared/nucleo/primitivos.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";
import { buscarPersona, type Persona } from "../../personas/publico.ts";
import { inserirReprocessamentoDaMemoria, incorporarEntradasDaMemoria } from "../armazenamento/entradas.ts";
import { listarEntradasDaPersona } from "./registro_de_entradas.ts";

/** O que a execução da persona deixou: a execução que terminou, ou o motivo de ela ter falhado. */
export type ExecucaoDoReprocessamento = { execucao_id: string } | { execucao_id?: string; falha: string };

/** Roda a persona sobre a própria memória e devolve o que ela deixou; quem roda é quem conhece as Sessões. */
type ExecutarReprocessamentoDaPersona = (persona: Persona) => Promise<ExecucaoDoReprocessamento>;

interface PedidoDeReprocessamentoDaDemanda {
  demanda_id: string;
  /** As personas que atuaram na demanda; todas são reprocessadas, e as entradas pendentes, de qualquer demanda, entram. */
  personasQueAtuaram: readonly number[];
  relogio: Relogio;
  executar: ExecutarReprocessamentoDaPersona;
}

function incorporarPendentesDoReprocessamentoComSucesso(
  banco: DatabaseSync,
  persona: Persona,
  pendentes: readonly { id: number }[],
  execucaoId: string,
  { demanda_id, relogio }: PedidoDeReprocessamentoDaDemanda,
): void {
  escrever(banco, () => {
    const { id } = inserirReprocessamentoDaMemoria(banco, {
      persona_id: persona.id,
      demanda_id,
      execucao_id: execucaoId,
      resultado: "sucesso",
      em: relogio.agora(),
    });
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
    incorporarPendentesDoReprocessamentoComSucesso(banco, persona, pendentes, execucao.execucao_id, pedido);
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
 * Reprocessa, uma persona por vez, a memória de cada persona ativa de `personasQueAtuaram`, com ou sem entradas
 * pendentes; a falha de uma fica registrada sem impedir as outras. As entradas da persona deletada seguem pendentes.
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
    if (persona.deletada_em !== undefined) continue;
    const pendentes = listarEntradasDaPersona(banco, personaId).filter(
      (entrada) => entrada.reprocessamento_id === undefined,
    );
    await reprocessarMemoriaDaPersona(banco, persona, pendentes, pedido);
  }
}
