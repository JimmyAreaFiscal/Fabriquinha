/**
 * Os fatos da memória de cada persona (tabelas `fato_memoria_persona`, `fato_memoria_persona_busca` e
 * `lembranca_memoria_persona`). A regra de negócio é da aplicação: aqui só se lê e se grava.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { FatoLembrado, LembrancaDoFato, NovoFato } from "../nucleo/fato.ts";

/**
 * Grava o fato ativo e o devolve com o número que recebeu; o gatilho do banco o põe no índice de busca.
 * @testes os testes semeiam os fatos que a consulta devolve
 */
export function inserirFato(banco: DatabaseSync, novo: NovoFato): number {
  const { lastInsertRowid } = instrucaoPreparada(
    banco,
    `INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, ticket_id, execucao_id, em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    novo.persona_id,
    novo.fato,
    novo.resultado,
    novo.conclusao,
    novo.justificativa,
    novo.demanda_id,
    novo.ticket_id ?? null,
    novo.execucao_id ?? null,
    novo.em,
  );
  return Number(lastInsertRowid);
}

/** Os fatos ativos da persona que casam com a `consulta` FTS5, os mais parecidos primeiro, até `limite`. */
export const buscarFatosAtivosDaPersona = (
  banco: DatabaseSync,
  personaId: number,
  consulta: string,
  limite: number,
): FatoLembrado[] =>
  instrucaoPreparada(
    banco,
    `SELECT fato.id, fato.fato, fato.resultado, fato.conclusao
     FROM fato_memoria_persona_busca
     JOIN fato_memoria_persona AS fato ON fato.id = fato_memoria_persona_busca.rowid
     WHERE fato_memoria_persona_busca MATCH ? AND fato.persona_id = ? AND fato.arquivado_em IS NULL
     ORDER BY bm25(fato_memoria_persona_busca), fato.id
     LIMIT ?`,
  )
    .all(consulta, personaId, limite)
    .map((linha) => ({ ...linha }) as unknown as FatoLembrado);

/** Grava que o fato foi devolvido por uma consulta. */
export function inserirLembrancaDoFato(banco: DatabaseSync, lembranca: LembrancaDoFato): void {
  instrucaoPreparada(
    banco,
    "INSERT INTO lembranca_memoria_persona (fato_id, demanda_id, execucao_id, em) VALUES (?, ?, ?, ?)",
  ).run(lembranca.fato_id, lembranca.demanda_id, lembranca.execucao_id, lembranca.em);
}

/**
 * Arquiva em `arquivado_em` os fatos ativos que, desde a última lembrança (ou a criação, se nunca lembrados), ficaram
 * atrás de `demandasSemLembrar` demandas distintas com reprocessamento da memória da persona, sem contar a demanda
 * que criou o fato nem as demandas em que ele foi lembrado; origem `consolidacao`.
 * Repetir não muda nada: o fato arquivado deixa de ser ativo.
 */
export const arquivarFatosEsquecidosPelaConsolidacao = (
  banco: DatabaseSync,
  demandasSemLembrar: number,
  arquivadoEm: string,
): void => {
  instrucaoPreparada(
    banco,
    `UPDATE fato_memoria_persona
     SET arquivado_em = ?, arquivado_por = 'consolidacao'
     WHERE arquivado_em IS NULL AND ? <= (
       SELECT COUNT(DISTINCT reprocessamento.demanda_id)
       FROM reprocessamento_memoria AS reprocessamento
       WHERE reprocessamento.persona_id = fato_memoria_persona.persona_id
         AND reprocessamento.demanda_id <> fato_memoria_persona.demanda_id
         AND reprocessamento.demanda_id NOT IN (
           SELECT lembranca.demanda_id FROM lembranca_memoria_persona AS lembranca
           WHERE lembranca.fato_id = fato_memoria_persona.id
         )
         AND reprocessamento.em > COALESCE(
           (SELECT MAX(lembranca.em) FROM lembranca_memoria_persona AS lembranca
            WHERE lembranca.fato_id = fato_memoria_persona.id),
           fato_memoria_persona.em
         )
     )`,
  ).run(arquivadoEm, demandasSemLembrar);
};
