/** Os comentários abertos do PR da rodada: a correção de cada um e a gravação dele com o ticket que o corrige. */
import type { DatabaseSync } from "node:sqlite";
import { formatarRodadaRef } from "../../../etapas/publico.ts";
import { gravarComentarioDoPR } from "../../../processo/publico.ts";
import type { ProblemasDoPR } from "../../../../repositorio/publico.ts";
import { descricaoDosComentariosAbertos } from "../verificacoes/publico.ts";

type ComentarioAberto = ProblemasDoPR["comentariosAbertos"][number];

export const correcaoDoComentario = (
  ref: { demanda_id: string; rodada_id: number },
  urlDoPR: string,
  comentario: ComentarioAberto,
) => ({
  titulo: `Corrigir o comentário de ${comentario.autor} no PR da ${formatarRodadaRef(ref)}`,
  descricao: descricaoDosComentariosAbertos(urlDoPR, [comentario]),
});

export function gravarComentarioDaRodada(
  banco: DatabaseSync,
  destino: { demanda_id: string; rodada_id: number; pr: number; ticket_id: number },
  { id: thread, ...comentario }: ComentarioAberto,
): void {
  gravarComentarioDoPR(banco, { ...comentario, ...destino, thread, estado: "aberto" });
}
