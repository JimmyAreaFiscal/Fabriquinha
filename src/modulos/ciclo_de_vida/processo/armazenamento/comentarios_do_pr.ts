/** O único SQL de `comentario_do_pr`: os comentários dos PRs que a demanda guarda e a resposta a cada um. */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { DemandaId } from "../../../../shared/nucleo/demanda/demanda_id.ts";
import { Id } from "../../../../shared/nucleo/primitivos.ts";
import { semNulos } from "../../../../shared/armazenamento/linhas/diferenca_do_agregado.ts";

export const ComentarioDoPR = z.strictObject({
  demanda_id: DemandaId,
  pr: Id,
  thread: z.string().min(1),
  autor: z.string(),
  texto: z.string(),
  arquivo: z.string().optional(),
  linha: z.number().int().optional(),
  url: z.string(),
  problema: Id.optional(),
  rodada_id: Id.optional(),
  ticket_id: Id.optional(),
  ticket_da_reprovacao_id: Id.optional(),
  resposta: z.string().optional(),
  desfecho: z.enum(["corrigido", "nao_corrigido"]).optional(),
  indicacao: z.string().optional(),
  estado: z.enum(["aberto", "proposta", "aceita", "respondida", "postada"]),
});
export type ComentarioDoPR = z.infer<typeof ComentarioDoPR>;

/** Os comentários do PR `pr` da demanda, na ordem em que foram gravados pela primeira vez. */
export const lerComentariosDoPR = (banco: DatabaseSync, demandaId: string, pr: number): ComentarioDoPR[] =>
  banco
    .prepare("SELECT * FROM comentario_do_pr WHERE demanda_id = ? AND pr = ? ORDER BY rowid")
    .all(demandaId, pr)
    .map((linha) => ComentarioDoPR.parse(semNulos(linha)));

/** Grava o comentário novo ou substitui o que a mesma thread do PR já tinha. */
export function gravarComentarioDoPR(banco: DatabaseSync, comentario: ComentarioDoPR): void {
  const c = ComentarioDoPR.parse(comentario);
  banco
    .prepare(
      `INSERT INTO comentario_do_pr
         (demanda_id, pr, thread, autor, texto, arquivo, linha, url, problema, rodada_id, ticket_id,
          ticket_da_reprovacao_id, resposta, desfecho, indicacao, estado)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (demanda_id, pr, thread) DO UPDATE SET
         autor = excluded.autor, texto = excluded.texto, arquivo = excluded.arquivo, linha = excluded.linha,
         url = excluded.url, problema = excluded.problema, rodada_id = excluded.rodada_id,
         ticket_id = excluded.ticket_id, ticket_da_reprovacao_id = excluded.ticket_da_reprovacao_id,
         resposta = excluded.resposta,
         desfecho = excluded.desfecho, indicacao = excluded.indicacao, estado = excluded.estado`,
    )
    .run(
      c.demanda_id,
      c.pr,
      c.thread,
      c.autor,
      c.texto,
      c.arquivo ?? null,
      c.linha ?? null,
      c.url,
      c.problema ?? null,
      c.rodada_id ?? null,
      c.ticket_id ?? null,
      c.ticket_da_reprovacao_id ?? null,
      c.resposta ?? null,
      c.desfecho ?? null,
      c.indicacao ?? null,
      c.estado,
    );
}

/** Na remoção do projeto: os comentários das `demandaIds`; vem antes de apagar os problemas, de que dependem. */
export const apagarComentariosDoPRDasDemandas = (banco: DatabaseSync, demandaIds: readonly string[]): void => {
  banco
    .prepare("DELETE FROM comentario_do_pr WHERE demanda_id IN (SELECT value FROM json_each(?))")
    .run(JSON.stringify(demandaIds));
};
