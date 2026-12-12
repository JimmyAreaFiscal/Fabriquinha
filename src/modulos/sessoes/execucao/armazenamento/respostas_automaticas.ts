/**
 * As respostas do Auditor automático (tabela `resposta_automatica`): a pergunta do agente, a resposta, a execução que
 * perguntou, a persona que respondeu e o instante.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";

interface RespostaAutomaticaGravada {
  pergunta: string;
  resposta: string;
  processo_id: string;
  persona_id: number;
  respondida_em: string;
}

/** Grava a resposta que o Auditor automático deu à pergunta da execução `processo_id`. */
export function gravarRespostaAutomatica(banco: DatabaseSync, registro: RespostaAutomaticaGravada): void {
  instrucaoPreparada(
    banco,
    `INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em)
     VALUES (?, ?, ?, ?, ?)`,
  ).run(registro.pergunta, registro.resposta, registro.processo_id, registro.persona_id, registro.respondida_em);
}

/** Uma resposta do Auditor automático de uma demanda, com a execução e o ticket que perguntaram. */
export interface RespostaAutomaticaDaDemanda extends RespostaAutomaticaGravada {
  ticket_id: number;
}

/** As respostas do Auditor automático às execuções da demanda, na ordem em que foram dadas. */
export const respostasAutomaticasDaDemanda = (banco: DatabaseSync, demandaId: string): RespostaAutomaticaDaDemanda[] =>
  instrucaoPreparada(
    banco,
    `SELECT r.pergunta, r.resposta, r.processo_id, r.persona_id, r.respondida_em, t.ticket_id
       FROM resposta_automatica r
       JOIN processo_do_trabalho p ON p.id = r.processo_id
       JOIN trabalho_agentico t ON t.id = p.trabalho_id
       WHERE t.demanda_id = ? ORDER BY r.id`,
  )
    .all(demandaId)
    .map((linha) => ({
      pergunta: String(linha.pergunta),
      resposta: String(linha.resposta),
      processo_id: String(linha.processo_id),
      persona_id: Number(linha.persona_id),
      respondida_em: String(linha.respondida_em),
      ticket_id: Number(linha.ticket_id),
    }));
