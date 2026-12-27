/** Os comentários do PR da rodada: a correção de cada um, a gravação dele e o que sustenta a resposta a ele. */
import type { DatabaseSync } from "node:sqlite";
import { formatarRodadaRef } from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  type ComentarioDoPR,
  comInstrucaoParaComentarioSemMudanca,
  gravarComentarioDoPR,
  lerComentariosDoPR,
} from "../../../processo/publico.ts";
import type { ProblemasDoPR } from "../../../../repositorio/publico.ts";
import { descricaoDosComentariosAbertos } from "../verificacoes/publico.ts";
import {
  commitsDosTickets,
  encerrarRespostasDasThreadsResolvidas,
  type FundamentoDaResposta,
  proporRespostas,
  ultimaFalaDoTicket,
} from "../encerrar_demanda/respostas_aos_comentarios.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

type ComentarioAberto = ProblemasDoPR["comentariosAbertos"][number];

export const correcaoDoComentario = (
  ref: { demanda_id: string; rodada_id: number },
  urlDoPR: string,
  comentario: ComentarioAberto,
) => ({
  titulo: `Corrigir o comentário de ${comentario.autor} no PR da ${formatarRodadaRef(ref)}`,
  descricao: comInstrucaoParaComentarioSemMudanca(descricaoDosComentariosAbertos(urlDoPR, [comentario])),
});

export function gravarComentarioDaRodada(
  banco: DatabaseSync,
  destino: { demanda_id: string; rodada_id: number; pr: number; ticket_id: number },
  { id: thread, ...comentario }: ComentarioAberto,
): void {
  gravarComentarioDoPR(banco, { ...comentario, ...destino, thread, estado: "aberto" });
}

export const comentariosNaoPostadosDaRodada = (
  banco: DatabaseSync,
  ag: AgregadoDemanda,
  rodada_id: number,
): ComentarioDoPR[] =>
  ag.pull_requests
    .filter((pr) => pr.rodada_id === rodada_id)
    .flatMap((pr) => lerComentariosDoPR(banco, ag.demanda.id, pr.numero))
    .filter((c) => c.estado !== "postada");

export const corrigeComentarioDaRodada = (
  banco: DatabaseSync,
  ag: AgregadoDemanda,
  { ticket_id, rodada_id }: { ticket_id: number; rodada_id?: number },
): boolean =>
  comentariosNaoPostadosDaRodada(banco, ag, Number(rodada_id)).some(
    (c) => c.ticket_id === ticket_id || c.ticket_da_reprovacao_id === ticket_id,
  );

/** Há resposta proposta esperando o aval e nenhuma reescrita pedida. */
export const esperaSoOAuditor = (comentarios: readonly ComentarioDoPR[]): boolean =>
  comentarios.some((c) => c.estado === "proposta") &&
  !comentarios.some((c) => c.estado === "aberto" && c.indicacao !== undefined);

/** A resposta se apoia nas correções da rodada desde a que o comentário gerou. */
function fundamentoDaRodada(
  deps: Pick<ModulosDoCiclo, "banco" | "sessoes" | "repositorio">,
  ag: AgregadoDemanda,
  { rodada_id, ticket_id }: ComentarioDoPR,
): FundamentoDaResposta {
  const correcoes = ag.tickets.filter(
    (t) => t.rodada_id === rodada_id && t.etapa === "implementar" && t.ticket_id >= Number(ticket_id),
  );
  const falas = correcoes.map((t) => ultimaFalaDoTicket(deps, ag.demanda.id, t.ticket_id));
  const ids = new Set(correcoes.map((t) => t.ticket_id));
  return {
    shas: commitsDosTickets(deps, ag.demanda.id, (id) => ids.has(id)),
    parecer: falas.flatMap((f) => f.mensagem ?? []).join("\n\n") || "o agente não registrou justificativa",
    execucao: falas.flatMap((f) => f.execucao ?? []).at(-1),
  };
}

/** Separa as threads abertas nas novas, que viram correção, e nas já tratadas, que ganham resposta proposta. */
export async function responderThreadsDaRodada(
  deps: Pick<ModulosDoCiclo, "banco" | "sessoes" | "repositorio">,
  ag: AgregadoDemanda,
  projeto: ProjetoConduzido,
  pr: number,
  abertas: readonly ComentarioAberto[],
) {
  const gravados = lerComentariosDoPR(deps.banco, ag.demanda.id, pr);
  encerrarRespostasDasThreadsResolvidas(deps.banco, gravados, [...abertas]);
  const tratados = abertas.flatMap(({ id }) => gravados.find((g) => g.thread === id && g.estado !== "postada") ?? []);
  return {
    novas: abertas.filter(({ id }) => tratados.every((t) => t.thread !== id)),
    respostas: await proporRespostas(deps, ag, projeto, tratados, fundamentoDaRodada),
  };
}
