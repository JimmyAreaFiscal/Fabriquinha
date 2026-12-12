import type { TicketDemanda } from "../../../processo/publico.ts";
import { resolverConfiguracaoAgente } from "../../../etapas/publico.ts";
import type { LancamentoDoTicket } from "../../../../sessoes/publico.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";

/** O lançamento do agente do ticket da demanda: as skills entregues à execução, modelo e effort pela D07. */
export function lancamentoDoTicket({
  ticket,
  etapasDoProjeto,
  ...resto
}: Omit<LancamentoDoTicket, "tipo" | "modelo" | "effort"> & {
  ticket: TicketDemanda;
  etapasDoProjeto: ProjetoConduzido["etapas"];
}): LancamentoDoTicket {
  const { modelo, effort } = resolverConfiguracaoAgente({
    ticket: ticket.configuracao_agente,
    etapaDoProjeto: etapasDoProjeto.find((e) => e.etapa === ticket.etapa)?.configuracao_agente,
    padrao: {},
  });
  return { ...resto, tipo: "ticket", modelo, effort };
}
