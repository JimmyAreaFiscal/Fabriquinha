import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { FatoLembrado, LembrancaDoFato, NovoFato } from "../nucleo/fato.ts";

interface LinhaDeFatoAprendido {
  id: number;
  fato: string;
  resultado: string;
  conclusao: string;
  justificativa: string;
  demanda_id: string;
  ticket_id: number | null;
  execucao_id: string | null;
  em: string;
  arquivado_por: string | null;
  lembrancas: number;
}

interface FatoAprendido {
  id: number;
  fato: string;
  resultado: string;
  conclusao: string;
  justificativa: string;
  demanda_id: string;
  ticket_id?: number;
  execucao_id?: string;
  em: string;
  arquivado_por?: string;
  lembrancas: number;
}

/** @testes os testes semeiam os fatos que a consulta devolve */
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

export function listarFatosDaPersona(banco: DatabaseSync, personaId: number): FatoAprendido[] {
  return instrucaoPreparada(
    banco,
    `SELECT fato.id, fato.fato, fato.resultado, fato.conclusao, fato.justificativa, fato.demanda_id,
            fato.ticket_id, fato.execucao_id, fato.em, fato.arquivado_por, COUNT(lembranca.id) AS lembrancas
     FROM fato_memoria_persona AS fato
     LEFT JOIN lembranca_memoria_persona AS lembranca
       ON lembranca.fato_id = fato.id AND lembranca.da_reflexao = 0
     WHERE fato.persona_id = ?
     GROUP BY fato.id
     ORDER BY fato.em DESC, fato.id DESC`,
  )
    .all(personaId)
    .map((linha) => {
      const { ticket_id, execucao_id, arquivado_por, ...fato } = linha as unknown as LinhaDeFatoAprendido;
      return {
        ...fato,
        ...(ticket_id === null ? {} : { ticket_id }),
        ...(execucao_id === null ? {} : { execucao_id }),
        ...(arquivado_por === null ? {} : { arquivado_por }),
      };
    });
}

export const buscarEstadoDoFato = (banco: DatabaseSync, personaId: number, fatoId: number) =>
  instrucaoPreparada(banco, "SELECT arquivado_por FROM fato_memoria_persona WHERE persona_id = ? AND id = ?").get(
    personaId,
    fatoId,
  ) as { arquivado_por: string | null } | undefined;

export const arquivarFato = (banco: DatabaseSync, personaId: number, fatoId: number, instante: string): number =>
  Number(
    instrucaoPreparada(
      banco,
      "UPDATE fato_memoria_persona SET arquivado_em = ?, arquivado_por = 'usuario' WHERE persona_id = ? AND id = ? AND arquivado_em IS NULL",
    ).run(instante, personaId, fatoId).changes,
  );

export function inserirLembrancaDoFato(banco: DatabaseSync, lembranca: LembrancaDoFato): void {
  instrucaoPreparada(
    banco,
    "INSERT INTO lembranca_memoria_persona (fato_id, demanda_id, execucao_id, da_reflexao, em) VALUES (?, ?, ?, ?, ?)",
  ).run(lembranca.fato_id, lembranca.demanda_id, lembranca.execucao_id, Number(lembranca.da_reflexao), lembranca.em);
}

/**
 * Arquiva em `arquivado_em` os fatos ativos que, desde a última lembrança (ou a criação, se nunca lembrados), ficaram
 * atrás de `demandasSemLembrar` demandas distintas com reprocessamento da memória da persona, sem contar a demanda
 * que criou o fato nem as demandas em que ele foi lembrado; origem `consolidacao`. A lembrança da reflexão não conta.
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
           WHERE lembranca.fato_id = fato_memoria_persona.id AND lembranca.da_reflexao = 0
         )
         AND reprocessamento.em > COALESCE(
           (SELECT MAX(lembranca.em) FROM lembranca_memoria_persona AS lembranca
            WHERE lembranca.fato_id = fato_memoria_persona.id AND lembranca.da_reflexao = 0),
           fato_memoria_persona.em
         )
     )`,
  ).run(arquivadoEm, demandasSemLembrar);
};
