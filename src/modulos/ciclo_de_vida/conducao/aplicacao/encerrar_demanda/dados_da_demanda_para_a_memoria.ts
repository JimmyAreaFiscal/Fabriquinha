/**
 * O `demanda.md` que a persona lê ao refletir sobre a própria memória: os tickets em que atuou (título e estado final),
 * as tentativas deles com o motivo de cada reprovação, de gate e técnica, e a duração, os tokens e a conversa de cada
 * execução dela, com as chamadas de ferramenta sem a saída.
 */
import { type PassoDaConversa, passosDaConversa, type Uso } from "../../../../sessoes/publico.ts";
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
  conversaPorExecucao: ReadonlyMap<string, readonly unknown[]>;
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

const linhaDoPasso = (passo: PassoDaConversa): string => {
  if (passo.tipo === "chamada") return `Chamada ${passo.nome} ${passo.argumentos}: ${passo.resultado}`;
  return `${passo.autor === "usuario" ? "Fabriquinha ou usuário" : "Agente"}: ${passo.texto}`;
};

function conversaDaExecucao(execucaoId: string, conversa: readonly unknown[] | undefined): string[] {
  const passos = passosDaConversa(conversa ?? []);
  return [
    `#### Conversa da execução ${execucaoId}`,
    ...(passos.length === 0 ? ["conversa indisponível"] : passos.map(linhaDoPasso)),
  ];
}

function secaoDoTicket(ticket: TicketDemanda, fatos: FatosDaDemandaParaAPersona, personaId: number): string[] {
  const { agregado, execucoes, usoPorExecucao, conversaPorExecucao } = fatos;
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
    ...execucoesDela.flatMap((e) => conversaDaExecucao(e.id, conversaPorExecucao.get(e.id))),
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
