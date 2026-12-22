import type { AgregadoDemanda, Decisao } from "../../../processo/publico.ts";
import { DEFINICAO_DO_REVISAR_DEMANDA } from "../../../etapas/publico.ts";

const MOTIVO_PRIMEIRA_REVISAO = "primeira revisão integral da demanda";
const MOTIVO_CORRECAO_GRANDE = "correção grande";
const MOTIVO_ACHADO_DE_SEGURANCA = "achado de segurança alto ou crítico na revisão anterior";
const MOTIVO_SEM_COMMIT_REVISADO = "a revisão anterior não registrou o commit revisado";

const SEVERIDADES_QUE_FORCAM_REVISAO_COMPLETA = new Set(["alta", "critica"]);

export type ModoDaRevisao = { tipo: "completo"; motivo: string } | { tipo: "incremental" };

interface EntradaDoModoDaRevisao {
  /** A revisão integral reprovada que antecedeu esta; ausente na primeira. */
  revisaoAnterior?: { commitRevisado: string | undefined; severidadesDosAchadosDeSeguranca: readonly string[] };
  /** Os arquivos alterados da base da demanda até o commit desta revisão. */
  arquivosDaDemanda: readonly string[];
  /** Os arquivos alterados do commit da revisão anterior até o desta. */
  arquivosDaCorrecao: readonly string[];
}

/**
 * Completo na primeira revisão, quando a revisão anterior não deixou o commit que revisou, quando ela teve achado de
 * segurança alto ou crítico e quando a correção toca mais da metade dos arquivos da demanda; senão, incremental.
 */
export function decidirModoDaRevisao({
  revisaoAnterior,
  arquivosDaDemanda,
  arquivosDaCorrecao,
}: EntradaDoModoDaRevisao): ModoDaRevisao {
  if (revisaoAnterior === undefined) return { tipo: "completo", motivo: MOTIVO_PRIMEIRA_REVISAO };
  if (revisaoAnterior.commitRevisado === undefined) return { tipo: "completo", motivo: MOTIVO_SEM_COMMIT_REVISADO };
  if (revisaoAnterior.severidadesDosAchadosDeSeguranca.some((s) => SEVERIDADES_QUE_FORCAM_REVISAO_COMPLETA.has(s))) {
    return { tipo: "completo", motivo: MOTIVO_ACHADO_DE_SEGURANCA };
  }
  if (new Set(arquivosDaCorrecao).size > new Set(arquivosDaDemanda).size / 2) {
    return { tipo: "completo", motivo: MOTIVO_CORRECAO_GRANDE };
  }
  return { tipo: "incremental" };
}

/** A reprovação da revisão integral anterior ao ticket `revisar_demanda` indicado, se houve. */
export const reprovacaoDaRevisaoIntegralAnterior = (ag: AgregadoDemanda, ticketAtual: number): Decisao | undefined =>
  ag.decisoes
    .filter(
      (d) =>
        d.gate === DEFINICAO_DO_REVISAR_DEMANDA.gate.nome && d.resultado === "reprovado" && d.ticket_id < ticketAtual,
    )
    .at(-1);
