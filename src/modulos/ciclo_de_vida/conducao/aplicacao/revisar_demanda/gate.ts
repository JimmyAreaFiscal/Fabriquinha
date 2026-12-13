/**
 * O Gate da revisão da demanda, dono do `revisar_demanda`: o agente revisor aprova a demanda inteira ou abre rodadas corretivas.
 */
import {
  type AgregadoDemanda,
  ancoraNaDemanda,
  CICLO_DA_DEMANDA,
  CICLO_DO_TICKET,
  type Decisao,
  type EntradaDoGate,
  type EntradaReprovada,
  exigirSemPendencias,
  Gate,
  materializar,
  mudarTicket,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import { FABRIQUINHA, type Endereco, DEFINICAO_DO_REVISAR_DEMANDA } from "../../../etapas/publico.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { criarTicket, correcaoDasRodadasNovas } from "../../../planejamento/publico.ts";

const defeitosDaUltimaReprovacao = (ag: AgregadoDemanda, gate: string): readonly string[] => {
  const ultima = ag.decisoes.filter((d) => d.gate === gate).at(-1);
  return ultima?.resultado === "reprovado" ? (ultima.defeitos ?? []).map(({ id }) => id) : [];
};

/**
 * CA-13 e CA-14: só o agente do `revisar_demanda` atual. Reprovada, as exigências vão em `motivo` e o plano corretivo
 * cria só rodadas novas (as integradas ficam como estão) e a demanda volta a `em_execucao`; aceita, abre
 * `encerrar_demanda` e vai a `encerrar_demanda`.
 */
export class GateDaRevisaoDaDemanda extends Gate {
  constructor() {
    super(DEFINICAO_DO_REVISAR_DEMANDA);
  }

  ancora(ag: AgregadoDemanda, endereco: Endereco): TicketDemanda {
    const ticket = ancoraNaDemanda(ag, endereco, "revisar_demanda", this.etapaAncora);
    if (!CICLO_DO_TICKET.estaEmAndamento(ticket.estado)) {
      throw new ErroDeRegra(
        `o ticket ${String(ticket.ticket_id)} está ${ticket.estado}`,
        "só ticket aberto ou em execução age",
      );
    }
    exigirSemPendencias(ag, ticket.ticket_id);
    return ticket;
  }

  /** CA-5 a CA-7: reprovar traz os defeitos; a decisão seguinte confere cada defeito da reprovação anterior, e aprovar não deixa nenhum persistir. */
  protected override conferirEntrada(ag: AgregadoDemanda, _ticket: TicketDemanda, entrada: EntradaDoGate): void {
    const { resultado, defeitos, conferencia = [] } = entrada;
    if (resultado === "aprovado" && defeitos !== undefined) {
      throw new ErroDeRegra("aprovar não leva --defeitos", "omita --defeitos");
    }
    if (resultado === "reprovado" && defeitos === undefined) {
      throw new ErroDeRegra(
        "reprovar a revisão integral exige --defeitos",
        'passe --defeitos com a lista [{"id":"D-1","descricao":"...","caso_concreto":"...","criterio":"CA-1"}] (criterio é opcional)',
      );
    }
    const anteriores = defeitosDaUltimaReprovacao(ag, this.nome);
    const conferidos = new Set(conferencia.map(({ id }) => id));
    const desconhecidos = conferencia.map(({ id }) => id).filter((id) => !anteriores.includes(id));
    if (desconhecidos.length > 0) {
      throw new ErroDeRegra(
        `a conferência cita ${desconhecidos.join(", ")}, que a reprovação anterior não tem`,
        `confira só ${anteriores.join(", ") || "nenhum defeito"}`,
      );
    }
    const faltam = anteriores.filter((id) => !conferidos.has(id));
    if (faltam.length > 0) {
      throw new ErroDeRegra(
        `a conferência não cita ${faltam.join(", ")}`,
        'passe --conferencia com cada defeito anterior: [{"id":"D-1","situacao":"corrigido|persiste","como_conferido":"..."}]',
      );
    }
    const persistem = conferencia.filter(({ situacao }) => situacao === "persiste").map(({ id }) => id);
    if (resultado === "aprovado" && persistem.length > 0) {
      throw new ErroDeRegra(`não aprova com ${persistem.join(", ")} que persiste`, "reprove a demanda com os defeitos");
    }
  }

  protected aoAprovar(ag: AgregadoDemanda, ticket: TicketDemanda, decisao: Decisao): AgregadoDemanda {
    const concluido = mudarTicket(ag, ticket, "concluido", decisao.em);
    return {
      ...concluido,
      demanda: CICLO_DA_DEMANDA.mudar(ag.demanda, "encerrar_demanda", decisao.em),
      tickets: [
        ...concluido.tickets,
        criarTicket(ag, { etapa: "encerrar_demanda", criado_por: FABRIQUINHA, agora: decisao.em }),
      ],
    };
  }

  protected aoReprovar(
    ag: AgregadoDemanda,
    ticket: TicketDemanda,
    decisao: Decisao,
    { correcoes }: EntradaReprovada,
  ): AgregadoDemanda {
    const base = materializar(ag, correcaoDasRodadasNovas(decisao.por, correcoes), { agora: decisao.em });
    return {
      ...mudarTicket(base, ticket, "concluido", decisao.em),
      demanda: CICLO_DA_DEMANDA.mudar(base.demanda, "em_execucao", decisao.em),
    };
  }
}
