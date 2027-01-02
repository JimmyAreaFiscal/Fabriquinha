import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  CATALOGO_ETAPAS,
  DEFINICAO_DO_IMPLEMENTAR,
  type DefinicaoDaEtapa,
  Endereco,
  FABRIQUINHA,
  falhaPorServicoReiniciado,
  formatarTicketRef,
  rotuloDaCausa,
} from "../../../etapas/publico.ts";
import {
  type AgregadoDemanda,
  carregarDemanda,
  concluirTicketDeImplementacao,
  submeterEvidencia,
  type TicketDemanda,
  listarSessoesDosTickets,
} from "../../../processo/publico.ts";
import { type EspacoDeTrabalho, espacoDoTicket, ocupanteDoDono } from "../../../../repositorio/publico.ts";
import { evidenciasPendentes } from "../../../evidencias/publico.ts";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import {
  coletarVerificacoes,
  type Falha,
  HooksDoCommit,
  linhasDeFalha,
  montarVerificacoesDaEtapa,
  type OpcoesSonar,
  type RegistroDaVerificacao,
} from "../verificacoes/publico.ts";
import { type Ambiente, comAVezDoE2E, VezDoE2E } from "../../../../ambiente/publico.ts";
import { secaoDoPromptDoImplementar } from "./secao_do_prompt.ts";
import { buscarPersona } from "../../../../sessoes/publico.ts";
import { type AutoriaDoCommit, commitarTicketDemanda, marcaDoTicket } from "./commit_do_ticket.ts";
import { corrigeComentarioDaRodada } from "../encerrar_rodada/comentarios_da_rodada.ts";
import { gravarLogsDaDevolucao, removerLogsDaDevolucao } from "./logs_da_devolucao.ts";
import {
  ConducaoAgentica,
  type DepsDaConducao,
  type ResultadoDaConferencia,
} from "../conducao_de_etapa/conducao_de_etapa.ts";
import { projetosCadastrados, type ProjetoConduzido } from "../projetos_cadastrados.ts";

/** O que os testes injetam: a coleta das verificações e o limite do commit. */
export interface OpcoesDaImplementacao {
  coletarVerificacoes?: typeof coletarVerificacoes;
  opcoesSonar?: OpcoesSonar;
  /** Limite do `git commit`; o padrão é o dos comandos do projeto. */
  limiteCommitMs?: number;
}

/** Caracteres do fim do log de um comando de formato não reconhecido que vão à instrução de devolução. */
const FIM_DO_LOG = 2000;

/** Caracteres que o motivo de cada comando que falhou ocupa, no máximo. */
const LIMITE_DO_MOTIVO_DO_COMANDO = 3000;

/** Uma verificação que o Avaliador recusou, com o motivo dele. */
interface Recusa {
  verificacao: RegistroDaVerificacao;
  motivo: string;
}

/**
 * Submete a verificação como evidência da Fabriquinha, com os logs como anexos (copiados para uma pasta temporária,
 * que é de onde `submeterEvidencia` lê). Devolve a recusa, que não grava nada.
 */
function submeterVerificacao(
  banco: DatabaseSync,
  ticket: TicketDemanda,
  worktree: string,
  verificacao: RegistroDaVerificacao,
): Recusa | undefined {
  const { tipo, dados, logs } = verificacao;
  const saida = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-verificacao-")));
  try {
    const anexos = (logs.length ? logs : [{ nome: `${tipo}.log`, texto: JSON.stringify(dados, null, 2) }]).map(
      ({ nome, texto }) => {
        const caminho = join(saida, nome);
        writeFileSync(caminho, texto);
        return caminho;
      },
    );
    const avaliacao = submeterEvidencia(
      banco,
      {
        tipo,
        dono: Endereco.doTicket(ticket.demanda_id, ticket.ticket_id),
        produtor: FABRIQUINHA,
        dados,
        anexos,
      },
      { origens: { worktree, saida, fora: "da pasta temporária das verificações", copie: saida } },
    );
    return avaliacao.resultado === "recusada" ? { verificacao, motivo: avaliacao.motivo } : undefined;
  } finally {
    rmSync(saida, { recursive: true, force: true });
  }
}

/** O log do comando da falha técnica; a infraestrutura e a falha sem o nome do log não têm. */
function logDaFalha(verificacao: RegistroDaVerificacao, falha: Falha): { nome: string; texto: string } | undefined {
  return falha.classe === "tecnica" ? verificacao.logs.find((l) => l.nome === falha.log) : undefined;
}

/** Os logs, sem repetição, dos comandos que falharam nas verificações recusadas: os que passaram ficam de fora. */
function logsDosComandosQueFalharam(recusas: Recusa[]): { nome: string; texto: string }[] {
  const logs = recusas.flatMap(({ verificacao }) =>
    verificacao.falhas.flatMap((falha) => logDaFalha(verificacao, falha) ?? []),
  );
  return [...new Map(logs.map((log) => [log.nome, log])).values()];
}

/** A linha do comando que falhou e o que falhou nele, dentro do limite; o que não cabe vira "e mais N falhas". */
function motivoDoComandoQueFalhou(linhaDoComando: string, log: string): string {
  const falhas = linhasDeFalha(log);
  if (falhas.length === 0) return `${linhaDoComando}\n${log.slice(-FIM_DO_LOG)}`.trimEnd();
  const motivoComAsPrimeiras = (quantas: number): string => {
    const restantes = falhas.length - quantas;
    const aviso = restantes > 0 ? [`e mais ${String(restantes)} falhas: veja o log completo`] : [];
    return [linhaDoComando, ...falhas.slice(0, quantas), ...aviso].join("\n");
  };
  let quantas = falhas.length;
  while (quantas > 1 && motivoComAsPrimeiras(quantas).length > LIMITE_DO_MOTIVO_DO_COMANDO) quantas--;
  return motivoComAsPrimeiras(quantas).slice(0, LIMITE_DO_MOTIVO_DO_COMANDO);
}

/** `- <tipo>: <motivo>` de cada comando que falhou, com o que falhou nele; o log dos que passaram não entra. */
function relatorioDeReprovacao(recusas: Recusa[]): string {
  return recusas
    .flatMap(({ verificacao, motivo }) => {
      if (verificacao.falhas.length === 0) return [`- ${verificacao.tipo}: ${motivo}`];
      return verificacao.falhas.map((falha) => {
        const linhaDoComando = `- ${verificacao.tipo}: ${falha.motivo}`;
        const log = logDaFalha(verificacao, falha);
        return log ? motivoDoComandoQueFalhou(linhaDoComando, log.texto) : linhaDoComando;
      });
    })
    .join("\n\n");
}

export class ConducaoDeImplementar extends ConducaoAgentica {
  protected override readonly secaoDoPrompt = secaoDoPromptDoImplementar;

  private readonly opcoes: OpcoesDaImplementacao;

  constructor(
    deps: DepsDaConducao,
    opcoes: OpcoesDaImplementacao = {},
    definicao: DefinicaoDaEtapa = DEFINICAO_DO_IMPLEMENTAR,
  ) {
    super(definicao, deps);
    this.opcoes = opcoes;
  }

  /**
   * Com o commit do ticket já feito (queda antes da conclusão) NÃO coleta de novo: a worktree limpa faria o Sonar
   * aprovar sem analisar; usa as evidências gravadas e só completa o registro do commit.
   */
  protected override async conferirResultado(endereco: Endereco): Promise<ResultadoDaConferencia> {
    const { banco, ambientes, repositorio } = this.deps;
    const ticket = this.ticketDe(endereco);
    const ag = carregarDemanda(banco, ticket.demanda_id);
    const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
    const espaco = espacoDoTicket(ag, ticket, projeto, raizDo(banco));
    const ambiente = ambientes.ambienteDo(ocupanteDoDono(espaco.dono));
    const commitComMarca = await repositorio.gitNoEspaco(
      projeto,
      espaco,
      "log",
      "--fixed-strings",
      "--grep",
      marcaDoTicket(ticket),
      "--format=%H",
    );
    if (commitComMarca.trim() === "") {
      const naoPassou = await this.verificarEGravarEvidencias(ticket, ag, projeto, espaco, ambiente);
      if (naoPassou) return naoPassou;
    }
    const pendentes = evidenciasPendentes(carregarDemanda(banco, ticket.demanda_id), ticket, CATALOGO_ETAPAS);
    if (pendentes.length > 0) {
      return {
        tipo: "reprovacao",
        motivo: `o ticket já tem commit, mas faltam as evidências: ${pendentes.join(", ")}`,
      };
    }
    return this.commitarComHooks(ticket, ag, projeto, espaco, ambiente);
  }

  /** Coleta as verificações e grava como evidência as que o Avaliador aceita; devolve o que impede de seguir ao commit. */
  private async verificarEGravarEvidencias(
    ticket: TicketDemanda,
    ag: AgregadoDemanda,
    projeto: ProjetoConduzido,
    espaco: EspacoDeTrabalho,
    ambiente: Ambiente,
  ): Promise<ResultadoDaConferencia | undefined> {
    const { banco, repositorio } = this.deps;
    const { pasta: worktree } = espaco;
    const e2e = ag.rodadas.find((r) => r.rodada_id === ticket.rodada_id)?.e2e ?? false;
    const verificacoes = await (this.opcoes.coletarVerificacoes ?? coletarVerificacoes)({
      etapa: ticket.etapa,
      ambiente,
      projeto,
      e2e,
      ocuparVezDoE2E: (trabalho) =>
        ambiente.temDockerProprio
          ? trabalho()
          : comAVezDoE2E(
              new VezDoE2E(banco),
              ag.demanda.projeto,
              { ocupante: formatarTicketRef(ticket), origem: "verificacao" },
              trabalho,
            ),
      worktree,
      lerGitDoEspaco: (...argumentos) => repositorio.gitNoEspaco(projeto, espaco, ...argumentos),
      opcoes: this.opcoes.opcoesSonar,
    });
    if (this.deps.emParada()) return falhaPorServicoReiniciado;
    if (verificacoes.some((v) => v.passou === undefined)) {
      const falhasDeInfraestrutura = verificacoes.flatMap((v) => v.falhas.filter((f) => f.classe === "infraestrutura"));
      const [{ causa }] = falhasDeInfraestrutura as [Extract<Falha, { classe: "infraestrutura" }>];
      return {
        tipo: "falha_infraestrutura",
        causa,
        motivo: `${rotuloDaCausa(causa)}:\n${falhasDeInfraestrutura.map((f) => `- ${f.motivo}`).join("\n")}`,
      };
    }
    const recusas = verificacoes.flatMap((v) => submeterVerificacao(banco, ticket, worktree, v) ?? []);
    if (recusas.length === 0) return undefined;
    gravarLogsDaDevolucao(raizDo(banco), ticket, logsDosComandosQueFalharam(recusas));
    return { tipo: "reprovacao", motivo: relatorioDeReprovacao(recusas) };
  }

  /** A persona e o modelo e o effort da última execução do ticket; `undefined` na execução anterior às personas. */
  private autoriaDaUltimaExecucao(ticket: TicketDemanda): AutoriaDoCommit | undefined {
    const { banco, sessoes } = this.deps;
    const execucao = encontrado(
      listarSessoesDosTickets(sessoes, { demandas: [ticket.demanda_id] })
        .filter((sessao) => sessao.ticket_id === ticket.ticket_id)
        .flatMap((sessao) => sessao.execucoes)
        .at(-1),
      `o ticket ${marcaDoTicket(ticket)} não tem execução`,
      "confira o banco",
    );
    if (execucao.persona_id === undefined) return undefined;
    const persona = encontrado(
      buscarPersona(banco, execucao.persona_id),
      `a persona ${String(execucao.persona_id)} da execução ${execucao.id} não existe`,
      "confira o banco",
    );
    return { persona, configuracao_agente: execucao.configuracao_agente };
  }

  /** O commit do ticket passa pelos hooks do projeto; o hook que reprova devolve o ticket. */
  private async commitarComHooks(
    ticket: TicketDemanda,
    ag: AgregadoDemanda,
    projeto: ProjetoConduzido,
    espaco: EspacoDeTrabalho,
    ambiente: Ambiente,
  ): Promise<ResultadoDaConferencia> {
    const autoria = this.autoriaDaUltimaExecucao(ticket);
    const { hooks_do_commit: hooks } = montarVerificacoesDaEtapa(ticket.etapa, {
      hooks_do_commit: () =>
        new HooksDoCommit(async ({ limiteMs }) => {
          await commitarTicketDemanda(
            this.deps.repositorio,
            ticket,
            {
              projeto,
              espaco,
              tipo: ag.demanda.tipo === "funcionalidade" ? "feat" : "fix",
              titulo: ticket.titulo ?? ag.demanda.titulo,
              etapa: ticket.etapa,
              autoria,
              corrigeComentarioDoPR: corrigeComentarioDaRodada(this.deps.banco, ag, ticket),
            },
            limiteMs,
          );
        }),
    });
    let resultadoDosHooks;
    try {
      resultadoDosHooks = await hooks.executar({
        ambiente,
        worktree: espaco.pasta,
        limiteMs: this.opcoes.limiteCommitMs,
      });
    } catch (erro) {
      if (!this.deps.emParada()) throw erro;
      return falhaPorServicoReiniciado;
    }
    if (this.deps.emParada()) return falhaPorServicoReiniciado;
    if (resultadoDosHooks.tipo === "reprovacao") return { tipo: "reprovacao", motivo: resultadoDosHooks.motivo };
    if (resultadoDosHooks.tipo === "falha_infraestrutura") {
      return { tipo: "falha_infraestrutura", causa: resultadoDosHooks.causa, motivo: resultadoDosHooks.motivo };
    }
    return { tipo: "sucesso" };
  }

  /** Conclui o ticket e, com a última implementação da rodada concluída, leva a rodada à revisão. */
  protected override aoConcluir(endereco: Endereco): Promise<void> {
    const { banco, relogio } = this.deps;
    const ticket = this.ticketDe(endereco);
    concluirTicketDeImplementacao(banco, ticket, relogio);
    removerLogsDaDevolucao(raizDo(banco), ticket);
    return Promise.resolve();
  }
}
