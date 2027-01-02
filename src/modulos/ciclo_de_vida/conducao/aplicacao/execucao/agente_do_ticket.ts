import type { TicketDemanda } from "../../../processo/publico.ts";
import { CATALOGO_DE_ETAPAS, type ConfiguracaoAgente, resolverConfiguracaoAgente } from "../../../etapas/publico.ts";
import type { AgenteDeclarado } from "../../../../sessoes/publico.ts";
import type { ProjetoConduzido } from "../projetos_cadastrados.ts";

/** O modelo e o effort do agente do ticket pela D07: os do ticket, senão os da etapa no projeto. */
export const configuracaoDoAgenteDoTicket = (
  ticket: TicketDemanda,
  etapasDoProjeto: ProjetoConduzido["etapas"],
): ConfiguracaoAgente =>
  resolverConfiguracaoAgente({
    ticket: ticket.configuracao_agente,
    etapaDoProjeto: etapasDoProjeto.find((e) => e.etapa === ticket.etapa)?.configuracao_agente,
    padrao: {},
  });

/** O agente que o ticket declara a Sessões: as capacidades da etapa, as skills entregues e o que vem do projeto. */
export const agenteDoTicket = (
  ticket: TicketDemanda,
  projeto: Pick<ProjetoConduzido, "raiz_git" | "harness">,
  entregue: Pick<AgenteDeclarado, "skills" | "instrucoesDeSistema">,
): AgenteDeclarado => ({
  ...entregue,
  ferramentas: CATALOGO_DE_ETAPAS[ticket.etapa].capacidades.ferramentas,
  extensoes: CATALOGO_DE_ETAPAS[ticket.etapa].capacidades.extensoes,
  repositorio: projeto.raiz_git,
  harness: projeto.harness,
});
