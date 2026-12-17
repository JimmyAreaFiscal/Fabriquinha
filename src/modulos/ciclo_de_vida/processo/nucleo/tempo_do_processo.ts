import { EtapaTicket } from "../../etapas/publico.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import type { AgregadoDemanda, TicketDemanda } from "./agregado/agregado_demanda.ts";
import { tentativasDoTicket } from "./tentativa.ts";

/** O início e, quando já terminou, o fim; sem fim, o trabalho segue em andamento ou não registrou o fim. */
interface IntervaloDeTempo {
  inicio: Instante;
  fim?: Instante;
}

export interface TempoDoProcesso {
  tickets: ReadonlyMap<number, IntervaloDeTempo>;
  rodadas: ReadonlyMap<number, IntervaloDeTempo>;
  porEtapa: { etapa: EtapaTicket; duracao_ms: number }[];
}

const ESTADOS_TERMINAIS_DO_TICKET: readonly TicketDemanda["estado"][] = ["concluido", "falhou", "cancelado"];

const emMilissegundos = (instante: Instante): number => Date.parse(instante);

function intervaloDoTicket(agregado: AgregadoDemanda, ticket: TicketDemanda): IntervaloDeTempo | undefined {
  const tentativas = tentativasDoTicket(agregado.tentativas, ticket.ticket_id);
  const primeira = tentativas.at(0);
  if (primeira === undefined) return undefined;
  const fim = ESTADOS_TERMINAIS_DO_TICKET.includes(ticket.estado) ? tentativas.at(-1)?.fim : undefined;
  return { inicio: primeira.inicio, ...(fim !== undefined && { fim }) };
}

function intervaloQueCobre(intervalos: readonly IntervaloDeTempo[]): IntervaloDeTempo | undefined {
  const [inicio] = intervalos.map((i) => i.inicio).sort((a, b) => emMilissegundos(a) - emMilissegundos(b));
  if (inicio === undefined) return undefined;
  const fins = intervalos.flatMap((i) => i.fim ?? []);
  if (fins.length < intervalos.length) return { inicio };
  const fim = fins.reduce((a, b) => (emMilissegundos(b) > emMilissegundos(a) ? b : a), inicio);
  return { inicio, fim };
}

/**
 * O início→fim de cada ticket (do início da primeira Tentativa ao fim da última, só com o ticket terminal), o de cada
 * rodada (do primeiro início ao último fim; sem fim se um ticket com Tentativa não terminou) e a soma por Etapa dos
 * tickets terminados, na ordem das Etapas. Ticket sem Tentativa não tem tempo.
 */
export function tempoDoProcesso(agregado: AgregadoDemanda): TempoDoProcesso {
  const tickets = new Map<number, IntervaloDeTempo>(
    agregado.tickets.flatMap((ticket) => {
      const intervalo = intervaloDoTicket(agregado, ticket);
      return intervalo ? [[ticket.ticket_id, intervalo] as const] : [];
    }),
  );
  const rodadas = new Map<number, IntervaloDeTempo>(
    agregado.rodadas.flatMap(({ rodada_id }) => {
      const doTicketDaRodada = agregado.tickets
        .filter((ticket) => ticket.rodada_id === rodada_id)
        .flatMap((ticket) => tickets.get(ticket.ticket_id) ?? []);
      const intervalo = intervaloQueCobre(doTicketDaRodada);
      return intervalo ? [[rodada_id, intervalo] as const] : [];
    }),
  );
  const porEtapa = EtapaTicket.options.flatMap((etapa) => {
    const terminados = agregado.tickets
      .filter((ticket) => ticket.etapa === etapa)
      .flatMap((ticket) => tickets.get(ticket.ticket_id) ?? [])
      .filter((intervalo): intervalo is Required<IntervaloDeTempo> => intervalo.fim !== undefined);
    const duracao_ms = terminados.reduce(
      (soma, { inicio, fim }) => soma + emMilissegundos(fim) - emMilissegundos(inicio),
      0,
    );
    return terminados.length === 0 ? [] : [{ etapa, duracao_ms }];
  });
  return { tickets, rodadas, porEtapa };
}
