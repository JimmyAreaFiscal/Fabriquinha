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
