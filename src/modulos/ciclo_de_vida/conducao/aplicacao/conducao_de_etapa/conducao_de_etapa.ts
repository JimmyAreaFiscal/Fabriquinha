/**
 * A condução de uma Etapa (CONCEITOS.md §2): o que a Fabriquinha faz do ticket que o Despacho reservou e lhe entregou, até
 * concluí-lo ou falhá-lo. As etapas agênticas compartilham o ciclo aqui; cada concreta só declara o que difere
 * (preparação, conferência, conclusão).
 */
import {
  type DefinicaoDaEtapa,
  Endereco,
  type FalhaDaTentativa,
  falhaDoErro,
  falhaPorServicoReiniciado,
  falhaQueExigeOAuditor,
} from "../../../etapas/publico.ts";
import {
  carregarDemanda,
  devolverTicketAoAgente,
  lerTentativasDasDemandas,
  registrarFalhaDoTicket,
  retornoAoAgenteDoTicket,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import { encontrado, existe } from "../../../../../shared/nucleo/erros.ts";
import { espacoDoTicket } from "../../../../repositorio/publico.ts";
import { escrever, raizDo } from "../../../../../shared/armazenamento/banco.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import type { anotar } from "../../../../../shared/infra/registro.ts";
import { type OpcoesExecucaoDemanda, iniciarExecucaoDemanda } from "../execucao/execucao_demanda.ts";
import { montarPromptDemanda } from "../prompt/prompt_demanda.ts";
import { instrucoesDeSistemaDoTicket } from "../prompt/instrucoes_de_sistema.ts";
import type { SecaoDoPrompt } from "../prompt/secoes_do_prompt.ts";
import type { ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import { projetosCadastrados } from "../projetos_cadastrados.ts";
import { limitesDasSessoes } from "../limites_das_sessoes.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

const LIMITE_DO_RESUMO_DA_REPROVACAO_TECNICA = 2000;

/** O que a condução de uma Etapa recebe do despacho, a cada ticket que ele entrega. */
export interface DepsDaConducao extends ModulosDoCiclo {
  relogio: Relogio;
  registro: typeof anotar;
  /** Limite de duração do agente, em minutos; sem ele vale o `timeoutMin` que a composição liga (limites_das_sessoes.ts). */
  limiteMin?: number;
}

/** O que a Etapa faz com o ticket que o despacho reservou para ela, até concluí-lo ou falhá-lo. */
export interface ConducaoDoTicket {
  conduzir(ticket: Endereco): Promise<void>;
}

export abstract class ConducaoDeEtapa implements ConducaoDoTicket {
  protected readonly definicao: DefinicaoDaEtapa;
  protected readonly deps: DepsDaConducao;

  constructor(definicao: DefinicaoDaEtapa, deps: DepsDaConducao) {
    this.definicao = definicao;
    this.deps = deps;
  }

  abstract conduzir(ticket: Endereco): Promise<void>;

  protected ticketDe(endereco: Endereco): TicketDemanda {
    const ticket_id = existe(endereco.ticket_id, `${endereco.toString()} não é um ticket`, "use I-n.Tm, como I-206.T3");
    return encontrado(
      carregarDemanda(this.deps.banco, endereco.demanda_id).tickets.find((t) => t.ticket_id === ticket_id),
      `o ticket ${endereco.toString()} não existe`,
      "use um ticket da demanda",
    );
  }

  protected falhar(ticket: TicketDemanda, falha: FalhaDaTentativa): Promise<void> {
    const { banco, relogio } = this.deps;
    registrarFalhaDoTicket(banco, ticket, falha, relogio);
    return Promise.resolve();
  }
}

type EspacoPreparado = NonNullable<OpcoesExecucaoDemanda["espaco"]>;

/** O que `conferirResultado` devolve: a etapa deu certo, foi reprovada (D05, o agente corrige) ou falhou. */
export type ResultadoDaConferencia = { tipo: "sucesso" } | { tipo: "reprovacao"; motivo: string } | FalhaDaTentativa;

type ExecucaoIniciada = ReturnType<typeof iniciarExecucaoDemanda>;

export abstract class ConducaoAgentica extends ConducaoDeEtapa {
  /** A seção do prompt que só esta Etapa lê, além das que o prompt de todo ticket tem. */
  protected readonly secaoDoPrompt?: SecaoDoPrompt;

  /** O prompt do ticket desta Etapa: o de todo ticket, com a seção que só ela lê. */
  montarPrompt(contexto: ContextoDoPrompt): string {
    return montarPromptDemanda(contexto, this.secaoDoPrompt, this.definicao.recebeSoOObjetivoDaDemanda === true);
  }

  /** Inicia a etapa e espera o fim dela: o agente roda, a conferência roda e o ticket é concluído ou falhado. */
  async conduzir(endereco: Endereco): Promise<void> {
    await (
      await this.iniciar(endereco)
    )?.fim;
  }

  /**
   * Prepara o Espaço do ticket reservado e sobe o agente, sem esperar o fim dele: devolve a execução em segundo plano (ou
   * nada, se a preparação falhou e o ticket já foi falhado).
   */
  async iniciar(endereco: Endereco): Promise<ExecucaoIniciada | undefined> {
    const { banco, registro } = this.deps;
    const ticket = this.ticketDe(endereco);
    const preparacao = this.prepararEspaco(ticket);
    if (preparacao === undefined) return this.subir(ticket, undefined);
    let espaco: EspacoPreparado;
    try {
      espaco = await preparacao;
    } catch (erro) {
      const falha = this.deps.emParada() ? falhaPorServicoReiniciado : falhaDoErro(erro);
      registro(`${raizDo(banco)}/log`, `preparação falhou: ${falha.motivo}`);
      await this.falhar(ticket, falha);
      return undefined;
    }
    return this.subir(ticket, espaco);
  }

  private subir(ticket: TicketDemanda, espaco: EspacoPreparado | undefined): ExecucaoIniciada {
    const { banco } = this.deps;
    return iniciarExecucaoDemanda(this.deps, ticket, {
      limiteMin: this.deps.limiteMin ?? limitesDasSessoes().timeoutMin(banco),
      modo: this.definicao.executor === "agente_interativo" ? "interativo" : "autonomo",
      ...this.retomadaDe(ticket),
      montarPrompt: (contexto) => this.montarPrompt(contexto),
      instrucoesDeSistema: instrucoesDeSistemaDoTicket,
      espaco,
      fechar: (_banco, _ticket, { falha }) => this.fechar(ticket, falha),
    });
  }

  /** Da falha do agente ou da conferência ao destino do ticket: concluído, devolvido ou falho. */
  private async fechar(ticket: TicketDemanda, falhaDoAgente: FalhaDaTentativa | undefined): Promise<void> {
    const endereco = Endereco.doTicket(ticket.demanda_id, ticket.ticket_id);
    const resultado = falhaDoAgente ?? (await this.conferirResultado(endereco));
    if (resultado.tipo === "sucesso") await this.aoConcluir(endereco);
    else if (resultado.tipo === "reprovacao") this.devolver(ticket, resultado.motivo);
    else await this.falhar(ticket, resultado);
  }

  /** O Espaço de Trabalho do ticket, criado antes do agente subir; sem preparação (`undefined`), a execução o cria. */
  protected prepararEspaco(ticket: TicketDemanda): Promise<EspacoPreparado> | undefined {
    const { banco } = this.deps;
    const ag = carregarDemanda(banco, ticket.demanda_id);
    const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
    const raiz = raizDo(banco);
    const espaco = espacoDoTicket(ag, ticket, projeto, raiz);
    return this.deps.repositorio.prepararEspaco(projeto, espaco, `${raiz}/log`);
  }

  /**
   * A devolução técnica (D05) ou a reabertura do Auditor que precede esta Tentativa vai ao prompt; só a etapa que
   * descarta a conversa anterior abre sessão nova.
   */
  protected retomadaDe(ticket: TicketDemanda): Pick<OpcoesExecucaoDemanda, "retomada" | "iniciarEmSessaoNova"> {
    return {
      retomada: retornoAoAgenteDoTicket(
        lerTentativasDasDemandas(this.deps.banco, [ticket.demanda_id]),
        ticket.ticket_id,
      ),
    };
  }

  /**
   * Padrão das etapas que o agente conclui pelo CLI (a Decisão do gate conclui o ticket): ainda em execução, o agente
   * saiu sem decidir e o ticket ficaria preso.
   */
  protected conferirResultado(endereco: Endereco): Promise<ResultadoDaConferencia> {
    return Promise.resolve(
      this.ticketDe(endereco).estado === "em_execucao"
        ? falhaQueExigeOAuditor("a revisão terminou sem registrar a decisão")
        : { tipo: "sucesso" },
    );
  }

  /** O que a etapa faz depois do resultado bom, além do que a própria Decisão do gate já fez. */
  protected abstract aoConcluir(endereco: Endereco): Promise<void>;

  /**
   * A reprovação técnica (D05): o ticket volta ao agente com o relatório ou, no limite das Tentativas, falha com ele. A
   * persona da última execução recebe o relatório, até {@link LIMITE_DO_RESUMO_DA_REPROVACAO_TECNICA} caracteres, como
   * entrada da memória dela.
   */
  private devolver(ticket: TicketDemanda, instrucao: string): void {
    const { banco, sessoes, relogio } = this.deps;
    escrever(banco, () => {
      devolverTicketAoAgente(banco, ticket, instrucao, relogio);
      const execucao = execucoesDoTicket(sessoes, ticket).at(-1);
      if (execucao?.persona_id === undefined) return;
      this.deps.registrarEntradaDaMemoria({
        persona_id: execucao.persona_id,
        fonte: "reprovacao_tecnica",
        texto: instrucao.slice(0, LIMITE_DO_RESUMO_DA_REPROVACAO_TECNICA),
        demanda_id: ticket.demanda_id,
        rodada_id: ticket.rodada_id,
        ticket_id: ticket.ticket_id,
        execucao_id: execucao.id,
        em: relogio.agora(),
      });
    });
  }
}

/** `seguir` passa ao próximo passo; `parar` encerra a condução (o passo já deixou o ticket devolvido, falho ou concluído). */
export type ResultadoDoPasso = "seguir" | "parar";

export interface PassoDaEtapa {
  nome: string;
  /** Falso quando o progresso gravado mostra que o passo já foi feito: a retomada pula até o que falhou. */
  pendente(ticket: Endereco): boolean;
  executar(ticket: Endereco): Promise<ResultadoDoPasso>;
}

/**
 * A etapa que a Fabriquinha conduz sozinha, sem agente (Não há Reprovação: CONCEITOS.md §6). A Tentativa retoma pelo
 * passo que falhou, sem refazer os que passaram; o erro que o passo deixar subir falha o ticket que ainda estiver em
 * execução.
 */
export abstract class ConducaoDeterministica extends ConducaoDeEtapa {
  protected abstract readonly passos: PassoDaEtapa[];

  async conduzir(endereco: Endereco): Promise<void> {
    const ticket = this.ticketDe(endereco);
    try {
      for (const passo of this.passos.filter((p) => p.pendente(endereco))) {
        if ((await passo.executar(endereco)) === "parar") return;
      }
    } catch (erro) {
      if (this.ticketDe(endereco).estado === "em_execucao") await this.falhar(ticket, falhaDoErro(erro));
      throw erro;
    }
  }
}

/**
 * A etapa em que o agente conversa com o Auditor (executor `agente_interativo`): o Espaço nasce com a sessão, e o fim do
 * pi não decide o ticket, que a Decisão do gate ou a conclusão da sessão fecham.
 */
export abstract class ConducaoInterativa extends ConducaoAgentica {
  protected override prepararEspaco(): undefined {
    return undefined;
  }

  protected override conferirResultado(): Promise<ResultadoDaConferencia> {
    return Promise.resolve({ tipo: "sucesso" });
  }
}
