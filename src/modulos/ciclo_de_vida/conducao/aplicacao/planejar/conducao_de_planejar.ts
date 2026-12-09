import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import {
  carregarDemanda,
  CICLO_DA_DEMANDA,
  montarRetornoAoAgente,
  tentativaAnteriorEmMemoria,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import { ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { secaoDoPromptDoPlanejar } from "./secao_do_prompt.ts";
import { DEFINICAO_DO_PLANEJAR, Endereco } from "../../../etapas/publico.ts";
import type { OpcoesExecucaoDemanda } from "../execucao/execucao_demanda.ts";
import {
  ConducaoAgentica,
  type DepsDaConducao,
  type ResultadoDaConferencia,
} from "../conducao_de_etapa/conducao_de_etapa.ts";

export class ConducaoDePlanejar extends ConducaoAgentica {
  protected override readonly secaoDoPrompt = secaoDoPromptDoPlanejar;

  constructor(deps: DepsDaConducao) {
    super(DEFINICAO_DO_PLANEJAR, deps);
  }

  /** O Espaço da demanda nasce com a execução, que ocupa a vaga do despacho já na reserva. */
  protected override prepararEspaco(): undefined {
    return undefined;
  }

  /** Só o `planejar` em execução, que o Despacho reservou ou que retoma a mesma sessão, com a demanda em planejamento. */
  override iniciar(endereco: Endereco): ReturnType<ConducaoAgentica["iniciar"]> {
    const ticket = this.ticketDe(endereco);
    CICLO_DA_DEMANDA.exigir(carregarDemanda(this.deps.banco, ticket.demanda_id).demanda, "planejar");
    if (ticket.estado !== "em_execucao") {
      throw new ErroDeRegra(
        `o ticket de planejamento da demanda ${ticket.demanda_id} está ${ticket.estado} e não pode ser iniciado`,
        "só se inicia ou retoma o planejamento com o ticket aberto ou em execução",
      );
    }
    return super.iniciar(endereco);
  }

  /**
   * A reprovação é o último fato da conversa: o motivo dela vem antes da instrução, que pode ser de uma reabertura
   * anterior (ou a cópia do próprio motivo, quando a reprovação reabriu o ticket falho). Plano aprovado e depois
   * descartado: a conversa que o produziu não volta, senão o agente reenvia o mesmo plano; o replanejamento começa em
   * sessão nova e, já começado (execução depois da aprovação), é ele que se retoma.
   */
  protected override retomadaDe(
    ticket: TicketDemanda,
  ): Pick<OpcoesExecucaoDemanda, "retomada" | "iniciarEmSessaoNova"> {
    const ultima = carregarDemanda(this.deps.banco, ticket.demanda_id)
      .decisoes.filter((d) => d.ticket_id === ticket.ticket_id)
      .at(-1);
    if (ultima?.resultado === "reprovado") {
      return {
        retomada: montarRetornoAoAgente(
          tentativaAnteriorEmMemoria(Endereco.doTicket(ticket.demanda_id, ticket.ticket_id), {
            motivoDaReprovacao: existe(ultima.motivo, "a reprovação não tem motivo", "confira o banco"),
          }),
        ),
      };
    }
    return {
      ...super.retomadaDe(ticket),
      iniciarEmSessaoNova:
        ultima?.resultado === "aprovado" &&
        !execucoesDoTicket(this.deps.sessoes, ticket).some((e) => e.inicio >= ultima.em),
    };
  }

  /** O plano submetido leva a demanda ao gate, que decide; sem ele o ticket volta ao agente como nova Tentativa. */
  protected override conferirResultado(endereco: Endereco): Promise<ResultadoDaConferencia> {
    const { demanda } = carregarDemanda(this.deps.banco, endereco.demanda_id);
    return Promise.resolve(
      demanda.estado === "gate_planejamento"
        ? { tipo: "sucesso" }
        : {
            tipo: "reprovacao",
            motivo: "o planejamento terminou sem submeter o plano; submeta o plano com o campo `decisoes`",
          },
    );
  }

  /** A Decisão do gate do planejamento é quem conclui o ticket. */
  protected override aoConcluir(): Promise<void> {
    return Promise.resolve();
  }
}
