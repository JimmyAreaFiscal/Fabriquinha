import {
  type Ator,
  DEFINICAO_DO_ENCERRAR_DEMANDA,
  type Endereco,
  etapaDoPapel,
  FABRIQUINHA,
  type FalhaDaTentativa,
  falhaDoErro,
  falhaQueExigeOAuditor,
} from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  carregarDemanda,
  type ComentarioDoPR,
  concluirEncerramentoDaDemanda,
  gravarComentarioDoPR,
  lerComentariosDoPR,
  LIMITE_DE_REABERTURAS_AUTOMATICAS,
  prDaDemanda,
  type ProblemaDaDemanda,
  reaberturasAutomaticasSeguidas,
  registrarBaseAtualizadaDoEncerramento,
  registrarConflitoDoEncerramento,
  registrarEsperaDoAvalDoAuditor,
  registrarFalhaDoEncerramento,
  registrarFalhaDoTicket,
  registrarIntegracaoFinal,
  registrarProblemaDaDemanda,
  registrarTentativaDoEncerramento,
  retomarEncerramentoAnteriorDaDemanda,
  solicitarIntegracaoFinal,
  submeterEvidencia,
  ticketAtualDaEtapa,
} from "../../../processo/publico.ts";
import type { DatabaseSync } from "node:sqlite";
import { escrever, raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { encontrado, ErroDeRegra, existe, mensagem } from "../../../../../shared/nucleo/erros.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import {
  espacoDaDemanda,
  exigirGit,
  type OpcoesVerificacao,
  type ProblemasDoPR,
} from "../../../../repositorio/publico.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { anotar, logDaOperacao } from "../../../../../shared/infra/registro.ts";
import {
  arquivoDoLogDoCheck,
  baixarLogDoCheckFalho,
  ConferenciaDoPR,
  descricaoDosChecksFalhos,
  descricaoDosComentariosAbertos,
  montarVerificacoesDaEtapa,
  motivoDoComentarioAberto,
} from "../verificacoes/publico.ts";
import { gravarLogsDaDevolucao } from "../implementar/logs_da_devolucao.ts";
import { montarArvorePRs, montarDemonstracaoLimpeza } from "./encerramento_demanda.ts";
import { publicarPRFinal } from "./publicacao_do_pr_final.ts";
import { postarRespostas, proporRespostas } from "./respostas_aos_comentarios.ts";
import { reprocessarMemoriaDasPersonasDaDemanda } from "./reprocessamento_da_memoria.ts";
import { devolverAmbienteDoEspaco } from "../devolucao_do_ambiente.ts";
import {
  ConducaoDeterministica,
  type DepsDaConducao,
  type PassoDaEtapa,
  type ResultadoDoPasso,
} from "../conducao_de_etapa/conducao_de_etapa.ts";
import { type ProjetoConduzido, projetosCadastrados } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

/**
 * Grava o encerramento do processo (`gravarEncerramentoDoProcesso`) junto da conclusão do pedido `demandaId`, na mesma
 * unidade de trabalho: o fluxo da conclusão do desenvolvimento (MELHORIAS §5.3), entre o Ciclo de Vida e Demandas.
 */
type ConcluirDesenvolvimento = (
  banco: DatabaseSync,
  demandaId: string,
  gravarEncerramentoDoProcesso: () => void,
) => void;

let conclusaoLigada: ConcluirDesenvolvimento | undefined;

/** A composição liga o fluxo da conclusão do desenvolvimento, uma vez, antes de qualquer condução. */
export const ligarConclusaoDoDesenvolvimento = (concluirDesenvolvimento: ConcluirDesenvolvimento): void => {
  conclusaoLigada = concluirDesenvolvimento;
};

const conclusaoDoDesenvolvimento = (): ConcluirDesenvolvimento =>
  encontrado(
    conclusaoLigada,
    "a conclusão do desenvolvimento não foi ligada ao Ciclo de Vida",
    "abra o banco por abrirBancoDaFabriquinha, que liga a conclusão do pedido em Demandas",
  );

type ReabrirDesenvolvimento = <Problema>(
  banco: DatabaseSync,
  demandaId: string,
  gravarProblemaDoProcesso: () => Problema,
) => Problema;

let reaberturaLigada: ReabrirDesenvolvimento | undefined;

/** A composição liga o fluxo da reabertura do desenvolvimento, uma vez, par da conclusão. */
export const ligarReaberturaDoDesenvolvimento = (reabrirDesenvolvimento: ReabrirDesenvolvimento): void => {
  reaberturaLigada = reabrirDesenvolvimento;
};

const reaberturaDoDesenvolvimento = (): ReabrirDesenvolvimento =>
  encontrado(
    reaberturaLigada,
    "a reabertura do desenvolvimento não foi ligada ao Ciclo de Vida",
    "abra o banco por abrirBancoDaFabriquinha, que liga a reabertura do pedido em Demandas",
  );

/**
 * CA-10: registra à mão o problema do encerramento, mas recusa antes de gravar qualquer coisa se a plataforma já mergeou
 * o PR final, mesmo que o agendador ainda não tenha gravado a integração.
 */
export async function registrarProblemaManualDoEncerramento(
  { banco, repositorio }: Pick<ModulosDoCiclo, "banco" | "repositorio">,
  demandaId: string,
  descricao: string,
  autor: Ator,
  relogio: Relogio,
): Promise<ProblemaDaDemanda> {
  const ag = carregarDemanda(banco, demandaId);
  const prFinal = ag.demanda.estado === etapaDoPapel("integra_a_demanda") ? prDaDemanda(ag) : undefined;
  if (prFinal !== undefined && ag.encerramento?.integracao === undefined) {
    const projeto = projetosCadastrados().projetoExistente(banco, ag.demanda.projeto);
    const leitura = await repositorio.situacaoDoPR(projeto, String(prFinal.numero), relogio);
    if (leitura.estado === "mergeado") {
      throw new ErroDeRegra("o PR final já foi integrado", "reabrir uma demanda integrada é outra demanda");
    }
  }
  const registrarProblema = () =>
    registrarProblemaDaDemanda(banco, demandaId, { passo: "manual", descricao }, autor, relogio);
  const { problemas } =
    ag.demanda.estado === "concluida"
      ? reaberturaDoDesenvolvimento()(banco, demandaId, registrarProblema)
      : registrarProblema();
  return existe(problemas.at(-1), `a demanda ${demandaId} não gravou o problema`, "confira o banco");
}

export interface OpcoesDoEncerramentoDaDemanda {
  /** Espera da verificação do PR (limite, intervalo e carência); o padrão é o de produção. */
  verificacao?: OpcoesVerificacao;
}

/** As evidências do encerramento não têm anexo: nenhuma origem é lida. */
const SEM_ORIGEM_DE_ANEXO = { worktree: "", saida: "", fora: "", copie: "" };

type NomeDoPasso = "check_final" | "integracao" | "limpeza";

/** A thread resolvida fora da Fabriquinha deixa de esperar resposta; reaberta, é tratada outra vez. */
function encerrarRespostasDasThreadsResolvidas(
  banco: DatabaseSync,
  gravados: readonly ComentarioDoPR[],
  abertas: ProblemasDoPR["comentariosAbertos"],
): void {
  for (const comentario of gravados) {
    if (comentario.estado === "postada" || abertas.some(({ id }) => id === comentario.thread)) continue;
    const { resposta: _, desfecho: __, indicacao: ___, ...semResposta } = comentario;
    gravarComentarioDoPR(
      banco,
      comentario.estado === "respondida" ? { ...comentario, estado: "postada" } : { ...semResposta, estado: "aberto" },
    );
  }
}

/**
 * Conduz o `encerrar_demanda` aberto de uma demanda em `encerrar_demanda`, reservando-o; a retomada começa pelo passo que
 * o progresso gravado mostra pendente:
 * - `check_final`: publica (ou reaproveita) o PR final e registra a tentativa; conflito com a base cria o
 *   `resolver_conflito` e devolve o ticket a `aberto`; check falho ou thread nova registra o problema e devolve a demanda
 *   a `revisar_demanda` (na terceira vez seguida, falha o ticket); thread já tratada ganha resposta proposta e, até o
 *   Auditor aceitar todas, o ticket volta a `aberto`; aceitas, são postadas e resolvidas e o PR é conferido de novo; erro
 *   da hospedagem falha o ticket. A demanda reaberta que não mudou código não publica PR: retoma o encerramento anterior,
 *   já integrado, e vai à limpeza;
 * - `integracao`: espera o humano aprovar e integrar o PR na plataforma: o ticket volta a `aberto` e cada ciclo do
 *   agendador relê o PR; PR fechado sem merge falha o ticket; mergeado sem a ponta da branch da demanda falha o ticket, sem
 *   integrar nem limpar; mergeado com ela, grava o SHA e reprocessa a memória das personas que atuaram na demanda, sem que a falha do reprocessamento impeça a conclusão; aberto, traz a base para a
 *   branch da demanda: base avançada sem conflito volta ao `check_final`, com conflito cria o `resolver_conflito`;
 * - `limpeza`: sobras falham o ticket e só elas se repetem; sem sobras, grava as evidências e conclui a demanda.
 */
export class ConducaoDeEncerrarDemanda extends ConducaoDeterministica {
  private readonly opcoes: OpcoesDoEncerramentoDaDemanda;

  protected readonly passos: PassoDaEtapa[] = [
    {
      nome: "check_final",
      pendente: (ticket) => {
        const encerramento = this.agregadoDe(ticket).encerramento;
        return encerramento?.integracao === undefined && !encerramento?.aguardando_merge_humano;
      },
      executar: (ticket) => this.conferirPRFinal(ticket),
    },
    {
      nome: "integracao",
      pendente: (ticket) => this.agregadoDe(ticket).encerramento?.integracao === undefined,
      executar: (ticket) => this.aguardarMergeHumano(ticket),
    },
    { nome: "limpeza", pendente: () => true, executar: (ticket) => this.limpar(ticket) },
  ];

  constructor(deps: DepsDaConducao, opcoes: OpcoesDoEncerramentoDaDemanda = {}) {
    super(DEFINICAO_DO_ENCERRAR_DEMANDA, deps);
    this.opcoes = opcoes;
  }

  /** O log do encerramento da demanda. */
  private logDoEncerramento(demanda_id: string): string {
    return logDaOperacao(raizDo(this.deps.banco), `encerramento-${demanda_id}`);
  }

  private async conferirPRFinal(endereco: Endereco): Promise<ResultadoDoPasso> {
    const { banco, relogio } = this.deps;
    const { demanda_id } = endereco;
    const ag = this.agregadoDe(endereco);
    const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
    if (await this.reabertaSemMudancaDeCodigo(ag, projeto)) {
      return this.retomarEncerramentoJaIntegrado(endereco, ag, projeto);
    }
    const log = this.logDoEncerramento(demanda_id);
    const publicado = await publicarPRFinal(this.deps, ag, projeto, log);
    registrarTentativaDoEncerramento(
      banco,
      demanda_id,
      {
        demanda_id,
        base: projeto.branch_base,
        pr: { numero: Number(publicado.id), url: publicado.url },
        sha: publicado.head,
      },
      FABRIQUINHA,
      relogio,
    );

    try {
      const { conferencia_do_pr: conferenciaDoPR } = montarVerificacoesDaEtapa("encerrar_demanda", {
        conferencia_do_pr: () =>
          new ConferenciaDoPR(this.deps.repositorio, projeto, publicado.id, log, {
            ...this.opcoes.verificacao,
            lerComentariosAbertos: true,
          }),
      });
      const prJaIntegrado =
        (await this.deps.repositorio.situacaoDoPR(projeto, publicado.id, relogio)).estado === "mergeado";
      const problemas = prJaIntegrado
        ? { conflito: false, checksFalhos: [], comentariosAbertos: [] }
        : await conferenciaDoPR.conferir();
      if (problemas.conflito) {
        registrarConflitoDoEncerramento(banco, demanda_id, { demanda_id }, FABRIQUINHA, relogio);
        return "parar";
      }
      const gravados = lerComentariosDoPR(banco, demanda_id, Number(publicado.id));
      encerrarRespostasDasThreadsResolvidas(banco, gravados, problemas.comentariosAbertos);
      const tratados = problemas.comentariosAbertos.flatMap(
        ({ id }) => gravados.find((g) => g.thread === id && g.estado !== "postada") ?? [],
      );
      const comentariosNovos = problemas.comentariosAbertos.filter(({ id }) => tratados.every((t) => t.thread !== id));
      const respostas = await proporRespostas(this.deps, ag, projeto, tratados);
      if (problemas.checksFalhos.length > 0 || comentariosNovos.length > 0) {
        const aDevolver = { checksFalhos: problemas.checksFalhos, comentariosAbertos: comentariosNovos };
        await this.devolverProblemasDoPRARevisao(endereco, ag, projeto, publicado, aDevolver, log);
        return "parar";
      }
      if (respostas.some((r) => r.estado !== "aceita" && r.estado !== "respondida")) {
        await devolverAmbienteDoEspaco(this.deps, { demanda_id });
        registrarEsperaDoAvalDoAuditor(banco, demanda_id, { demanda_id }, FABRIQUINHA, relogio);
        return "parar";
      }
      if (respostas.length > 0) {
        await postarRespostas(this.deps, projeto, respostas);
        return await this.conferirPRFinal(endereco);
      }
    } catch (erro) {
      this.falharPasso(endereco, "check_final", falhaDoErro(erro));
      return "parar";
    }

    await devolverAmbienteDoEspaco(this.deps, { demanda_id });
    solicitarIntegracaoFinal(banco, demanda_id, { demanda_id }, FABRIQUINHA, relogio);
    return "seguir";
  }

  /**
   * Check final falho ou comentário aberto: registra um só problema e devolve a demanda a `revisar_demanda`, com o
   * nome, o link e as linhas de falha do log de cada check (sem o log, só o nome e o link) e o autor, o local, o link e
   * o texto de cada comentário, que fica gravado na demanda. Na terceira vez seguida, falha o ticket.
   */
  private async devolverProblemasDoPRARevisao(
    endereco: Endereco,
    ag: AgregadoDemanda,
    projeto: ProjetoConduzido,
    publicado: { id: string; url: string },
    { checksFalhos, comentariosAbertos }: Pick<ProblemasDoPR, "checksFalhos" | "comentariosAbertos">,
    log: string,
  ): Promise<void> {
    const { banco, relogio, repositorio } = this.deps;
    const { demanda_id } = endereco;
    if (reaberturasAutomaticasSeguidas(ag) >= LIMITE_DE_REABERTURAS_AUTOMATICAS) {
      const falhos = checksFalhos.map((c) => [c.nome, c.url].filter(Boolean).join(" "));
      const motivos = [
        ...(falhos.length > 0 ? [`check final falho no PR ${publicado.url}: ${falhos.join(", ")}`] : []),
        ...comentariosAbertos.map(motivoDoComentarioAberto),
      ];
      this.falharPasso(
        endereco,
        "check_final",
        falhaQueExigeOAuditor(
          `limite de ${String(LIMITE_DE_REABERTURAS_AUTOMATICAS)} reaberturas automáticas atingido: ${motivos.join("; ")}`,
        ),
      );
      return;
    }
    const logsDosChecks: (string | undefined)[] = [];
    for (const check of checksFalhos) {
      logsDosChecks.push(await baixarLogDoCheckFalho(repositorio, projeto, publicado.id, check, log));
    }
    const descricaoDosComentarios =
      comentariosAbertos.length > 0 ? descricaoDosComentariosAbertos(publicado.url, comentariosAbertos) : "";
    const descricaoDosChecks =
      checksFalhos.length > 0
        ? descricaoDosChecksFalhos(publicado.url, checksFalhos, logsDosChecks, palavras(descricaoDosComentarios))
        : "";
    const descricao = [descricaoDosChecks, descricaoDosComentarios].filter((parte) => parte !== "").join("\n\n");
    const devolvida = escrever(banco, () => {
      const comProblema = registrarProblemaDaDemanda(
        banco,
        demanda_id,
        { passo: "check_final", descricao },
        FABRIQUINHA,
        relogio,
      );
      const problema = existe(
        comProblema.problemas.at(-1),
        `a demanda ${demanda_id} não gravou o problema`,
        "confira o banco",
      );
      for (const { id: thread, ...comentario } of comentariosAbertos) {
        const pr = Number(publicado.id);
        gravarComentarioDoPR(banco, {
          ...comentario,
          demanda_id,
          pr,
          thread,
          problema: problema.numero,
          estado: "aberto",
        });
      }
      return comProblema;
    });
    const revisao = existe(
      ticketAtualDaEtapa(devolvida, etapaDoPapel("revisa_a_demanda")),
      `a demanda ${demanda_id} não abriu o ticket de revisão`,
      "confira o banco",
    );
    const arquivosDosLogs = checksFalhos.flatMap((check, i) => {
      const texto = logsDosChecks[i];
      return texto === undefined ? [] : [{ nome: arquivoDoLogDoCheck(check.nome), texto }];
    });
    if (arquivosDosLogs.length > 0) gravarLogsDaDevolucao(raizDo(banco), revisao, arquivosDosLogs);
  }

  private async aguardarMergeHumano(endereco: Endereco): Promise<ResultadoDoPasso> {
    const { banco, relogio } = this.deps;
    const { demanda_id } = endereco;
    const ag = this.agregadoDe(endereco);
    const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
    const pr = existe(prDaDemanda(ag), `a demanda ${demanda_id} não tem PR final`, "registre a tentativa antes");
    const devolverParaEspera = () => {
      solicitarIntegracaoFinal(banco, demanda_id, { demanda_id }, FABRIQUINHA, relogio);
    };
    let leitura;
    try {
      leitura = await this.deps.repositorio.situacaoDoPR(projeto, String(pr.numero), relogio);
    } catch (erro) {
      devolverParaEspera();
      throw erro;
    }
    if (leitura.estado === "fechado") {
      this.falharPasso(
        endereco,
        "integracao",
        falhaQueExigeOAuditor(`o PR final ${pr.url} foi fechado sem merge: reabra-o e integre-o na plataforma`),
      );
      return "parar";
    }
    if (leitura.estado !== "mergeado") {
      await this.trazerBaseParaABranchDaDemanda(endereco, projeto, devolverParaEspera);
      return "parar";
    }
    const sha = existe(
      leitura.mergeSha,
      `a hospedagem não informou o merge do PR ${pr.url}`,
      "confira o PR na plataforma",
    );
    if (!(await this.commitContemABranchDaDemanda(projeto, ag, sha))) {
      this.falharPasso(
        endereco,
        "integracao",
        falhaQueExigeOAuditor(
          `o PR final ${pr.url} foi integrado sem os commits mais recentes da branch ${ag.demanda.branch}: a branch fica guardada, e o Auditor leva esses commits à base na plataforma`,
        ),
      );
      return "parar";
    }
    const pendentes = await this.deps.repositorio.pendenciasDeLimpeza(projeto, ag);
    registrarIntegracaoFinal(
      banco,
      demanda_id,
      { demanda_id, confirmada: true, sha, limpeza_pendente: pendentes },
      FABRIQUINHA,
      relogio,
    );
    await this.reprocessarMemoriaSemBloquear(endereco, projeto);
    return "seguir";
  }

  private async reabertaSemMudancaDeCodigo(ag: AgregadoDemanda, projeto: ProjetoConduzido): Promise<boolean> {
    return (
      ag.encerramentos_anteriores.length > 0 &&
      prDaDemanda(ag) === undefined &&
      (await this.commitContemABranchDaDemanda(projeto, ag, `refs/remotes/origin/${projeto.branch_base}`))
    );
  }

  private async retomarEncerramentoJaIntegrado(
    endereco: Endereco,
    ag: AgregadoDemanda,
    projeto: ProjetoConduzido,
  ): Promise<ResultadoDoPasso> {
    const { banco, relogio, repositorio } = this.deps;
    const { demanda_id } = endereco;
    await devolverAmbienteDoEspaco(this.deps, { demanda_id });
    const limpeza_pendente = await repositorio.pendenciasDeLimpeza(projeto, ag);
    retomarEncerramentoAnteriorDaDemanda(banco, demanda_id, { demanda_id, limpeza_pendente }, FABRIQUINHA, relogio);
    return "seguir";
  }

  private async commitContemABranchDaDemanda(
    projeto: ProjetoConduzido,
    ag: AgregadoDemanda,
    commit: string,
  ): Promise<boolean> {
    const { raiz_git, branch_base } = projeto;
    await exigirGit(raiz_git, "fetch", "origin", `+refs/heads/${branch_base}:refs/remotes/origin/${branch_base}`);
    const pontaDaBranch = (
      await exigirGit(raiz_git, "rev-parse", "--verify", `refs/heads/${ag.demanda.branch}^{commit}`)
    ).trim();
    return (await exigirGit(raiz_git, "merge-base", pontaDaBranch, commit)).trim() === pontaDaBranch;
  }

  private async trazerBaseParaABranchDaDemanda(
    endereco: Endereco,
    projeto: ProjetoConduzido,
    devolverParaEspera: () => void,
  ): Promise<void> {
    const { banco, relogio } = this.deps;
    const { demanda_id } = endereco;
    let atualizacao;
    try {
      ({ atualizacao } = await this.deps.repositorio.prepararEspaco(
        projeto,
        espacoDaDemanda(projeto, demanda_id, raizDo(banco)),
        this.logDoEncerramento(demanda_id),
        { atualizarComBase: true },
      ));
    } catch (erro) {
      devolverParaEspera();
      await devolverAmbienteDoEspaco(this.deps, { demanda_id });
      throw erro;
    }
    const resultado = existe(
      atualizacao,
      `a atualização da demanda ${demanda_id} com a base não devolveu resultado`,
      "confira o repositório do projeto",
    );
    if (resultado.status === "conflito") {
      registrarConflitoDoEncerramento(banco, demanda_id, { demanda_id }, FABRIQUINHA, relogio);
    } else if (resultado.status === "atualizada") {
      const sha = existe(
        resultado.commitDoMerge,
        `a atualização da demanda ${demanda_id} não informou o commit do merge`,
        "confira a branch da demanda",
      );
      registrarBaseAtualizadaDoEncerramento(banco, demanda_id, { demanda_id, sha }, FABRIQUINHA, relogio);
    } else {
      devolverParaEspera();
      await devolverAmbienteDoEspaco(this.deps, { demanda_id });
    }
  }

  private async reprocessarMemoriaSemBloquear(endereco: Endereco, projeto: ProjetoConduzido): Promise<void> {
    try {
      await reprocessarMemoriaDasPersonasDaDemanda(this.deps, endereco, projeto);
    } catch (erro) {
      anotar(this.logDoEncerramento(endereco.demanda_id), `reprocessamento da memória falhou: ${mensagem(erro)}`);
    }
  }

  private async limpar(endereco: Endereco): Promise<ResultadoDoPasso> {
    const { banco, relogio } = this.deps;
    const { demanda_id } = endereco;
    const ag = this.agregadoDe(endereco);
    const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
    const pendentes = existe(
      ag.encerramento,
      `a demanda ${demanda_id} não tem progresso de encerramento`,
      "registre a tentativa antes",
    ).limpeza_pendente;
    const feito = await this.deps.repositorio.limparEspaco(
      projeto,
      espacoDaDemanda(projeto, demanda_id, raizDo(banco)),
      this.logDoEncerramento(demanda_id),
      pendentes,
    );
    const sobras = [...feito.pendentes, ...feito.sobras];
    const demonstracao = montarDemonstracaoLimpeza(feito.removidos, sobras);
    const submissoes = [
      ...(sobras.length === 0
        ? [
            {
              tipo: "arvore_prs_criterios_custos" as const,
              dados: montarArvorePRs(
                carregarDemanda(banco, demanda_id),
                this.deps.sessoes.metricas({ demandas: [demanda_id], periodo: {} }),
              ),
            },
          ]
        : []),
      { tipo: "demonstracao_limpeza" as const, dados: demonstracao },
    ];
    for (const { tipo, dados } of submissoes) {
      const avaliacao = submeterEvidencia(
        banco,
        { tipo, dono: endereco, produtor: FABRIQUINHA, dados, anexos: [] },
        { origens: SEM_ORIGEM_DE_ANEXO },
      );
      if (avaliacao.resultado === "recusada") {
        if (sobras.length > 0) {
          this.falharPasso(
            endereco,
            "limpeza",
            falhaQueExigeOAuditor(
              [`${avaliacao.motivo}: a limpeza deixou ${sobras.join(", ")}`, ...feito.motivos].join("; "),
            ),
            sobras,
          );
          return "parar";
        }
        registrarFalhaDoTicket(banco, this.ticketDe(endereco), falhaQueExigeOAuditor(avaliacao.motivo), relogio);
        return "parar";
      }
    }
    conclusaoDoDesenvolvimento()(banco, demanda_id, () => {
      concluirEncerramentoDaDemanda(banco, demanda_id, { demanda_id, limpeza_pendente: [] }, FABRIQUINHA, relogio);
    });
    return "seguir";
  }

  private agregadoDe(endereco: Endereco): AgregadoDemanda {
    return carregarDemanda(this.deps.banco, endereco.demanda_id);
  }

  /** Registra a falha do passo no encerramento e no ticket. */
  private falharPasso(
    endereco: Endereco,
    passo: NomeDoPasso,
    falha: FalhaDaTentativa,
    limpeza_pendente: string[] = [],
  ): void {
    const { banco, relogio } = this.deps;
    registrarFalhaDoEncerramento(
      banco,
      endereco.demanda_id,
      {
        demanda_id: endereco.demanda_id,
        etapa: passo,
        motivo: falha.motivo,
        ...(falha.tipo === "falha_infraestrutura" && { causa: falha.causa }),
        limpeza_pendente,
      },
      FABRIQUINHA,
      relogio,
    );
  }
}
