/**
 * O `demanda.md` que a persona lê ao refletir sobre a própria memória: os tickets em que atuou (título e estado final),
 * as tentativas deles com o motivo de cada reprovação, de gate e técnica, e a duração e os tokens de cada execução dela.
 */
import type { Uso } from "../../../../sessoes/publico.ts";
import { Endereco } from "../../../etapas/publico.ts";
import type { AgregadoDemanda, Decisao, Tentativa, TicketDemanda } from "../../../processo/publico.ts";

interface ExecucaoDaDemanda {
  id: string;
  ticket_id: number;
  persona_id: number | null;
  duracaoMs: number;
}

interface FatosDaDemandaParaAPersona {
  agregado: AgregadoDemanda;
  execucoes: readonly ExecucaoDaDemanda[];
  usoPorExecucao: ReadonlyMap<string, Uso>;
}

const resultadoDaTentativa = ({ resultado }: Tentativa): string => {
  if (resultado === undefined) return "sem resultado";
  if (resultado.tipo === "sucesso") return "sucesso";
  if (resultado.tipo === "reprovacao") return `reprovação técnica: ${resultado.motivo}`;
  if (resultado.tipo === "falha_infraestrutura")
    return `falha de infraestrutura (${resultado.causa}): ${resultado.motivo}`;
  return `interrompida${resultado.motivo === undefined ? "" : `: ${resultado.motivo}`}`;
};

const reprovacaoDoGate = ({ gate, motivo }: Decisao): string => `${gate}: ${motivo ?? "sem motivo"}`;

function tokensDaExecucao(uso: Uso | undefined): string {
  const linhas = uso?.porModelo() ?? [];
  const soma = (campo: "tokens_entrada" | "tokens_saida") => linhas.reduce((total, linha) => total + linha[campo], 0);
  return `${String(soma("tokens_entrada"))} de entrada e ${String(soma("tokens_saida"))} de saída`;
}

function secaoDoTicket(ticket: TicketDemanda, fatos: FatosDaDemandaParaAPersona, personaId: number): string[] {
  const { agregado, execucoes, usoPorExecucao } = fatos;
  const endereco = Endereco.doTicket(ticket.demanda_id, ticket.ticket_id).toString();
  const tentativas = agregado.tentativas.filter((t) => t.ticket.ticket_id === ticket.ticket_id);
  const reprovacoesDeGate = agregado.decisoes.filter(
    (decisao) =>
      decisao.resultado === "reprovado" &&
      (decisao.ticket_id === ticket.ticket_id ||
        (ticket.rodada_id !== undefined &&
          agregado.tickets.find((t) => t.ticket_id === decisao.ticket_id)?.rodada_id === ticket.rodada_id)),
  );
  const execucoesDela = execucoes.filter((e) => e.persona_id === personaId && e.ticket_id === ticket.ticket_id);
  return [
    `### ${endereco}, ${ticket.titulo ?? ticket.etapa} (estado final: ${ticket.estado})`,
    "Tentativas:",
    ...tentativas.map((t) => `- ${String(t.numero)}: ${resultadoDaTentativa(t)}`),
    "Reprovações de gate:",
    ...reprovacoesDeGate.map((decisao) => `- ${reprovacaoDoGate(decisao)}`),
    "Suas execuções:",
    ...execucoesDela.map(
      (e) => `- ${e.id}: ${String(Math.round(e.duracaoMs / 1000))} s, ${tokensDaExecucao(usoPorExecucao.get(e.id))}`,
    ),
  ];
}

/**
 * O `demanda.md` da persona: só os tickets onde ela executou, sem o do encerramento (`ticketDoEncerramento`), cujas
 * execuções são os reprocessamentos da memória.
 */
export function montarDemandaParaAMemoria(
  fatos: FatosDaDemandaParaAPersona,
  personaId: number,
  ticketDoEncerramento: number,
): string {
  const idsDosTickets = new Set(
    fatos.execucoes
      .filter((e) => e.persona_id === personaId && e.ticket_id !== ticketDoEncerramento)
      .map((e) => e.ticket_id),
  );
  const { demanda, tickets } = fatos.agregado;
  const secoes = tickets
    .filter((ticket) => idsDosTickets.has(ticket.ticket_id))
    .map((ticket) => secaoDoTicket(ticket, fatos, personaId).join("\n"));
  return [`# Demanda ${demanda.id}, ${demanda.titulo}`, "## Tickets em que você atuou", ...secoes].join("\n\n") + "\n";
}
