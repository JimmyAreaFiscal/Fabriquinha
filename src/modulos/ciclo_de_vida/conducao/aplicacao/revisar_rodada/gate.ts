/**
 * O Gate da revisão da rodada, dono do `revisar_rodada`: o agente revisor aprova a rodada ou a devolve com os corretivos.
 */
import {
  type AgregadoDemanda,
  ancoraNaRodada,
  correcaoDosTicketsDaRodada,
  criarTicket,
  type Decisao,
  type EntradaDoGate,
  type EntradaReprovada,
  Gate,
  materializar,
  montarMotivoFalhaDaTerceiraReprovacao,
  mudarTicket,
  REPROVACOES_ATE_O_AUDITOR,
  rodadasComEstadoMudado,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import {
  FABRIQUINHA,
  type Endereco,
  falhaQueExigeOAuditor,
  DEFINICAO_DO_REVISAR_RODADA,
} from "../../../etapas/publico.ts";
import { existe } from "../../../../../shared/nucleo/erros.ts";
import { conferirDefeitosEConferencia } from "../conferencia_dos_defeitos.ts";

function idsDosTicketsDeRevisaoDaRodada(ag: AgregadoDemanda, ticket: TicketDemanda): Set<number> {
  return new Set(
    ag.tickets.filter((t) => t.rodada_id === ticket.rodada_id && t.etapa === "revisar_rodada").map((t) => t.ticket_id),
  );
}

export function idsDosDefeitosDaUltimaReprovacaoDaRodada(
  ag: AgregadoDemanda,
  ticket: TicketDemanda,
): readonly string[] {
  const idsDeRevisaoDaRodada = idsDosTicketsDeRevisaoDaRodada(ag, ticket);
  const ultima = ag.decisoes.filter((d) => idsDeRevisaoDaRodada.has(d.ticket_id)).at(-1);
  return ultima?.resultado === "reprovado" ? (ultima.defeitos ?? []).map(({ id }) => id) : [];
}

/**
 * CA-2 e CA-3: só o agente do ticket `revisar_rodada` atual. Reprovada, as exigências vão inteiras em `motivo` e as
 * correções nascem na mesma operação (volta a `implementar`); aceita, abre `encerrar_rodada` e vai a `encerrar_rodada`.
 * Na terceira reprovação da rodada (as já gravadas mais esta) não há corretivos: o ticket falha e o estado segue em `revisar_rodada`.
 */
export class GateDaRevisaoDaRodada extends Gate {
  constructor() {
    super(DEFINICAO_DO_REVISAR_RODADA);
  }

  ancora(ag: AgregadoDemanda, endereco: Endereco): TicketDemanda {
    return ancoraNaRodada(ag, endereco, "revisar_rodada", this.etapaAncora);
  }

  /** Reprovar traz os defeitos (com `criterio` o descumprimento de um critério, sem ele a qualidade do código); a revisão seguinte da rodada confere cada um. */
  protected override conferirEntrada(ag: AgregadoDemanda, ticket: TicketDemanda, entrada: EntradaDoGate): void {
    conferirDefeitosEConferencia(entrada, {
      revisao: "a revisão da rodada",
      alvoDaReprovacao: "a rodada",
      idsDosDefeitosAnteriores: idsDosDefeitosDaUltimaReprovacaoDaRodada(ag, ticket),
    });
  }

  protected aoAprovar(ag: AgregadoDemanda, ticket: TicketDemanda, decisao: Decisao): AgregadoDemanda {
    const concluido = mudarTicket(ag, ticket, "concluido", decisao.em);
    return {
      ...concluido,
      tickets: [
        ...concluido.tickets,
        criarTicket(ag, {
          etapa: "encerrar_rodada",
          rodada: ticket.rodada_id,
          criado_por: FABRIQUINHA,
          agora: decisao.em,
        }),
      ],
      rodadas: rodadasComEstadoMudado(concluido, ticket, "encerrar_rodada", decisao.em),
    };
  }

  protected aoReprovar(
    ag: AgregadoDemanda,
    ticket: TicketDemanda,
    decisao: Decisao,
    { correcoes }: EntradaReprovada,
  ): AgregadoDemanda {
    const idsDeRevisaoDaRodada = idsDosTicketsDeRevisaoDaRodada(ag, ticket);
    const motivosDasReprovacoes = ag.decisoes
      .filter((d) => idsDeRevisaoDaRodada.has(d.ticket_id) && d.resultado === "reprovado")
      .map((d) => String(d.motivo));
    if (motivosDasReprovacoes.length >= REPROVACOES_ATE_O_AUDITOR) {
      const motivo = montarMotivoFalhaDaTerceiraReprovacao(motivosDasReprovacoes.reverse());
      return mudarTicket(ag, ticket, "falhou", decisao.em, {}, falhaQueExigeOAuditor(motivo));
    }
    const rodada_id = existe(ticket.rodada_id, "o ticket de revisão não tem rodada", "confira a rodada");
    const base = materializar(ag, correcaoDosTicketsDaRodada("revisao_rodada", decisao.por, rodada_id, correcoes), {
      agora: decisao.em,
    });
    const concluido = mudarTicket(base, ticket, "concluido", decisao.em);
    return { ...concluido, rodadas: rodadasComEstadoMudado(concluido, ticket, "implementar", decisao.em) };
  }
}
