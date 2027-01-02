import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import {
  resolverConfiguracaoAgente,
  formatarTicketRef,
  type FalhaDaTentativa,
  falhaDoErro,
  falhaInterrompidaPeloAuditor,
  falhaQueExigeOAuditor,
  CATALOGO_DE_ETAPAS,
  lerAtribuicaoGravadaDaEtapa,
  oAgenteDecideOGate,
  skillsAtribuidasNaEtapa,
} from "../../../etapas/publico.ts";
import { type Relogio, relogioDoSistema } from "../../../../../shared/nucleo/relogio.ts";
import {
  abrirTentativaDoTicket,
  type AgregadoDemanda,
  carregarDemanda,
  falharTicketEmExecucao,
  pedidosRecebidosEmLote,
  registrarPartidaDaDemanda,
  type TicketDemanda,
} from "../../../processo/publico.ts";
import { branchDemanda, espacoDoTicket, ocupanteDoDono } from "../../../../repositorio/publico.ts";
import type { Ambiente } from "../../../../ambiente/publico.ts";
import { encontrado, existe, mensagem } from "../../../../../shared/nucleo/erros.ts";
import {
  buscarPersona,
  ARQUIVO_DA_MEMORIA,
  entregarMemoriaDaPersona,
  entregarSkillsDaExecucao,
  listarMemoriaDaPersona,
  type ExecucaoAberta,
  type FalhaDaExecucao,
  type ModoTrabalho,
  type PreparoDoLancamento,
} from "../../../../sessoes/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { copiarArquivosParaPasta } from "../../../../../shared/armazenamento/arquivos.ts";
import { anexosDaDemanda } from "../../../evidencias/publico.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { triarPergunta } from "../politica_dos_agentes/auditor_automatico.ts";
import { falhaDaTentativaDaExecucao } from "../politica_dos_agentes/condutor.ts";
import { execucoesDoTicket, type TicketRef } from "../politica_dos_agentes/processo_do_ticket.ts";
import { lancamentoDoTicket } from "./lancamento_do_ticket.ts";
import { devolverAmbienteSeOTicketEsperaOHumano } from "../devolucao_do_ambiente.ts";
import { copiarLogsDaDevolucaoParaExecucao } from "../implementar/logs_da_devolucao.ts";
import type { ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";
import { instrucoesDeSistemaDoTicket } from "../prompt/instrucoes_de_sistema.ts";
import { projetosCadastrados, type ProjetoConduzido } from "../projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";

interface OpcoesComunsDaExecucao {
  limiteMin: number;
  modo?: Exclude<ModoTrabalho, "consulta">;
  /** Devolução ou reabertura do Auditor: o motivo vai ao prompt. */
  retomada?: ContextoDoPrompt["retomada"];
  /** Abre sessão nova mesmo com sessão no ticket: a conversa anterior foi descartada (plano aprovado e reaberto). */
  iniciarEmSessaoNova?: boolean;
  /** O que fazer com o ticket depois do encerramento do processo; sem ele, quem conduz a etapa o fecha. */
  fechar?: (banco: DatabaseSync, ref: TicketRef, resultado: { falha?: FalhaDaTentativa }) => Promise<void>;
  /** O Espaço que a condução já criou, com o Ambiente dele; sem ele, a execução o cria. */
  espaco?: { pasta: string; ambiente: Ambiente };
}

/** O prompt da execução: a mensagem do Auditor ou a montagem da Etapa, com o contexto que a execução junta. */
export type OpcoesExecucaoDemanda = OpcoesComunsDaExecucao &
  (
    | {
        /** Mensagem do Auditor ao retomar a sessão interativa: é o prompt da execução, sem remontar o contexto. */
        mensagem: string;
        montarPrompt?: undefined;
      }
    | {
        mensagem?: undefined;
        montarPrompt: (contexto: ContextoDoPrompt) => string;
        /** O que vai no prompt de sistema do agente, do mesmo contexto do prompt. */
        instrucoesDeSistema?: (contexto: ContextoDoPrompt) => string;
      }
  );

interface Conducao extends ModulosDoCiclo {
  ref: TicketRef;
  ag: AgregadoDemanda;
  ticket: TicketDemanda;
  projeto: ProjetoConduzido;
  opcoes: OpcoesExecucaoDemanda;
  relogio: Relogio;
}

/**
 * A branch da predecessora de que a worktree da demanda deve nascer: só o ticket da demanda sem partida gravada, com
 * exatamente uma predecessora não concluída (a liberada pela revisão integral dela), do mesmo projeto: a de outro não
 * tem a branch neste repositório. Sem ela, a demanda parte da base.
 */
function branchDaPredecessoraLiberadora({ banco, ag, ticket }: Conducao): string | undefined {
  const { id, partida, projeto } = ag.demanda;
  if (ticket.rodada_id !== undefined || partida !== undefined) return undefined;
  const naoConcluidas = pedidosRecebidosEmLote(banco, [id]).get(id)?.predecessorasPendentes;
  if (naoConcluidas?.length !== 1) return undefined;
  const liberadorasDoProjeto = [...pedidosRecebidosEmLote(banco, naoConcluidas).values()].filter(
    (liberadora) => liberadora.projeto === projeto,
  );
  return liberadorasDoProjeto.map((liberadora) => branchDemanda(liberadora.id)).at(0);
}

/**
 * O ticket roda na worktree do seu Espaço de Trabalho, no Ambiente que o Repositório alocou a ele. Quando a worktree da
 * demanda nasce da branch da predecessora liberadora, a partida (branch e commit) é gravada no processo, e a demanda
 * devolvida já a traz.
 */
async function espacoPreparadoDoTicket(
  c: Conducao,
  log: string,
): Promise<{ pasta: string; ambiente: Ambiente; ag: AgregadoDemanda }> {
  const { banco, repositorio, projeto, opcoes, ag, ticket } = c;
  if (opcoes.espaco) return { ...opcoes.espaco, ag };
  const espaco = espacoDoTicket(ag, ticket, projeto, raizDo(banco));
  const branchDePartida = branchDaPredecessoraLiberadora(c);
  const { pasta, ambiente, commitDePartida } = await repositorio.prepararEspaco(
    projeto,
    branchDePartida === undefined ? espaco : { ...espaco, base: branchDePartida },
    log,
  );
  const comPartida =
    branchDePartida !== undefined && commitDePartida !== undefined
      ? registrarPartidaDaDemanda(banco, ag.demanda.id, { branch: branchDePartida, commit: commitDePartida })
      : ag;
  return { pasta, ambiente, ag: comPartida };
}

/** As perguntas respondidas nas sessões de cada ticket anterior da rodada que foi reprovado, por ticket (só a revisão da rodada as lê). */
function perguntasDosTicketsReprovadosDaRodada({
  sessoes,
  ag,
  ticket,
}: Conducao): ContextoDoPrompt["perguntasDasRevisoesAnteriores"] {
  const sessoesDaDemanda = sessoes.listar({ demandas: [ag.demanda.id] });
  const idsDaRodada = new Set(ag.tickets.filter((t) => t.rodada_id === ticket.rodada_id).map((t) => t.ticket_id));
  return new Map(
    ag.decisoes
      .filter((d) => d.resultado === "reprovado" && d.ticket_id < ticket.ticket_id && idsDaRodada.has(d.ticket_id))
      .map((d) => [
        d.ticket_id,
        sessoesDaDemanda
          .filter((s) => s.ticket_id === d.ticket_id)
          .flatMap((s) => sessoes.conversa(s.id).perguntasRespondidas),
      ]),
  );
}

/** O SHA do commit de cada ticket da demanda que tem um (as revisões leem o que a Fabriquinha já verificou nele). */
function commitsDosTickets({ repositorio, ag }: Conducao): ContextoDoPrompt["commitsDosTickets"] {
  const { commits } = repositorio.metricas({ demandas: [ag.demanda.id], periodo: {} });
  return new Map(commits.map((commit) => [commit.ticket_id, commit.sha] as const));
}

/** A mensagem do Auditor é o prompt, sem remontar o prompt da Etapa; as instruções de sistema vão nos dois casos, do mesmo contexto. */
function promptEInstrucoesDeSistema(
  opcoes: OpcoesExecucaoDemanda,
  montarContexto: () => ContextoDoPrompt,
): { prompt: string; instrucoesDeSistema?: string } {
  const contexto = montarContexto();
  if (opcoes.mensagem !== undefined)
    return { prompt: opcoes.mensagem, instrucoesDeSistema: instrucoesDeSistemaDoTicket(contexto) };
  return { prompt: opcoes.montarPrompt(contexto), instrucoesDeSistema: opcoes.instrucoesDeSistema?.(contexto) };
}

/** O Espaço, o prompt e o lançamento do agente do ticket, na execução que Sessões abriu. */
async function prepararOAgente(
  c: Conducao,
  { sessao, execucao, dir, log }: ExecucaoAberta,
): Promise<PreparoDoLancamento> {
  const raiz = raizDo(c.banco);
  const { projeto, opcoes } = c;
  for (const sub of ["saida", "vazio"]) mkdirSync(join(dir, sub), { recursive: true });
  anotar(log, `E-${execucao.id} iniciada: ${c.ref.demanda_id}.T${String(c.ref.ticket_id)}, sessão ${sessao.id}`);
  const skillsEntregues = await entregarSkillsDaExecucao({
    banco: c.banco,
    raizDoCacheDoGit: raiz,
    execucaoId: execucao.id,
    pastaDaExecucao: dir,
    nomes: skillsAtribuidasNaEtapa(c.ticket.etapa, lerAtribuicaoGravadaDaEtapa(c.banco, c.ticket.etapa, projeto.nome)),
  });
  const { pasta: worktree, ambiente, ag } = await espacoPreparadoDoTicket(c, log);
  const anexos = anexosDaDemanda(c.banco, c.ref.demanda_id);
  const pastaDosAnexos = join(dir, "anexos");
  const anexosAusentes = new Set(
    copiarArquivosParaPasta(
      c.banco,
      pastaDosAnexos,
      anexos.map((a) => a.sha256),
    ),
  );
  const logsCopiadosParaAExecucao = copiarLogsDaDevolucaoParaExecucao(raiz, c.ref, dir);
  ambiente.abrigarProcesso(dir, sessao.id);
  const caminhoNoAmbiente = (caminhoNoHost: string): string => ambiente.caminhoNoAmbiente(caminhoNoHost);
  const personaDoAuditor = encontrado(
    buscarPersona(c.banco, projeto.persona_auditor_automatico),
    `a persona ${String(projeto.persona_auditor_automatico)} do Auditor automático não existe`,
    "aloque outra persona ao Auditor automático do projeto",
  );
  const personaDaExecucao = execucao.persona_id === undefined ? undefined : buscarPersona(c.banco, execucao.persona_id);
  const conteudoDaMemoria =
    personaDaExecucao === undefined
      ? undefined
      : entregarMemoriaDaPersona(c.banco, personaDaExecucao.id, dir).find(({ nome }) => nome === ARQUIVO_DA_MEMORIA)
          ?.conteudo;
  const { prompt, instrucoesDeSistema } = promptEInstrucoesDeSistema(opcoes, () => ({
    ...(personaDaExecucao && { persona: personaDaExecucao }),
    ...(conteudoDaMemoria !== undefined && { memoria: conteudoDaMemoria }),
    ag,
    ticket: c.ticket,
    projeto: { nome: projeto.nome, branch_base: projeto.branch_base },
    worktree: caminhoNoAmbiente(worktree),
    saida: caminhoNoAmbiente(join(dir, "saida")),
    skills: skillsEntregues.map(({ nome, descricao }) => ({ nome, descricao })),
    retomada: opcoes.retomada,
    logsDaDevolucao: logsCopiadosParaAExecucao.map(caminhoNoAmbiente),
    ...(oAgenteDecideOGate(c.ticket.etapa) &&
      CATALOGO_DE_ETAPAS[c.ticket.etapa].escopo === "rodada" && {
        perguntasDasRevisoesAnteriores: perguntasDosTicketsReprovadosDaRodada(c),
      }),
    commitsDosTickets: commitsDosTickets(c),
    anexos: anexos.map((a) => ({
      ...a,
      caminho: anexosAusentes.has(a.sha256) ? null : caminhoNoAmbiente(join(pastaDosAnexos, a.sha256)),
    })),
  }));
  return {
    lancamento: lancamentoDoTicket({
      instrucoesDeSistema,
      raiz,
      sessao: sessao.id,
      dir,
      repositorio: projeto.raiz_git,
      harness: projeto.harness,
      modo: sessao.modo,
      skills: skillsEntregues.map(({ nome }) => nome),
      ticket: c.ticket,
      etapasDoProjeto: projeto.etapas,
    }),
    cwd: worktree,
    ambiente,
    prompt,
    personaDoAuditorId: personaDoAuditor.id,
    triarPergunta: (pergunta) =>
      triarPergunta(
        c.sessoes,
        {
          modelo: projeto.modelo_auditor_automatico ?? personaDoAuditor.modelo,
          effort: projeto.effort_auditor_automatico ?? personaDoAuditor.effort,
          prompt_base: personaDoAuditor.prompt_base,
          memoria: listarMemoriaDaPersona(c.banco, personaDoAuditor.id),
        },
        { ticket: formatarTicketRef(c.ref), etapa: c.ticket.etapa, demanda: c.ag.demanda.titulo },
        pergunta,
        execucao.id,
      ),
  };
}

/** A preparação que falha anota o motivo no log da execução, e o erro segue para Sessões encerrá-la. */
async function prepararOAgenteAnotandoAFalha(c: Conducao, aberta: ExecucaoAberta): Promise<PreparoDoLancamento> {
  try {
    return await prepararOAgente(c, aberta);
  } catch (erro) {
    anotar(aberta.log, `preparação falhou: ${falhaDoErro(erro).motivo}`);
    throw erro;
  }
}

/** Depois do fim gravado: o que fazer com o ticket; a falha do fechamento falha o ticket, sem derrubar a condução. */
async function fecharOTicket(c: Conducao, log: string, falha: FalhaDaTentativa | undefined): Promise<void> {
  try {
    await c.opcoes.fechar?.(c.banco, c.ref, { falha });
  } catch (error_) {
    anotar(log, `fechamento falhou: ${mensagem(error_)}`);
    try {
      falharTicketEmExecucao(
        c.banco,
        c.ref,
        falhaQueExigeOAuditor(`fechamento falhou: ${mensagem(error_)}`),
        c.relogio,
      );
    } catch (erroFalha) {
      anotar(log, `falhar o ticket também falhou: ${mensagem(erroFalha)}`);
    }
  }
}

const daTentativa = (falha: FalhaDaExecucao | undefined): FalhaDaTentativa | undefined =>
  falha && falhaDaTentativaDaExecucao(falha);

/**
 * Inicia o ticket da demanda (sessão nova) ou o retoma (a sessão mais recente e a conversa dela, §7.3). Síncrona até
 * gravar a execução aberta: a recusa lança já. O pi roda em segundo plano; `fim` resolve com a execução encerrada e o
 * uso gravado.
 */
export function iniciarExecucaoDemanda(
  modulos: ModulosDoCiclo,
  ref: TicketRef,
  opcoes: OpcoesExecucaoDemanda,
  relogio: Relogio = relogioDoSistema,
): { id: string; fim: Promise<FalhaDaTentativa | undefined> } {
  const { banco } = modulos;
  const ag = carregarDemanda(banco, ref.demanda_id);
  const ticket = encontrado(
    ag.tickets.find((t) => t.ticket_id === ref.ticket_id),
    `o ticket ${ref.demanda_id}.T${String(ref.ticket_id)} não existe`,
    "confira o endereço do ticket",
  );
  const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
  const configuracaoAgente = resolverConfiguracaoAgente({
    ticket: ticket.configuracao_agente,
    etapaDoProjeto: projeto.etapas.find((e) => e.etapa === ticket.etapa)?.configuracao_agente,
    padrao: {},
  });
  const personaDaEtapa = projeto.etapas.find((e) => e.etapa === ticket.etapa)?.persona_id;
  const c: Conducao = { ...modulos, ref, ag, ticket, projeto, opcoes, relogio };
  const lancada = modulos.sessoes.lancar({
    contexto: { demanda_id: ref.demanda_id, ticket_id: ref.ticket_id },
    modo: opcoes.modo ?? "autonomo",
    ...(opcoes.iniciarEmSessaoNova && { sessaoNova: true }),
    configuracao_agente: configuracaoAgente,
    persona_id: personaDaEtapa,
    limiteMin: opcoes.limiteMin,
    relogio,
    aoAbrir: (aberta) => {
      abrirTentativaDoTicket(banco, ref, aberta.execucao);
    },
    preparar: (aberta) => prepararOAgenteAnotandoAFalha(c, aberta),
    aoEncerrar: async (aberta, falha) => {
      await fecharOTicket(c, aberta.log, daTentativa(falha));
      await devolverAmbienteSeOTicketEsperaOHumano(modulos, ref);
    },
  });
  return { id: lancada.execucao.id, fim: lancada.fim.then(daTentativa) };
}

/**
 * Interrompe a execução aberta do ticket. Com condução viva, o SIGTERM no grupo faz Sessões gravar a falha; órfã (sem
 * condução, ex.: serviço reiniciado), SIGKILL pelo Ambiente do Espaço e encerra direto. Sem execução aberta, recusa antes
 * de escrever.
 */
export function interromperExecucaoDemanda(
  { banco, ambientes, sessoes }: Pick<ModulosDoCiclo, "banco" | "ambientes" | "sessoes">,
  ref: TicketRef,
  relogio: Relogio = relogioDoSistema,
): void {
  const execucao = existe(
    execucoesDoTicket(sessoes, ref).find((e) => e.fim == null),
    `o ticket ${ref.demanda_id}.T${String(ref.ticket_id)} não tem execução em andamento`,
    "só se interrompe uma execução aberta",
  );
  sessoes.interromper(execucao.id, {
    ambiente: () => {
      const ag = carregarDemanda(banco, ref.demanda_id);
      const ticket = encontrado(
        ag.tickets.find((t) => t.ticket_id === ref.ticket_id),
        `o ticket ${formatarTicketRef(ref)} não existe`,
        "use um ticket da demanda",
      );
      const projeto = projetosCadastrados().carregarProjeto(banco, ag.demanda.projeto);
      return ambientes.ambienteDo(ocupanteDoDono(espacoDoTicket(ag, ticket, projeto, raizDo(banco)).dono));
    },
    aoEncerrar: () => {
      falharTicketEmExecucao(banco, ref, falhaInterrompidaPeloAuditor, relogio);
    },
    relogio,
  });
}

/** Interrompe, uma vez por ticket, as execuções abertas das demandas `canceladas`; roda depois do commit. */
export function interromperExecucoesDasDemandas(
  modulos: Pick<ModulosDoCiclo, "banco" | "ambientes" | "sessoes">,
  canceladas: readonly string[],
): void {
  const abertas = modulos.sessoes.listar({ demandas: canceladas, abertas: true });
  const tickets = new Map(
    abertas.map(({ demanda_id, ticket_id }) => [`${demanda_id}.${String(ticket_id)}`, { demanda_id, ticket_id }]),
  );
  for (const ref of tickets.values()) interromperExecucaoDemanda(modulos, ref);
}
