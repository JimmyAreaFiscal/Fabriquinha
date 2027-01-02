import type { DatabaseSync } from "node:sqlite";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import type { Instante } from "../../../../../shared/nucleo/primitivos.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { Endereco } from "../../../etapas/publico.ts";
import {
  type ResumoDaDemanda,
  carregarDemanda,
  CICLO_DA_DEMANDA,
  type Pendencia,
  pendenciasDoProcesso,
  type RetomadaPrevista,
  type TicketDemanda,
  type TrabalhoVivo,
  listarSessoesDosTickets,
  type ResumoDaSessaoDoTicket,
  type TicketDaSessao,
} from "../../../processo/publico.ts";
import { type Execucao, montarSessoesDeAgente, type Situacao } from "../../../../sessoes/publico.ts";

/** O estado de uma sessão (F4 §5.2). */
export type EstadoDaSessao = "rodando" | "aguardando_humano" | "terminada";

/** A Pendência como o chat a leva: `item` pelo endereço público (D09). */
export type PendenciaDoChat = Omit<Pendencia, "item"> & { item: string };

const pendenciaDoChat = (pendencia: Pendencia): PendenciaDoChat => ({
  ...pendencia,
  item: pendencia.item.toString(),
});

/** A sessão de um ticket com o agregado da demanda, o ticket e as execuções dela, em ordem. */
export interface SessaoDoTicket {
  ag: ResumoDaDemanda;
  ticket: TicketDemanda;
  sessao: Omit<ResumoDaSessaoDoTicket, "execucoes" | "situacao">;
  execucoes: Execucao[];
}

export const execucaoDaSessao = (
  { sessao, execucoes }: SessaoDoTicket,
  quando: "primeira" | "ultima" = "ultima",
): Execucao =>
  encontrado(
    quando === "ultima" ? execucoes.at(-1) : execucoes[0],
    `a sessão ${sessao.id} não tem execução`,
    "confira o banco",
  );

/** A sessão `id` do ticket, com o agregado e as execuções dela; recusa o id que não é de uma sessão do ticket. */
export function carregarSessaoDoTicket(
  banco: DatabaseSync,
  ref: TicketDaSessao,
  id: string,
  ag = carregarDemanda(banco, ref.demanda_id),
): SessaoDoTicket {
  const erro = [`a sessão ${id} não existe`, "confira o endereço do chat"] as const;
  const [resumo] = listarSessoesDosTickets(montarSessoesDeAgente({ banco }), { sessoes: [id] }).filter(
    (s) => s.demanda_id === ref.demanda_id && s.ticket_id === ref.ticket_id,
  );
  const { execucoes, situacao, ...sessao } = encontrado(resumo, ...erro);
  return {
    ag,
    ticket: encontrado(
      ag.tickets.find((t) => t.ticket_id === ref.ticket_id),
      ...erro,
    ),
    sessao,
    execucoes,
  };
}

/**
 * O estado da sessão e desde quando: diálogo pendente espera o Auditor; execução aberta com o pi trabalhando roda;
 * parada, a demanda encerrada (concluída, cancelada, arquivada) termina, o ticket decide (falha, terminada) e a
 * autônoma ainda roda; a interativa espera o Auditor, na conversa ou no gate do plano. Por que espera é a Pendência.
 */
export function estadoEDesdeDaSessao(c: SessaoDoTicket, viva: Situacao | undefined): [EstadoDaSessao, Instante] {
  const { ag, ticket, sessao } = c;
  const [dialogo] = viva?.dialogos ?? [];
  if (dialogo) return ["aguardando_humano", dialogo.em];
  const ultima = execucaoDaSessao(c);
  if (ultima.fim == null && viva?.ocupado !== false) return ["rodando", viva?.desde ?? ultima.inicio];
  const parada = viva?.desde ?? String(ultima.fim);
  if (CICLO_DA_DEMANDA.ehTerminal(ag.demanda.estado) || ag.demanda.estado === "gate_planejamento") {
    return ["terminada", parada];
  }
  if (ticket.estado === "falhou") return ["aguardando_humano", parada];
  if (ticket.estado === "concluido") return ["terminada", parada];
  if (sessao.modo === "autonomo") return ["rodando", parada];
  return ["aguardando_humano", parada];
}

/**
 * A sessão parada no diálogo (com a pergunta) ou na conversa, que `pendenciasDoProcesso` pede. A do ticket que falhou não
 * é: a Pendência dela é o ticket bloqueado.
 */
export function trabalhoVivoDaSessao(
  { ag, ticket }: SessaoDoTicket,
  viva: Situacao | undefined,
  [estado, desde]: [EstadoDaSessao, Instante],
): TrabalhoVivo | undefined {
  const [dialogo] = viva?.dialogos ?? [];
  const esperaOGate = ticket.estado === "falhou";
  if (estado !== "aguardando_humano" || (!dialogo && esperaOGate)) return undefined;
  return {
    ticket: Endereco.doTicket(ag.demanda.id, ticket.ticket_id),
    ...(typeof dialogo?.title === "string" && { pergunta: dialogo.title }),
    desde,
  };
}

/** A Pendência que segura a sessão parada: a do ticket dela (diálogo, conversa ou bloqueio). */
export function pendenciaDaSessao(
  c: SessaoDoTicket,
  viva: Situacao | undefined,
  estadoEDesde: [EstadoDaSessao, Instante],
  relogio: Relogio,
  retomadas: ReadonlyMap<number, RetomadaPrevista>,
): PendenciaDoChat | undefined {
  if (estadoEDesde[0] !== "aguardando_humano") return undefined;
  const vivo = trabalhoVivoDaSessao(c, viva, estadoEDesde);
  const pendencias = pendenciasDoProcesso(c.ag, vivo ? [vivo] : [], c.ag.pull_requests, relogio.agora(), retomadas);
  const daSessao = pendencias.find((p) => p.item.ticket_id === c.ticket.ticket_id);
  return pendenciaDoChat(encontrado(daSessao, `a sessão ${c.sessao.id} espera sem Pendência`, "confira o banco"));
}
