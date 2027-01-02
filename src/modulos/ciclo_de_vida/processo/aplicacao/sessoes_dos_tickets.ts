/**
 * O ticket como dono da sessão: Sessões guarda um dono opaco, e aqui ele vira a demanda e o ticket que o Ciclo de Vida e
 * as telas conhecem. As sessões de outros donos, como a conversa com a persona, ficam de fora destas leituras.
 */
import { existe } from "../../../../shared/nucleo/erros.ts";
import type {
  DonoDaSessao,
  FiltroDeDonos,
  FiltroDeSessoes,
  PedidoDasMetricasDeUso,
  ResumoDaSessao,
  SessoesDeAgente,
  UsoPorDono,
} from "../../../sessoes/publico.ts";
import { Endereco, formatarTicketRef } from "../../etapas/publico.ts";

const TIPO_DO_DONO_TICKET = "ticket";

/** O ticket de uma sessão. */
export interface TicketDaSessao {
  demanda_id: string;
  ticket_id: number;
}

/** O ticket como o dono que Sessões guarda, no grupo da demanda dele. */
export const donoDoTicket = ({ demanda_id, ticket_id }: TicketDaSessao): DonoDaSessao => ({
  tipo: TIPO_DO_DONO_TICKET,
  id: formatarTicketRef({ demanda_id, ticket_id }),
  grupo: demanda_id,
});

/** O filtro dos donos que são tickets das `demandas`; sem elas, os tickets de qualquer demanda. */
export const donosDosTickets = (demandas?: readonly string[]): FiltroDeDonos => ({
  tipo: TIPO_DO_DONO_TICKET,
  ...(demandas && { grupos: demandas }),
});

const lerTicketDoDono = (dono: DonoDaSessao): TicketDaSessao => {
  const { demanda_id, ticket_id } = Endereco.ler(dono.id);
  return {
    demanda_id,
    ticket_id: existe(ticket_id, `o dono ${dono.id} da sessão não é um ticket`, "confira o banco"),
  };
};

/** O ticket do dono, ou `undefined` se a sessão é de outro tipo de dono. */
export const ticketDoDono = (dono: DonoDaSessao): TicketDaSessao | undefined =>
  dono.tipo === TIPO_DO_DONO_TICKET ? lerTicketDoDono(dono) : undefined;

/** O resumo da sessão de um ticket, com a demanda e o ticket no lugar do dono. */
export type ResumoDaSessaoDoTicket = Omit<ResumoDaSessao, "dono"> & TicketDaSessao;

/** As sessões dos tickets, das `demandas` pedidas ou de todas; os outros filtros são os de Sessões. */
export const listarSessoesDosTickets = (
  sessoes: Pick<SessoesDeAgente, "listar">,
  { demandas, ...filtro }: Omit<FiltroDeSessoes, "donos"> & { demandas?: readonly string[] } = {},
): ResumoDaSessaoDoTicket[] =>
  sessoes
    .listar({ ...filtro, donos: donosDosTickets(demandas) })
    .map(({ dono, ...resumo }) => ({ ...resumo, ...lerTicketDoDono(dono) }));

/** O Uso dos tickets, com a demanda e o ticket no lugar do dono e a demanda no lugar do grupo. */
export interface UsoDosTickets extends Pick<UsoPorDono, "usoPorExecucao"> {
  execucoes: (Omit<UsoPorDono["execucoes"][number], "dono"> & TicketDaSessao)[];
  declarados: (Omit<UsoPorDono["declarados"][number], "grupo"> & { demanda_id: string })[];
}

/** O Uso das execuções dos tickets das `demandas` no período e o que sessões externas declararam nelas. */
export function metricasDosTickets(
  sessoes: Pick<SessoesDeAgente, "metricas">,
  { demandas, periodo }: { demandas: readonly string[]; periodo: PedidoDasMetricasDeUso["periodo"] },
): UsoDosTickets {
  const { execucoes, usoPorExecucao, declarados } = sessoes.metricas({
    tipo: TIPO_DO_DONO_TICKET,
    grupos: demandas,
    periodo,
  });
  return {
    execucoes: execucoes.map(({ dono, ...execucao }) => ({ ...execucao, ...lerTicketDoDono(dono) })),
    usoPorExecucao,
    declarados: declarados.map(({ grupo, ...declarado }) => ({ ...declarado, demanda_id: grupo })),
  };
}
