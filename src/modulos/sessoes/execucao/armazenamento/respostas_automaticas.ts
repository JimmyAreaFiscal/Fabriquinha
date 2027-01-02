/**
 * As respostas do Auditor automático (tabela `resposta_automatica`): a pergunta do agente, a resposta, a execução que
 * perguntou, a persona que respondeu e o instante.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { DonoDaSessao } from "../nucleo/sessao.ts";
import { condicoesDosDonos, donoDaLinha, type FiltroDeDonos } from "./sessoes_e_execucoes.ts";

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

/** Uma resposta do Auditor automático, com o dono da sessão que perguntou. */
export interface RespostaAutomaticaDoDono extends RespostaAutomaticaGravada {
  dono: DonoDaSessao;
}

/** As respostas do Auditor automático às execuções dos `donos`, na ordem em que foram dadas. */
export function respostasAutomaticasDosDonos(banco: DatabaseSync, donos: FiltroDeDonos): RespostaAutomaticaDoDono[] {
  const { condicoes, parametros } = condicoesDosDonos(donos, "s");
  return instrucaoPreparada(
    banco,
    `SELECT r.pergunta, r.resposta, r.processo_id, r.persona_id, r.respondida_em, s.dono_tipo, s.dono_id, s.dono_grupo
       FROM resposta_automatica r
       JOIN processo_do_trabalho p ON p.id = r.processo_id
       JOIN trabalho_agentico s ON s.id = p.trabalho_id
       WHERE ${["1", ...condicoes].join(" AND ")} ORDER BY r.id`,
  )
    .all(parametros)
    .map((linha) => ({
      pergunta: String(linha.pergunta),
      resposta: String(linha.resposta),
      processo_id: String(linha.processo_id),
      persona_id: Number(linha.persona_id),
      respondida_em: String(linha.respondida_em),
      dono: donoDaLinha(linha),
    }));
}
