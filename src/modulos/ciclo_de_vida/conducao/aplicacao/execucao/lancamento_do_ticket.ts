import { join } from "node:path";
import type { TicketDemanda } from "../../../processo/publico.ts";
import { CATALOGO_DE_ETAPAS, type EtapaTicket, resolverConfiguracaoAgente } from "../../../etapas/publico.ts";
import type { LancamentoDoTicket } from "../../../../sessoes/publico.ts";
import { PACOTE } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";

/** As skills da etapa nova: as das capacidades do catálogo; o lançamento as entrega pelo caminho em `pacote-pi/skills`. */
export const skillsDaEtapaDemanda = (etapa: EtapaTicket): readonly string[] =>
  CATALOGO_DE_ETAPAS[etapa].capacidades.skills;

/** O lançamento do agente do ticket da demanda: skills do catálogo novo, modelo e effort pela D07. */
export function lancamentoDoTicket({
  ticket,
  etapasDoProjeto,
  ...resto
}: Omit<LancamentoDoTicket, "tipo" | "skills" | "modelo" | "effort"> & {
  ticket: TicketDemanda;
  etapasDoProjeto: ProjetoConduzido["etapas"];
}): LancamentoDoTicket {
  const { modelo, effort } = resolverConfiguracaoAgente({
    ticket: ticket.configuracao_agente,
    etapaDoProjeto: etapasDoProjeto.find((e) => e.etapa === ticket.etapa)?.configuracao_agente,
    padrao: {},
  });
  return {
    ...resto,
    tipo: "ticket",
    skills: skillsDaEtapaDemanda(ticket.etapa).map((skill) => join(PACOTE, "skills", skill)),
    modelo,
    effort,
  };
}
