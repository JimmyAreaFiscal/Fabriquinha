import { existe } from "../../../../../shared/nucleo/erros.ts";
import { secaoDoPromptDoEncerrarRodada } from "./secao_do_prompt.ts";
import { DEFINICAO_DO_ENCERRAR_RODADA, type Endereco, FABRIQUINHA, falhaDoErro } from "../../../etapas/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { carregarDemanda, registrarEsperaDoAvalNaRodada, tentativasDoTicket } from "../../../processo/publico.ts";
import { comentariosNaoPostadosDaRodada, esperaSoOAuditor } from "./comentarios_da_rodada.ts";
import { devolverAmbienteSeOTicketEsperaOHumano } from "../devolucao_do_ambiente.ts";
import { aprovarPRRodadaSeAutomatico } from "./gate_do_pr/aprovacao_pr_rodada.ts";
import { conferirEncerramentoRodada, type RefRodada } from "./encerramento_rodada.ts";
import {
  ConducaoAgentica,
  type DepsDaConducao,
  type ResultadoDaConferencia,
} from "../conducao_de_etapa/conducao_de_etapa.ts";

/**
 * A condução do `encerrar_rodada`: o pi escreve a documentação do PR; depois dele a Fabriquinha grava a produtividade,
 * incorpora a ponta da demanda, publica o PR da rodada e o confere. No gate do PR o ticket fica em execução, âncora dele.
 */
export class ConducaoDeEncerrarRodada extends ConducaoAgentica {
  protected override readonly secaoDoPrompt = secaoDoPromptDoEncerrarRodada;

  constructor(deps: DepsDaConducao) {
    super(DEFINICAO_DO_ENCERRAR_RODADA, deps);
  }

  /**
   * Com o PR publicado e comentário da rodada por postar, o agente não sobe: esperando só o Auditor, o ticket volta a
   * `aberto` sem republicar; do contrário, o PR é conferido direto.
   */
  override async iniciar(endereco: Endereco) {
    const { banco, relogio } = this.deps;
    const ticket = this.ticketDe(endereco);
    const ref = this.rodadaDe(endereco);
    const ag = carregarDemanda(banco, ref.demanda_id);
    const publicou = ag.evidencias.some((e) => e.ticket_id === ticket.ticket_id && e.tipo === "pr_aberto");
    const porPostar = publicou ? comentariosNaoPostadosDaRodada(banco, ag, ref.rodada_id) : [];
    if (porPostar.length === 0) return super.iniciar(endereco);
    const conferiuSemErro = tentativasDoTicket(ag.tentativas, ticket.ticket_id).at(-1)?.resultado?.tipo === "sucesso";
    if (conferiuSemErro && esperaSoOAuditor(porPostar)) {
      const encerramento = { ...ref, ticket_id: ticket.ticket_id };
      registrarEsperaDoAvalNaRodada(banco, ref.demanda_id, encerramento, FABRIQUINHA, relogio);
      return undefined;
    }
    await this.fechar(ticket, undefined);
    await devolverAmbienteSeOTicketEsperaOHumano(this.deps, ticket);
    return undefined;
  }

  /** O erro da publicação ou da conferência falha o ticket; com PR problemático a rodada volta a `implementar` e é sucesso. */
  protected override async conferirResultado(endereco: Endereco): Promise<ResultadoDaConferencia> {
    const { banco, relogio, registro } = this.deps;
    try {
      await conferirEncerramentoRodada(this.deps, relogio, this.rodadaDe(endereco));
      return { tipo: "sucesso" };
    } catch (erro) {
      const falha = falhaDoErro(erro);
      registro(`${raizDo(banco)}/log`, `encerramento da rodada falhou: ${falha.motivo}`);
      return falha;
    }
  }

  /** No projeto com a aprovação automática, o PR que chegou ao gate é aprovado ali mesmo. */
  protected override async aoConcluir(endereco: Endereco): Promise<void> {
    const { banco } = this.deps;
    const ref = this.rodadaDe(endereco);
    await aprovarPRRodadaSeAutomatico(this.deps, carregarDemanda(banco, ref.demanda_id), ref);
  }

  private rodadaDe(endereco: Endereco): RefRodada {
    const ticket = this.ticketDe(endereco);
    const rodada_id = existe(
      ticket.rodada_id,
      `o ticket ${endereco.toString()} não é de uma rodada`,
      "use um ticket de rodada",
    );
    return { demanda_id: ticket.demanda_id, rodada_id };
  }
}
