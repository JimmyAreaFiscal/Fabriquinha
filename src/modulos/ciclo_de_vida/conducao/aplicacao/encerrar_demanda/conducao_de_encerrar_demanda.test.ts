import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import { abrirBancoTemporario } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  type AgregadoDemanda,
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  descartarRespostaReprovada,
  gravarComentarioDoPR,
  lerComentariosDoPR,
  prDaDemanda,
  motivoDaFalhaDoTicket,
  podeTentarEncerramento,
  carregarDemanda,
} from "../../../processo/publico.ts";
import { leiturasDoCicloDeVida } from "../../../coordenacao/aplicacao/leituras_do_ciclo_de_vida.ts";
import { Configuracao, salvarConfiguracao } from "../../../despacho/publico.ts";
import { AUDITOR, FABRIQUINHA, Endereco } from "../../../etapas/publico.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import {
  concluirResolucaoConflito,
  registrarProblemaNoEncerramento,
} from "../../../processo/nucleo/transicoes/transicoes_encerramento.ts";
import {
  gravarCommitDemanda,
  cursorDaBase,
  pendenciasDeLimpeza,
  garantirWorktreeDemanda,
  garantirWorktreeRodada,
} from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { gravarAgregadoPronto } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { hospedagemFalsa } from "../../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import {
  criarRepositorioDeTeste,
  commitarArquivo,
  rodarGit,
} from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import {
  ConducaoDeEncerrarDemanda,
  type OpcoesDoEncerramentoDaDemanda,
  registrarProblemaManualDoEncerramento,
} from "./conducao_de_encerrar_demanda.ts";
import type { DepsDaConducao } from "../conducao_de_etapa/conducao_de_etapa.ts";
import { instalarPiFalso } from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import {
  carregarSessoesDoContexto,
  comSessoesDoContexto,
  criarSessao,
  iniciarExecucao,
  pastasDoProcesso,
} from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import {
  buscarPersona,
  listarEntradasDaPersona,
  listarMemoriaDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
  registrarFeedbackDaPersona,
} from "../../../../sessoes/publico.ts";
import { AmbienteHostLocal, modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { reservarTicketParaAFabriquinha } from "../../../despacho/publico.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { registrarProjeto } from "../../../../../../apoio-testes/demandas_de_teste.ts";
import { montarDemandasDoBanco } from "../../../../../server/system/banco_da_fabriquinha.ts";

import { comandoQueSaiComCodigo } from "../../../../comandos_de_shell_para_teste.ts";

const ambiente = new AmbienteHostLocal();

const em = "2026-01-01T00:00:00.000Z";
const temporario = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-encerramento-demanda-")));
process.env.GH_TOKEN = "token-do-servico";

const hospedagem = hospedagemFalsa(temporario);
beforeEach(() => {
  hospedagem.zerar();
});

const abertos: DatabaseSync[] = [];
after(() => {
  for (const b of abertos) b.close();
  rmSync(temporario, { recursive: true, force: true });
});

const D = "I-206";
const BRANCH_DEMANDA = "fabriquinha/I-206";
const BRANCH_RODADA = "fabriquinha/I-206-1";
const REF = { demanda_id: D, rodada_id: 1 };
const URL_PR = "https://github.com/org/loja/pull/1";

interface Opcoes {
  estadoDoTicket?: "aberto" | "em_execucao";
  estado?: "encerrar_demanda" | "em_execucao";
  semTicket?: boolean;
  encerramento?: object;
  pullRequests?: object[];
  problemas?: object[];
  hospedagemDoProjeto?: "github" | "azure-devops";
}

/** Projeto `loja` com base `develop`; demanda I-206 em encerramento, com a rodada 1 e um commit de ticket na demanda. */
async function cenario({
  estadoDoTicket = "aberto",
  estado = "encerrar_demanda",
  semTicket = false,
  encerramento,
  pullRequests = [],
  problemas = [],
  hospedagemDoProjeto = "github",
}: Opcoes = {}) {
  const c = criarRepositorioDeTeste([], "develop");
  const { banco } = abrirBancoTemporario(c.raiz);
  abertos.push(banco);
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "develop",
    chave_sonarqube: "k",
    raiz_git: c.repo,
    hospedagem: hospedagemDoProjeto,
    etapas: [],
    verificacoes: {
      fitness: [{ nome: "f", comando: comandoQueSaiComCodigo(0), descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: comandoQueSaiComCodigo(0) }],
    },
  });
  const ticket = (ticket_id: number, etapa: string, st: string, extra: object = {}) => ({
    demanda_id: D,
    ticket_id,
    etapa,
    estado: st,
    estado_alterado_em: em,
    criado_por: FABRIQUINHA,
    ...extra,
  });
  gravarAgregadoPronto(banco, {
    demanda: {
      id: D,
      projeto: "loja",
      titulo: "Demanda",
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
      enviada: true,
      branch: BRANCH_DEMANDA,
    },
    rodadas: [
      {
        ...REF,
        titulo: "r1",
        estado: "concluida",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
        e2e: false,
        branch: BRANCH_RODADA,
      },
    ],
    dependencias_rodada: [],
    criterios_citados: [],
    tickets: [
      ticket(3, "implementar", "concluido", { titulo: "Primeiro", rodada_id: 1 }),
      ...(semTicket ? [] : [ticket(8, "encerrar_demanda", estadoDoTicket)]),
    ],
    tentativas: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas,
    encerramentos_anteriores: [],
    decisoes: [],
    evidencias: [],
    pull_requests: pullRequests,
    ...(encerramento && { encerramento }),
  } as unknown as AgregadoDemanda);
  const demanda = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, D, c.log);
  const rodada = await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, REF, c.log);
  /** Commita na demanda e, com `ticket`, registra o commit como desse ticket. */
  const commitar = (arquivo: string, ticketId?: number) => {
    const sha = commitarArquivo(demanda, arquivo, `${arquivo}\n`);
    if (ticketId !== undefined) {
      gravarCommitDemanda(banco, D, ticketId, {
        sha,
        mensagem: `feat: ${arquivo} [I-206/T-${String(ticketId)}]`,
        em,
        arquivos: [],
      });
    }
    return sha;
  };
  commitar("a.txt", 3);
  rodarGit(c.repo, "push", "-q", "origin", BRANCH_RODADA);
  rodarGit(c.repo, "branch", "alheia", "develop");
  rodarGit(c.repo, "push", "-q", "origin", "alheia");
  return {
    ...c,
    banco,
    demanda,
    rodada,
    commitar,
    ag: () => carregarDemanda(banco, D),
    ticket: () => carregarDemanda(banco, D).tickets.find((t) => t.ticket_id === 8),
    motivo: () => {
      const ag = carregarDemanda(banco, D);
      const ticket = ag.tickets.find((t) => t.ticket_id === 8);
      assert.ok(ticket);
      return motivoDaFalhaDoTicket(ag.tentativas, ticket);
    },
    noRemoto: (branch: string) => rodarGit(c.bare, "for-each-ref", "--format=%(refname:short)", `refs/heads/${branch}`),
    /** O Auditor ou a retomada reabrem o `encerrar_demanda` falho; a condução o reserva. */
    reabrir: () =>
      comDemanda(banco, D, (a) => ({
        ...a,
        tickets: a.tickets.map((t) => (t.ticket_id === 8 ? { ...t, estado: "aberto" as const } : t)),
      })),
  };
}

/** Conduz o `encerrar_demanda` aberto, como o agendador, e devolve a demanda no fim do que deu para fazer. */
async function conduzir(
  banco: DatabaseSync,
  opcoes: OpcoesDoEncerramentoDaDemanda = {},
  deps: Partial<DepsDaConducao> = {},
  ticketId = 8,
) {
  await new ConducaoDeEncerrarDemanda(
    { ...modulosDoCicloDeTeste(banco), relogio: relogioFixo("2026-01-01T00:00:00.000Z"), registro: anotar, ...deps },
    opcoes,
  ).conduzir(reservadoPeloDespacho(banco, Endereco.doTicket(D, ticketId)));
  return carregarDemanda(banco, D);
}

test("com o fluxo da conclusão que a composição liga, o pedido fica concluído junto do encerramento do processo", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  const ag = await conduzir(c.banco);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(montarDemandasDoBanco(c.banco).pedido(D).situacao, "concluido");
});

const merges = () => hospedagem.chamadas().filter((x) => x.args.slice(0, 2).join(" ") === "pr merge");
const leiturasDasThreads = () =>
  hospedagem.chamadas().filter(({ args }) => args.includes("graphql") || args.includes("pullRequestThreads"));

/** O humano integra o PR final na plataforma; o próximo ciclo do agendador reserva o ticket e conduz o encerramento. */
async function integrarComoHumano(c: Awaited<ReturnType<typeof cenario>>) {
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  return conduzir(c.banco);
}

test("CA-1, CA-9, CA-11, CA-13, CA-14 e CA-15: PR final para a base configurada, espera o merge humano, limpa e conclui", async () => {
  const c = await cenario();

  const aguardando = await conduzir(c.banco);

  assert.deepEqual(merges(), []);
  assert.equal(aguardando.encerramento?.aguardando_merge_humano, true);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(aguardando.demanda.estado, "encerrar_demanda");
  assert.equal(existsSync(c.demanda), true);

  const antes = hospedagem.chamadas().length;
  await conduzir(c.banco);
  assert.deepEqual(
    hospedagem
      .chamadas()
      .slice(antes)
      .map((x) => x.args.slice(0, 2).join(" ")),
    ["pr view"],
  );
  assert.equal(c.ticket()?.estado, "aberto");

  const ag = await integrarComoHumano(c);

  const [pr] = hospedagem.prs();
  assert.equal(hospedagem.prs().length, 1);
  assert.deepEqual([pr?.head, pr?.base], [BRANCH_DEMANDA, "develop"]);
  assert.equal(pr?.titulo, "feat: Demanda [I-206]");
  assert.ok(pr.corpo.startsWith("<!-- fabriquinha I-206 -->"));
  const prFinal = prDaDemanda(ag);
  assert.deepEqual([prFinal?.numero, prFinal?.url, prFinal?.estado], [1, URL_PR, "integrado"]);
  assert.equal(ag.encerramento?.base, "develop");
  assert.equal(ag.encerramento.integracao?.sha, pr.mergeSha);
  assert.deepEqual(ag.encerramento.limpeza_pendente, []);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(c.ticket()?.estado, "concluido");
  assert.equal(c.noRemoto("develop"), "develop");
  assert.equal(c.noRemoto("alheia"), "alheia");
  assert.equal(c.noRemoto(BRANCH_DEMANDA), "");
  assert.equal(c.noRemoto(BRANCH_RODADA), "");
  assert.equal(rodarGit(c.repo, "branch", "--list", "develop", "alheia", "fabriquinha/*").split("\n").length, 2);
  assert.equal(existsSync(c.demanda) || existsSync(c.rodada), false);
  const tipos = ag.evidencias.filter((e) => e.ticket_id === 8).map((e) => e.tipo);
  assert.deepEqual(tipos.toSorted(), ["arvore_prs_criterios_custos", "demonstracao_limpeza"]);
  assert.deepEqual(
    ag.evidencias.filter((evidencia) => evidencia.ticket_id === 8).map((evidencia) => evidencia.autor),
    [FABRIQUINHA, FABRIQUINHA],
  );
  const limpeza = ag.evidencias.find((e) => e.tipo === "demonstracao_limpeza")?.dados as {
    removidas: { tipo: string }[];
    sobras: unknown[];
  };
  assert.equal(limpeza.removidas.length, 6);
  assert.deepEqual(Object.keys(limpeza).toSorted(), ["removidas", "sobras"]);
  assert.deepEqual(limpeza.sobras, []);
  const arvore = ag.evidencias.find((e) => e.tipo === "arvore_prs_criterios_custos")?.dados as {
    sha_integracao: string;
    custos: { internos: { situacao: string }; externos: { total: { valor: number } } };
  };
  assert.equal(arvore.sha_integracao, pr.mergeSha);
  assert.equal(arvore.custos.internos.situacao, "conhecido");
  assert.equal(arvore.custos.externos.total.valor, 0);
});

function reabrirAprovadaNaRevisao(banco: DatabaseSync) {
  comDemanda(banco, D, (ag) => {
    const reaberta = registrarProblemaNoEncerramento(
      ag,
      { demanda_id: D, passo: "manual", descricao: "quebra em produção" },
      AUDITOR,
      { agora: em },
    );
    return {
      ...reaberta,
      demanda: { ...reaberta.demanda, estado: "encerrar_demanda" as const },
      tickets: [
        ...reaberta.tickets.map((t) => (t.etapa === "revisar_demanda" ? { ...t, estado: "concluido" as const } : t)),
        {
          demanda_id: D,
          ticket_id: 10,
          etapa: "encerrar_demanda" as const,
          estado: "aberto" as const,
          estado_alterado_em: em,
          criado_por: FABRIQUINHA,
        },
      ],
    };
  });
}

test("I-435 D-1: a demanda reaberta sem commit novo conclui sem publicar PR, com o PR final e o SHA anteriores", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const primeira = await integrarComoHumano(c);
  reabrirAprovadaNaRevisao(c.banco);
  await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, D, c.log);

  const ag = await conduzir(c.banco, {}, {}, 10);

  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(hospedagem.prs().length, 1);
  assert.deepEqual(ag.pull_requests, primeira.pull_requests);
  assert.deepEqual(ag.encerramento?.integracao, primeira.encerramento?.integracao);
  assert.deepEqual(ag.encerramentos_anteriores, []);
  assert.equal(rodarGit(c.repo, "branch", "--list", BRANCH_DEMANDA), "");
  assert.equal(existsSync(c.demanda), false);
});

test("CA-4 e CA-5: a demanda concluída e reaberta por um problema abre um PR final novo, de outro número, a partir da base com o merge anterior", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const ag1 = await integrarComoHumano(c);
  assert.equal(ag1.demanda.estado, "concluida");
  const [primeiroPr] = hospedagem.prs();
  assert.ok(primeiroPr?.mergeSha);

  reabrirAprovadaNaRevisao(c.banco);
  const novaDemanda = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, D, c.log);
  rodarGit(novaDemanda, "merge-base", "--is-ancestor", primeiroPr.mergeSha, "HEAD");
  assert.equal(novaDemanda, c.demanda);
  c.commitar("b.txt", 9);

  const ag2 = await conduzir(c.banco, {}, {}, 10);

  assert.equal(hospedagem.prs().length, 2);
  assert.deepEqual([prDaDemanda(ag2)?.numero, prDaDemanda(ag2)?.estado], [2, "aberto"]);
  assert.equal(ag2.encerramentos_anteriores.length, 1);
  assert.deepEqual(
    [
      ag2.encerramentos_anteriores[0]?.pr.numero,
      ag2.encerramentos_anteriores[0]?.pr.estado,
      ag2.encerramentos_anteriores[0]?.integracao.sha,
    ],
    [1, "integrado", primeiroPr.mergeSha],
  );
  assert.equal(ag2.encerramento?.integracao, undefined);
});

test("CA-2: com o PR final no progresso nenhum PR novo é criado e o progresso mantém o mesmo PR", async () => {
  const c = await cenario({
    encerramento: {
      demanda_id: D,
      branch: BRANCH_DEMANDA,
      base: "develop",
      sha_verificado: "velho",
      limpeza_pendente: [],
    },
    pullRequests: [{ numero: 1, url: URL_PR, head: "velho", estado: "aberto", atualizado_em: em }],
  });
  hospedagem.abrirPr({ head: BRANCH_DEMANDA, base: "develop", titulo: "velho", corpo: "sem marca", estado: "aberto" });
  comDemanda(c.banco, D, (a) => ({
    ...a,
    evidencias: [
      { demanda_id: D, ticket_id: 8, tipo: "demonstracao_limpeza", autor: FABRIQUINHA, dados: { velha: true }, em },
      {
        demanda_id: D,
        ticket_id: 3,
        tipo: "arvore_prs_criterios_custos",
        autor: FABRIQUINHA,
        dados: { de: "outro ticket" },
        em,
      },
    ] as never,
  }));

  await conduzir(c.banco);
  const ag = await integrarComoHumano(c);

  assert.deepEqual(ag.evidencias.map((e) => [e.ticket_id, e.tipo]).toSorted(), [
    [3, "arvore_prs_criterios_custos"],
    [8, "arvore_prs_criterios_custos"],
    [8, "demonstracao_limpeza"],
  ]);

  assert.equal(hospedagem.prs().length, 1);
  assert.equal(prDaDemanda(ag)?.url, URL_PR);
  assert.equal(ag.demanda.estado, "concluida");
});

test("a base é varrida uma vez antes de publicar o PR final, e a falha da varredura só vai ao log", async () => {
  const varrida = await cenario();
  await conduzir(varrida.banco);
  assert.equal(cursorDaBase(varrida.banco, "loja"), rodarGit(varrida.repo, "rev-parse", "refs/remotes/origin/develop"));

  const sem = await cenario();
  sem.banco.exec("DROP TABLE varredura_base");
  await conduzir(sem.banco);
  assert.equal(sem.ag().encerramento?.aguardando_merge_humano, true);
  assert.match(
    readFileSync(join(sem.raiz, "execucoes", "encerramento-I-206.log"), "utf8"),
    /varrerCommitsHumanos falhou: .*varredura_base/,
  );
});

test("CA-3: PR aberto fora da Fabriquinha: nenhum push, o erro aponta o PR e o ticket falha sem laço", async () => {
  const c = await cenario();
  hospedagem.abrirPr({ head: BRANCH_DEMANDA, base: "develop", titulo: "meu", corpo: "de fora", estado: "aberto" });

  await assert.rejects(
    conduzir(c.banco),
    (e: Error) => e instanceof ErroDeRegra && e.message.includes(`PR criado fora da Fabriquinha: ${URL_PR}`),
  );

  assert.equal(c.noRemoto(BRANCH_DEMANDA), "");
  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /fora da Fabriquinha/);
  assert.equal(c.ag().encerramento, undefined);
  assert.equal(c.ag().demanda.estado, "encerrar_demanda");
});

test("commit de agente fora do desenvolvimento não sobe: o ticket falha antes da tentativa", async () => {
  const c = await cenario();
  c.commitar("intruso.txt");

  await assert.rejects(conduzir(c.banco), /nenhum ticket da I-206 registrou/);

  assert.equal(c.noRemoto(BRANCH_DEMANDA), "");
  assert.deepEqual(hospedagem.prs(), []);
  assert.equal(c.ticket()?.estado, "falhou");
});

const URL_DO_JOB_WINDOWS = "https://github.com/org/loja/actions/runs/49078478683/job/150967868900";
const URL_DO_CHECK_SEM_LOG = "https://ci.exemplo.com/ci/lint";
const doJob = (job: string, passo: string, ...linhas: string[]) =>
  linhas.map((linha) => `${job}\t${passo}\t2026-12-13T10:00:00.0000000Z ${linha}`).join("\n");
const abrirPRFinalComChecks = (
  checks: Parameters<typeof hospedagem.abrirPr>[0]["checks"],
  comentarios?: Parameters<typeof hospedagem.abrirPr>[0]["comentarios"],
) => {
  hospedagem.abrirPr({
    head: BRANCH_DEMANDA,
    base: "develop",
    titulo: "x",
    corpo: "<!-- fabriquinha I-206 -->",
    estado: "aberto",
    checks,
    comentarios,
  });
};
const problemaAutomatico = (numero: number) => ({
  demanda_id: D,
  numero,
  origem: "fabriquinha",
  passo: "check_final",
  descricao: "o check ci falhou",
  registrado_em: em,
  ticket_id: 3,
});

test("CA-1 e CA-2: check final falho devolve a demanda a revisar_demanda com o nome, o link e as linhas de falha de cada check", async () => {
  const c = await cenario();
  abrirPRFinalComChecks([
    { nome: "windows", estado: "falho", url: URL_DO_JOB_WINDOWS },
    { nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG },
    { nome: "sonar", estado: "falho" },
  ]);
  const logWindows = doJob("windows", "Types", "src/a.ts(1,1): error TS2322: tipo errado");
  hospedagem.responder("run view 150967868900", logWindows);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(c.ticket()?.estado, "cancelado");
  const revisao = ag.tickets.find((t) => t.etapa === "revisar_demanda");
  assert.equal(revisao?.estado, "aberto");
  assert.equal(
    revisao.descricao,
    [
      `Checks que falharam no PR ${URL_PR}:`,
      [
        `- windows (${URL_DO_JOB_WINDOWS})`,
        `- ci/lint (${URL_DO_CHECK_SEM_LOG})`,
        "- sonar (https://ci.exemplo.com/sonar)",
      ].join("\n"),
      "Os logs completos dos passos que falharam estão entre os logs da devolução, em ci-<nome do check>.log.",
      "Linhas das falhas de windows:",
      "```\nsrc/a.ts(1,1): error TS2322: tipo errado\n```",
    ].join("\n\n"),
  );
  assert.deepEqual(ag.problemas, [
    {
      demanda_id: D,
      numero: 1,
      origem: "fabriquinha",
      passo: "check_final",
      descricao: revisao.descricao,
      registrado_em: em,
      ticket_id: revisao.ticket_id,
    },
  ]);
  const pastaDosLogs = join(c.raiz, "devolucoes", D, `T${String(revisao.ticket_id)}`);
  assert.deepEqual(readdirSync(pastaDosLogs), ["ci-windows.log"]);
  assert.equal(readFileSync(join(pastaDosLogs, "ci-windows.log"), "utf8"), logWindows);
  assert.equal(ag.encerramento?.falha, undefined);
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(ag.encerramento?.integracao, undefined);
  assert.equal(prDaDemanda(ag)?.numero, 1);
  assert.deepEqual(merges(), []);
  assert.equal(existsSync(c.demanda), true);
  assert.equal(c.noRemoto(BRANCH_RODADA), BRANCH_RODADA);
  assert.deepEqual(ag.evidencias, []);
});

test("CA-2: check falho cujo log a plataforma não entrega leva só o nome e o link, sem logs da devolução", async () => {
  const c = await cenario();
  abrirPRFinalComChecks([{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Checks que falharam no PR ${URL_PR}:\n\n- ci/lint (${URL_DO_CHECK_SEM_LOG})`,
  );
  assert.equal(existsSync(join(c.raiz, "devolucoes")), false);
  assert.match(
    readFileSync(join(c.raiz, "execucoes", `encerramento-${D}.log`), "utf8"),
    /não baixou o log do check ci\/lint; o ticket corretivo vai só com o link: .*não é de um job do GitHub Actions/,
  );
});

const URL_PR_AZURE = "https://dev.azure.com/org/loja/_git/loja/pullrequest/1";
const URL_DO_BUILD_77 = "https://dev.azure.com/org/loja/_build/results?buildId=77";
const URL_DO_BUILD_78 = "https://dev.azure.com/org/loja/_build/results?buildId=78";
const checksDeBuildDoAzure = [
  { nome: "build-api", estado: "falho" as const, buildId: 77 },
  { nome: "build-web", estado: "falho" as const, buildId: 78 },
];

test("CA-1: no Azure DevOps, cada check falho leva o link do próprio build e as linhas de falha do log", async () => {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  abrirPRFinalComChecks(checksDeBuildDoAzure);
  hospedagem.responder(
    "devops invoke timeline",
    '{"records":[{"name":"Types","type":"Task","result":"failed","log":{"id":5}}]}',
  );
  hospedagem.responder("devops invoke logs", "src/a.ts(1,1): error TS2322: tipo errado\n");

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const descricao = String(ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao);
  assert.ok(descricao.startsWith(`Checks que falharam no PR ${URL_PR_AZURE}:`));
  assert.ok(descricao.includes(`- build-api (${URL_DO_BUILD_77})\n- build-web (${URL_DO_BUILD_78})`));
  assert.match(descricao, /Linhas das falhas de build-api:\n\n```\nsrc\/a.ts\(1,1\): error TS2322: tipo errado\n```/);
  assert.match(descricao, /Linhas das falhas de build-web:/);
});

test("CA-2: no Azure DevOps, o build cujo log não baixa leva só o nome e o link dele", async () => {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  abrirPRFinalComChecks(checksDeBuildDoAzure);
  hospedagem.falhar("devops invoke timeline", "TF401444: faça login");

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Checks que falharam no PR ${URL_PR_AZURE}:\n\n- build-api (${URL_DO_BUILD_77})\n- build-web (${URL_DO_BUILD_78})`,
  );
  assert.equal(existsSync(join(c.raiz, "devolucoes")), false);
});

test("CA-1: 24 checks de matriz com log abrem revisar_demanda com a descrição dentro de 1000 palavras, com cada nome e link", async () => {
  const c = await cenario();
  const checks = Array.from({ length: 24 }, (_, i) => ({
    nome: `matriz (ubuntu-latest, node-${String(i)})`,
    estado: "falho" as const,
    url: `https://github.com/org/loja/actions/runs/1/job/${String(1000 + i)}`,
  }));
  abrirPRFinalComChecks(checks);
  checks.forEach((check, i) => {
    const erros = Array.from(
      { length: 80 },
      (_, linha) => `src/m${String(linha)}.ts(1,1): error TS2322: erro ${String(i)}`,
    );
    hospedagem.responder(`run view ${String(1000 + i)}`, doJob(check.nome, "Types", ...erros));
  });

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const revisao = ag.tickets.find((t) => t.etapa === "revisar_demanda");
  assert.equal(revisao?.estado, "aberto");
  const descricao = String(revisao.descricao);
  assert.ok(palavras(descricao) <= 1000);
  for (const check of checks) assert.ok(descricao.includes(`- ${check.nome} (${check.url})`));
  assert.match(descricao, /Linhas das falhas de matriz \(ubuntu-latest, node-0\):/);
  assert.equal(ag.problemas.length, 1);
  assert.equal(readdirSync(join(c.raiz, "devolucoes", D, `T${String(revisao.ticket_id)}`)).length, 24);
});

test("CA-5: na 3ª falha seguida do check final o ticket falha com o limite, e a demanda continua em encerrar_demanda", async () => {
  const c = await cenario({ problemas: [problemaAutomatico(1), problemaAutomatico(2)] });
  abrirPRFinalComChecks([
    { nome: "ci", estado: "falho", url: URL_DO_CHECK_SEM_LOG },
    { nome: "sonar", estado: "falho" },
  ]);

  const ag = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.match(
    ag.encerramento.falha.motivo,
    new RegExp(
      `^limite de 2 reaberturas automáticas atingido: check final falho no PR ${URL_PR}: ci ${URL_DO_CHECK_SEM_LOG}, sonar https://ci.exemplo.com/sonar$`,
    ),
  );
  assert.equal(c.motivo(), ag.encerramento.falha.motivo);
  assert.equal(ag.problemas.length, 2);
  assert.equal(
    ag.tickets.some((t) => t.etapa === "revisar_demanda"),
    false,
  );
  assert.equal(ag.encerramento.integracao, undefined);
  assert.deepEqual(merges(), []);
});

test("CA-5: o problema do Auditor entre as reaberturas zera a conta, e o check final volta a devolver a demanda", async () => {
  const doAuditor = { ...problemaAutomatico(2), origem: "auditor", passo: "manual" };
  const c = await cenario({ problemas: [problemaAutomatico(1), doAuditor, problemaAutomatico(3)] });
  abrirPRFinalComChecks([{ nome: "ci", estado: "falho", url: URL_DO_CHECK_SEM_LOG }]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(ag.problemas.length, 4);
});

const COMENTARIO_ABERTO = { autor: "ana", texto: "troque isto", arquivo: "src/app.py", linha: 12 };

test("CA-1: no Azure DevOps, a thread ativa devolve a demanda a revisar_demanda com o autor, o texto, o local e o link", async () => {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  abrirPRFinalComChecks(undefined, [{ ...COMENTARIO_ABERTO, autor: "SonarCloud" }]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const revisao = ag.tickets.find((t) => t.etapa === "revisar_demanda");
  assert.equal(
    revisao?.descricao,
    `Comentários abertos no PR ${URL_PR_AZURE}:\n\n- SonarCloud em src/app.py:12 (${URL_PR_AZURE}?discussionId=1)\n  > troque isto`,
  );
  assert.deepEqual(
    ag.problemas.map((p) => [p.passo, p.descricao]),
    [["check_final", revisao.descricao]],
  );
  assert.equal(ag.encerramento?.falha, undefined);
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
  assert.deepEqual(merges(), []);
});

test("CA-2: no GitHub, a review thread não resolvida devolve a demanda a revisar_demanda com o autor, o texto, o local e o link", async () => {
  const c = await cenario();
  abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Comentários abertos no PR ${URL_PR}:\n\n- ana em src/app.py:12 (${URL_PR}#discussion_r1)\n  > troque isto`,
  );
  assert.equal(ag.problemas.length, 1);
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
});

test("github: thread aberta na segunda página devolve a demanda a revisar_demanda", async () => {
  const c = await cenario();
  abrirPRFinalComChecks(undefined, [
    ...Array.from({ length: 100 }, () => ({ ...COMENTARIO_ABERTO, autor: "bia", resolvido: true })),
    COMENTARIO_ABERTO,
  ]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Comentários abertos no PR ${URL_PR}:\n\n- ana em src/app.py:12 (${URL_PR}#discussion_r101)\n  > troque isto`,
  );
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
});

test("CA-5: check falho e comentário aberto juntos abrem um único problema com os dois, dentro de 1000 palavras", async () => {
  const c = await cenario();
  const textoLongo = Array.from({ length: 3000 }, (_, i) => `palavra${String(i)}`).join(" ");
  abrirPRFinalComChecks(
    [{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }],
    [COMENTARIO_ABERTO, { ...COMENTARIO_ABERTO, autor: "bia", texto: textoLongo }],
  );

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(ag.problemas.length, 1);
  const descricao = String(ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao);
  assert.ok(descricao.startsWith(`Checks que falharam no PR ${URL_PR}:`));
  assert.ok(descricao.includes(`- ci/lint (${URL_DO_CHECK_SEM_LOG})`));
  assert.ok(descricao.includes(`Comentários abertos no PR ${URL_PR}:`));
  assert.ok(descricao.includes("- ana em src/app.py:12"));
  assert.ok(descricao.includes("- bia em src/app.py:12"));
  assert.ok(palavras(descricao) <= 1000);
});

test("CA-6: na 3ª devolução seguida por comentário aberto o ticket falha com o limite e o comentário, sem voltar à revisão", async () => {
  const c = await cenario({ problemas: [problemaAutomatico(1), problemaAutomatico(2)] });
  abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.equal(
    ag.encerramento.falha.motivo,
    `limite de 2 reaberturas automáticas atingido: comentário aberto de ana em src/app.py:12: troque isto (${URL_PR}#discussion_r1)`,
  );
  assert.equal(ag.problemas.length, 2);
  assert.equal(
    ag.tickets.some((t) => t.etapa === "revisar_demanda"),
    false,
  );
});

test("CA-6: o limite com check falho e comentário aberto cita os dois no motivo", async () => {
  const c = await cenario({ problemas: [problemaAutomatico(1), problemaAutomatico(2)] });
  abrirPRFinalComChecks([{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }], [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(
    ag.encerramento?.falha?.motivo,
    `limite de 2 reaberturas automáticas atingido: check final falho no PR ${URL_PR}: ci/lint ${URL_DO_CHECK_SEM_LOG}; comentário aberto de ana em src/app.py:12: troque isto (${URL_PR}#discussion_r1)`,
  );
});

for (const [hospedagemDoProjeto, comando] of [
  ["github", "api graphql"],
  ["azure-devops", "devops invoke pullRequestThreads"],
] as const) {
  test(`CA-7: ${hospedagemDoProjeto} que recusa a leitura das threads falha o ticket com o erro dela, sem merge humano`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco);

    assert.equal(c.ticket()?.estado, "falhou");
    assert.equal(ag.demanda.estado, "encerrar_demanda");
    assert.equal(ag.encerramento?.falha?.etapa, "check_final");
    assert.match(ag.encerramento.falha.motivo, /Please run 'az login'/);
    assert.equal(ag.encerramento.aguardando_merge_humano, undefined);
    assert.equal(ag.problemas.length, 0);
  });

  test(`${hospedagemDoProjeto}: o PR final em conflito registra o conflito mesmo com a leitura das threads recusada`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    hospedagem.abrirPr({
      head: BRANCH_DEMANDA,
      base: "develop",
      titulo: "x",
      corpo: "<!-- fabriquinha I-206 -->",
      estado: "aberto",
      conflito: true,
    });
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco);

    assert.equal(ag.encerramento?.falha, undefined);
    assert.equal(
      ag.encerramento?.conflito_pendente?.ticket_id,
      ag.tickets.find((t) => t.etapa === "resolver_conflito")?.ticket_id,
    );
    assert.equal(c.ticket()?.estado, "aberto");
  });

  test(`${hospedagemDoProjeto}: o PR final com check em andamento continua esperando, sem ler as threads`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    abrirPRFinalComChecks([{ nome: "build", estado: "andamento" }]);
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco, { verificacao: { limiteMs: 0 } });

    assert.match(ag.encerramento?.falha?.motivo ?? "", /ainda espera os checks em andamento: build/);
    assert.equal(leiturasDasThreads().length, 0);
  });
}

test("CA-4: PR que a plataforma não decide no limite falha o ticket em check_final", async () => {
  const c = await cenario();
  hospedagem.abrirPr({
    head: BRANCH_DEMANDA,
    base: "develop",
    titulo: "x",
    corpo: "<!-- fabriquinha I-206 -->",
    estado: "aberto",
    conflito: "calculando",
  });

  const ag = await conduzir(c.banco, { verificacao: { limiteMs: 0 } });

  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.match(ag.encerramento.falha.motivo, /não ficou decidido/);
  assert.deepEqual(merges(), []);
});

test("PR final que o humano já integrou antes do check_final: sem esperar o conflito que a plataforma não decide mais, conclui", async () => {
  const c = await cenario();
  const aguardando = await conduzir(c.banco);
  assert.equal(aguardando.encerramento?.aguardando_merge_humano, true);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  hospedagem.mudar(1, { conflito: "calculando" });
  c.banco.prepare("UPDATE encerramento_demanda SET aguardando_merge_humano = 0 WHERE demanda_id = ?").run(D);

  const ag = await conduzir(c.banco, { verificacao: { limiteMs: 0 } });

  assert.equal(ag.encerramento?.falha, undefined);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(merges().length, 1, "só o merge do humano: a Fabriquinha não integra o PR final");
});

test("CA-5 e CA-6: conflito cria o resolver_conflito e devolve o ticket; resolvido, tenta de novo e reaproveita o PR", async () => {
  const c = await cenario();
  hospedagem.abrirPr({
    head: BRANCH_DEMANDA,
    base: "develop",
    titulo: "x",
    corpo: "<!-- fabriquinha I-206 -->",
    estado: "aberto",
    conflito: true,
  });

  const conflito = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "aberto");
  const resolver = conflito.tickets.find((t) => t.etapa === "resolver_conflito");
  assert.equal(resolver?.estado, "aberto");
  assert.equal(conflito.encerramento?.conflito_pendente?.ticket_id, resolver.ticket_id);
  assert.equal(conflito.encerramento.integracao, undefined);
  assert.deepEqual(merges(), []);
  assert.equal(podeTentarEncerramento(conflito), false);

  comDemanda(c.banco, D, (a) =>
    concluirResolucaoConflito(
      a,
      { demanda_id: D, testes: true, fitness: true, sonar: true, sha: "novo" },
      FABRIQUINHA,
      { agora: em },
    ),
  );
  assert.equal(podeTentarEncerramento(c.ag()), true);
  hospedagem.mudar(1, { conflito: false });
  await conduzir(c.banco);

  const ag = await integrarComoHumano(c);

  assert.equal(hospedagem.prs().length, 1);
  assert.equal(ag.encerramento?.conflito_pendente, undefined);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(
    ag.tickets.some((t) => t.etapa === "revisar_demanda" || t.etapa === "encerrar_rodada"),
    false,
  );
});

test("PR final fechado sem merge falha o ticket em integracao; reaberto e integrado pelo humano, conclui", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  hospedagem.mudar(1, { estado: "fechado" });

  const fechado = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(fechado.encerramento?.falha?.etapa, "integracao");
  assert.match(fechado.encerramento.falha.motivo, /fechado sem merge/);
  assert.equal(c.motivo(), fechado.encerramento.falha.motivo);
  assert.equal(fechado.encerramento.integracao, undefined);
  assert.equal(existsSync(c.demanda), true);

  hospedagem.mudar(1, { estado: "aberto" });
  c.reabrir();
  const reaberto = await conduzir(c.banco);
  assert.equal(reaberto.encerramento?.falha, undefined);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal((await integrarComoHumano(c)).demanda.estado, "concluida");
});

test("leitura do PR que falha na espera devolve o ticket a aberto e sobe o erro, sem integrar", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  hospedagem.falhar("pr view", "rede fora");

  await assert.rejects(conduzir(c.banco), /rede fora/);

  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(c.ag().encerramento?.aguardando_merge_humano, true);
  assert.equal(c.ag().encerramento?.integracao, undefined);
});

/** Outro PR foi integrado na base da plataforma: `arquivo` avança `develop` no remoto. */
function avancarABase(c: Awaited<ReturnType<typeof cenario>>, arquivo: string) {
  commitarArquivo(c.repo, arquivo, "da base\n");
  rodarGit(c.repo, "push", "-q", "origin", "develop");
}

async function conduzirContandoDevolucoesDoAmbiente(banco: DatabaseSync) {
  const modulos = modulosDoCicloDeTeste(banco);
  let devolucoes = 0;
  const repositorio = {
    ...modulos.repositorio,
    async devolverAmbiente(...argumentos: Parameters<typeof modulos.repositorio.devolverAmbiente>) {
      devolucoes += 1;
      return modulos.repositorio.devolverAmbiente(...argumentos);
    },
  };
  const conducao = new ConducaoDeEncerrarDemanda({
    ...modulos,
    repositorio,
    relogio: relogioFixo("2026-01-01T00:00:00.000Z"),
    registro: anotar,
  });
  const resultado = await conducao.conduzir(reservadoPeloDespacho(banco, Endereco.doTicket(D, 8))).then(
    () => undefined,
    (erro: unknown) => erro,
  );
  return { devolucoes, erro: resultado };
}

test("PR final aguardando com a branch já em dia com a base: nada muda, o ticket volta a aberto e o Ambiente é devolvido", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const antes = c.ag().encerramento;
  const noRemoto = rodarGit(c.bare, "rev-parse", BRANCH_DEMANDA);

  const { devolucoes, erro } = await conduzirContandoDevolucoesDoAmbiente(c.banco);

  assert.equal(erro, undefined);
  assert.equal(devolucoes, 1);
  assert.deepEqual(c.ag().encerramento, antes);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(rodarGit(c.bare, "rev-parse", BRANCH_DEMANDA), noRemoto);
});

test("base avançada sem conflito: a branch da demanda recebe o merge, o check_final volta e o PR segue o mesmo", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const shaAnterior = c.ag().encerramento?.sha_verificado;
  avancarABase(c, "b.txt");

  const atualizada = await conduzir(c.banco);

  const noRemoto = rodarGit(c.bare, "rev-parse", BRANCH_DEMANDA);
  assert.notEqual(noRemoto, shaAnterior);
  assert.equal(atualizada.encerramento?.sha_verificado, noRemoto);
  assert.equal(atualizada.encerramento.aguardando_merge_humano, undefined);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(rodarGit(c.bare, "rev-list", "--count", `${BRANCH_DEMANDA}..develop`), "0");
  assert.equal(rodarGit(c.demanda, "status", "--porcelain"), "");

  const aguardando = await conduzir(c.banco);

  assert.equal(aguardando.encerramento?.aguardando_merge_humano, true);
  assert.equal(prDaDemanda(aguardando)?.url, URL_PR);
  assert.equal(hospedagem.prs().length, 1);
  assert.equal((await integrarComoHumano(c)).demanda.estado, "concluida");
});

test("base avançada com conflito: cria o resolver_conflito, deixa a branch intacta e, resolvido, volta a aguardar o merge", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const noRemoto = rodarGit(c.bare, "rev-parse", BRANCH_DEMANDA);
  commitarArquivo(c.repo, "a.txt", "conflito da base\n");
  rodarGit(c.repo, "push", "-q", "origin", "develop");

  const conflito = await conduzir(c.banco);

  const resolver = conflito.tickets.find((t) => t.etapa === "resolver_conflito");
  assert.equal(resolver?.estado, "aberto");
  assert.equal(conflito.encerramento?.conflito_pendente?.ticket_id, resolver.ticket_id);
  assert.equal(conflito.encerramento.aguardando_merge_humano, undefined);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(rodarGit(c.bare, "rev-parse", BRANCH_DEMANDA), noRemoto);
  assert.equal(rodarGit(c.demanda, "status", "--porcelain"), "");

  rodarGit(c.demanda, "merge", "-q", "-X", "ours", "develop");
  rodarGit(c.demanda, "push", "-q", "origin", BRANCH_DEMANDA);
  comDemanda(c.banco, D, (a) =>
    concluirResolucaoConflito(
      a,
      { demanda_id: D, testes: true, fitness: true, sonar: true, sha: rodarGit(c.demanda, "rev-parse", "HEAD") },
      FABRIQUINHA,
      { agora: em },
    ),
  );
  const aguardando = await conduzir(c.banco);

  assert.equal(aguardando.encerramento?.aguardando_merge_humano, true);
  assert.equal(prDaDemanda(aguardando)?.url, URL_PR);
});

test("PR final já mergeado com a base avançada: segue para a limpeza sem trazer a base para a branch", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const shaVerificado = c.ag().encerramento?.sha_verificado;
  avancarABase(c, "b.txt");

  const ag = await integrarComoHumano(c);

  assert.equal(ag.encerramento?.sha_verificado, shaVerificado);
  assert.equal(ag.demanda.estado, "concluida");
});

test("falha do git ao trazer a base devolve o ticket à espera, devolve o Ambiente e sobe o erro", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  rodarGit(c.repo, "remote", "set-url", "origin", join(temporario, "nao-existe.git"));

  const { devolucoes, erro } = await conduzirContandoDevolucoesDoAmbiente(c.banco);

  assert.ok(erro instanceof ErroDeRegra);
  assert.equal(devolucoes, 1);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(c.ag().encerramento?.aguardando_merge_humano, true);
  assert.equal(
    c.ag().tickets.some((t) => t.etapa === "resolver_conflito"),
    false,
  );
});

test("CA-10, CA-12 e CA-13: a limpeza que falha mantém a integração; reaberto, só a limpeza pendente roda", async () => {
  const c = await cenario();
  rodarGit(c.repo, "worktree", "lock", c.rodada);
  await conduzir(c.banco);

  const parcial = await integrarComoHumano(c);

  const sha = parcial.encerramento?.integracao?.sha;
  assert.ok(sha);
  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(parcial.encerramento?.falha?.etapa, "limpeza");
  assert.deepEqual(parcial.encerramento.limpeza_pendente.toSorted(), [
    `branch_local:${BRANCH_RODADA}`,
    `worktree:${c.rodada}`,
  ]);
  assert.equal(parcial.demanda.estado, "encerrar_demanda");
  assert.equal(existsSync(c.demanda), false);
  assert.equal(merges().length, 1);
  assert.deepEqual(parcial.evidencias, []);
  assert.match(c.motivo() ?? "", /não atende a regra nada_sobrou.*: a limpeza deixou/);

  rodarGit(c.repo, "worktree", "unlock", c.rodada);
  c.reabrir();
  const chamadas = hospedagem.chamadas().length;

  const ag = await conduzir(c.banco);

  assert.equal(hospedagem.chamadas().length, chamadas);
  assert.equal(ag.encerramento?.integracao?.sha, sha);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(c.ticket()?.estado, "concluido");
  assert.equal(existsSync(c.rodada), false);
  assert.deepEqual(await pendenciasDeLimpeza(c.raiz, c.projeto, ag), []);
  assert.equal(c.noRemoto("develop"), "develop");
  const limpeza = ag.evidencias.findLast((e) => e.tipo === "demonstracao_limpeza")?.dados as {
    removidas: unknown[];
    sobras: unknown[];
  };
  assert.equal(limpeza.removidas.length, 2);
  assert.deepEqual(limpeza.sobras, []);
});

test("CA-2: a limpeza que falha por arquivo travado leva o caminho e a orientação à falha registrada", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  const caminhoTravado = join(c.rodada, "preso.txt");
  const erroDeArquivoTravado = new ErroDeRegra(
    `não foi possível apagar ${caminhoTravado}: EBUSY`,
    "feche o programa que usa esse caminho e tente de novo",
  );
  const modulos = modulosDoCicloDeTeste(c.banco);
  const repositorio = {
    ...modulos.repositorio,
    limparEspaco: () =>
      Promise.resolve({
        removidos: [],
        pendentes: [`worktree:${c.rodada}`],
        motivos: [erroDeArquivoTravado.message],
        sobras: [],
      }),
  };

  await new ConducaoDeEncerrarDemanda(
    { ...modulos, repositorio, relogio: relogioFixo("2026-01-01T00:00:00.000Z"), registro: anotar },
    {},
  ).conduzir(reservadoPeloDespacho(c.banco, Endereco.doTicket(D, 8)));

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(c.ag().encerramento?.falha?.etapa, "limpeza");
  assert.ok(c.motivo()?.includes(caminhoTravado));
  assert.match(c.motivo() ?? "", /feche o programa que usa esse caminho e tente de novo/);
});

test("árvore de PRs inválida falha a Tentativa, sem gravar evidência nem concluir", async () => {
  const c = await cenario();
  c.banco
    .prepare("INSERT INTO uso_declarado (ferramenta, sessao, demanda_id, linhas) VALUES ('', 's1', ?, '[]')")
    .run(D);
  await conduzir(c.banco);

  const ag = await integrarComoHumano(c);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /ferramenta/);
  assert.deepEqual(ag.evidencias, []);
  assert.equal(ag.demanda.estado, "encerrar_demanda");
});

test("CA-16: fora de encerramento, com o encerrar_demanda já reservado ou ausente, recusa sem efeito externo", async () => {
  const reservarDeNovo = (banco: DatabaseSync) =>
    Promise.resolve().then(() =>
      reservarTicketParaAFabriquinha(
        banco,
        { demanda_id: D, ticket_id: 8 },
        relogioFixo("2026-01-01T00:00:00.000Z"),
        true,
      ),
    );
  const casos: [Opcoes, RegExp, (banco: DatabaseSync) => Promise<unknown>][] = [
    [{ estado: "em_execucao" }, /não pode ser reservado: a etapa encerrar_demanda não é a do trabalho/, conduzir],
    [{ estadoDoTicket: "em_execucao" }, /o estado atual é em_execucao \(só no estado aberto\)/, reservarDeNovo],
    [{ semTicket: true }, /o ticket I-206.T8 não existe/, conduzir],
  ];
  for (const [opcoes, mensagem, tentar] of casos) {
    const c = await cenario(opcoes);
    await assert.rejects(tentar(c.banco), mensagem);
    assert.deepEqual(hospedagem.chamadas(), []);
    assert.equal(c.noRemoto(BRANCH_DEMANDA), "");
    assert.equal(existsSync(c.demanda), true);
  }
});

const DESENVOLVIMENTO = 1;
const REVISAO = 2;

function personasAtuaramNaDemanda(banco: DatabaseSync, personas: number[]) {
  for (const persona_id of personas) {
    comSessoesDoContexto(banco, { demanda_id: D, ticket_id: 3 }, (estado) => {
      const id = `s-atuou-${String(persona_id)}`;
      const sessao = { demanda_id: D, ticket_id: 3, id, modo: "autonomo" as const, conversa_referencia: id };
      const sessoes = criarSessao(estado.sessoes, sessao);
      const execucao = {
        id: `e-atuou-${String(persona_id)}`,
        trabalho_id: id,
        inicio: em,
        fim: em,
        falha: false,
        persona_id,
      };
      return { ...estado, sessoes, execucoes: iniciarExecucao(sessoes, estado.execucoes, execucao) };
    });
  }
}

function entradasPendentesDaPersona(banco: DatabaseSync, persona_id: number, textos: string[]) {
  for (const texto of textos) {
    registrarEntradaDaMemoria(banco, { persona_id, fonte: "reprovacao_gate", texto, demanda_id: "I-100", em });
  }
}

const execucoesDaPersona = (banco: DatabaseSync, persona_id: number) =>
  modulosDoCicloDeTeste(banco)
    .sessoes.listar({ demandas: [D] })
    .flatMap((sessao) => sessao.execucoes)
    .filter((execucao) => execucao.persona_id === persona_id && !execucao.id.startsWith("e-atuou"));

test("CA-9, CA-10 e CA-11: depois da integração, toda persona que atuou reprocessa a memória, com o modelo dela, e a demanda conclui", async () => {
  const c = await cenario();
  personasAtuaramNaDemanda(c.banco, [DESENVOLVIMENTO, REVISAO]);
  entradasPendentesDaPersona(c.banco, DESENVOLVIMENTO, ["a", "b", "c"]);
  const piFalso = instalarPiFalso(temporario).roteirizar([
    { escreve: { "memoria/memoria.md": "# Memória\n- [E1] rode a fitness" } },
  ]);

  await conduzir(c.banco);
  assert.deepEqual(execucoesDaPersona(c.banco, DESENVOLVIMENTO), []);
  const ag = await integrarComoHumano(c);

  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(c.ticket()?.estado, "concluido");
  const [reprocessamento, ...outras] = execucoesDaPersona(c.banco, DESENVOLVIMENTO);
  const persona = buscarPersona(c.banco, DESENVOLVIMENTO);
  assert.deepEqual(outras, []);
  assert.deepEqual(reprocessamento?.configuracao_agente, { modelo: persona?.modelo, effort: persona?.effort });
  assert.equal(reprocessamento.falha, false);
  assert.notEqual(reprocessamento.fim, null);
  assert.equal(execucoesDaPersona(c.banco, REVISAO).length, 1);
  assert.equal(listarReprocessamentosDaPersona(c.banco, REVISAO).length, 1);
  const [prompt, ...outrosPrompts] = piFalso.prompts();
  assert.equal(outrosPrompts.length, 1);
  assert.equal(prompt?.cwd, pastasDoProcesso(c.raiz, reprocessamento.id).dir);
  assert.match(prompt.prompt, new RegExp(`${persona?.prompt_base.slice(0, 20) ?? ""}[\\s\\S]*pendentes\\.md`));
  assert.match(prompt.prompt, /pendentes\.md/);
  assert.match(prompt.prompt, /demanda\.md/);
  assert.match(prompt.prompt, /memoria\.md. atual, inteiro:\n\n# Memória/);
  assert.match(prompt.prompt, /`lembrar --situacao[\s\S]*`refletir --fato[\s\S]*`aprender --aprendizado/);
  assert.match(prompt.prompt, /deu certo e o que deu errado[\s\S]*feedback do usuário[\s\S]*consumo de tokens/);
  assert.match(prompt.prompt, /Ignore as chamadas de ferramenta bem-sucedidas/);
  assert.match(prompt.prompt, /\[E\|S\|A n\] Regra\. Porquê: … Origem: I-x`, sem contadores/);
  assert.match(prompt.prompt, /Antes de remover um item[\s\S]*`refletir`[\s\S]*`aprender`/);
  assert.doesNotMatch(prompt.prompt, /Ajudou|Atrapalhou/);
  const demandaMd = readFileSync(join(pastasDoProcesso(c.raiz, reprocessamento.id).dir, "demanda.md"), "utf8");
  assert.match(demandaMd, /^# Demanda I-206/);
  assert.match(demandaMd, /### I-206\.T3[\s\S]*- e-atuou-1: 0 s/);
  assert.deepEqual(
    listarEntradasDaPersona(c.banco, DESENVOLVIMENTO).map((entrada) => entrada.reprocessamento_id),
    [1, 1, 1],
  );
  assert.equal(listarReprocessamentosDaPersona(c.banco, DESENVOLVIMENTO)[0]?.execucao_id, reprocessamento.id);
  assert.equal(carregarSessoesDoContexto(c.banco, { demanda_id: D, ticket_id: 8 }).sessoes.length, 2);
});

test("CA-2: a persona que atuou e não tem entrada pendente reprocessa a memória no encerramento", async () => {
  const c = await cenario();
  personasAtuaramNaDemanda(c.banco, [DESENVOLVIMENTO]);
  instalarPiFalso(temporario).roteirizar([{ escreve: { "memoria/memoria.md": "# Memória\n- [S1] confira antes" } }]);

  await conduzir(c.banco);
  const ag = await integrarComoHumano(c);

  assert.equal(ag.demanda.estado, "concluida");
  const [reprocessamento] = listarReprocessamentosDaPersona(c.banco, DESENVOLVIMENTO);
  assert.deepEqual([reprocessamento?.resultado, reprocessamento?.demanda_id], ["sucesso", D]);
});

test("CA-11: o feedback pendente da persona que atuou vira regra, porquê e como aplicar, e fica incorporado no reprocessamento da demanda", async () => {
  const c = await cenario();
  personasAtuaramNaDemanda(c.banco, [DESENVOLVIMENTO]);
  registrarFeedbackDaPersona(c.banco, {
    persona_id: DESENVOLVIMENTO,
    artefato_tipo: "commit",
    artefato_id: "abc123",
    texto: "mensagens de commit no imperativo",
    demanda_id: D,
    em,
  });
  const piFalso = instalarPiFalso(temporario).roteirizar([
    { escreve: { "memoria/memoria.md": "# Memória\n- [E1] mensagens no imperativo" } },
  ]);

  await conduzir(c.banco);
  await integrarComoHumano(c);

  assert.match(piFalso.prompts()[0]?.prompt ?? "", /`feedback`[^\n]*regra, porquê e como aplicar/);
  assert.deepEqual(
    listarEntradasDaPersona(c.banco, DESENVOLVIMENTO).map(({ fonte, reprocessamento_id }) => [
      fonte,
      reprocessamento_id,
    ]),
    [["feedback", 1]],
  );
});

test("CA-12: a execução do reprocessamento que falha não impede a conclusão e as entradas seguem pendentes", async () => {
  const c = await cenario();
  personasAtuaramNaDemanda(c.banco, [DESENVOLVIMENTO]);
  entradasPendentesDaPersona(c.banco, DESENVOLVIMENTO, ["a"]);
  instalarPiFalso(temporario).roteirizar([{ parada: "error", erro: "modelo fora do ar" }]);

  await conduzir(c.banco, {}, { limiteMin: 5 });
  const ag = await integrarComoHumano(c);

  assert.equal(ag.demanda.estado, "concluida");
  const [falha] = listarReprocessamentosDaPersona(c.banco, DESENVOLVIMENTO);
  assert.deepEqual(
    [falha?.resultado, falha?.demanda_id, falha?.execucao_id],
    ["falha", D, execucoesDaPersona(c.banco, DESENVOLVIMENTO)[0]?.id],
  );
  assert.match(falha?.motivo ?? "", /modelo fora do ar/);
  assert.equal(listarEntradasDaPersona(c.banco, DESENVOLVIMENTO)[0]?.reprocessamento_id, undefined);
  assert.deepEqual(listarMemoriaDaPersona(c.banco, DESENVOLVIMENTO), []);
});

test("o erro que escapa do reprocessamento vai ao log do encerramento e a demanda conclui", async () => {
  const c = await cenario();
  const modulos = modulosDoCicloDeTeste(c.banco);
  const sessoes = {
    ...modulos.sessoes,
    listar: (filtro?: Parameters<typeof modulos.sessoes.listar>[0]) => {
      if (filtro?.demandas !== undefined) throw new Error("leitura das sessões caiu");
      return modulos.sessoes.listar(filtro);
    },
  };

  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  const ag = await conduzir(c.banco, {}, { sessoes });

  assert.equal(ag.demanda.estado, "concluida");
  assert.match(
    readFileSync(join(c.raiz, "execucoes", "encerramento-I-206.log"), "utf8"),
    /reprocessamento da memória falhou: leitura das sessões caiu/,
  );
});

const registrarComoAuditor = (c: Awaited<ReturnType<typeof cenario>>) =>
  registrarProblemaManualDoEncerramento(
    modulosDoCicloDeTeste(c.banco),
    D,
    "o login quebrou",
    AUDITOR,
    relogioFixo("2026-01-01T00:00:00.000Z"),
  );

test("CA-1 e CA-3: o problema manual da demanda concluída a reabre e devolve o pedido a enviado; o inválido nada muda", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  await conduzir(c.banco);
  const concluida = c.ag();
  assert.equal(concluida.demanda.estado, "concluida");
  const registrar = (descricao: string) =>
    registrarProblemaManualDoEncerramento(
      modulosDoCicloDeTeste(c.banco),
      D,
      descricao,
      AUDITOR,
      relogioFixo("2026-01-01T00:00:00.000Z"),
    );

  await assert.rejects(registrar(" "), /descricao/);
  assert.deepEqual(c.ag(), concluida);
  assert.equal(montarDemandasDoBanco(c.banco).pedido(D).situacao, "concluido");

  const problema = await registrar("o login quebrou depois do merge");

  assert.equal(problema.descricao, "o login quebrou depois do merge");
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
  assert.equal(montarDemandasDoBanco(c.banco).pedido(D).situacao, "enviado");
});

test("CA-10: o problema manual com o PR final mergeado na plataforma, antes da integração gravada, é recusado e nada muda", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  const antes = c.ag();

  await assert.rejects(registrarComoAuditor(c), /o PR final já foi integrado/);

  assert.deepEqual(c.ag(), antes);
});

test("CA-6: o problema manual com o PR final aberto na plataforma é registrado e devolve a demanda à revisão", async () => {
  const c = await cenario();
  await conduzir(c.banco);

  const problema = await registrarComoAuditor(c);

  assert.deepEqual([problema.origem, problema.passo, problema.descricao], ["auditor", "manual", "o login quebrou"]);
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
});

test("CA-6: o problema manual de projeto sem configuração do SDLC, com o PR final aberto, é registrado", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  c.banco.exec("DELETE FROM linguagem_projeto");

  const problema = await registrarComoAuditor(c);

  assert.equal(problema.descricao, "o login quebrou");
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
});

test("CA-6: o problema manual de projeto sem configuração do SDLC, com o PR final mergeado, é recusado", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  c.banco.exec("DELETE FROM linguagem_projeto");

  await assert.rejects(registrarComoAuditor(c), /o PR final já foi integrado/);
});

test("CA-6: o problema manual antes de existir o PR final não consulta a plataforma", async () => {
  const c = await cenario();
  const chamadas = hospedagem.chamadas().length;

  const problema = await registrarComoAuditor(c);

  assert.equal(problema.passo, "manual");
  assert.equal(hospedagem.chamadas().length, chamadas);
});

test("CA-10: o merge da plataforma sem a ponta da branch da demanda falha a integração, sem integrar nem limpar", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  const correcao = c.commitar("correcao.txt");

  const ag = await integrarComoHumano(c);

  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.integracao, undefined);
  assert.equal(ag.encerramento?.falha?.etapa, "integracao");
  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /sem os commits mais recentes da branch fabriquinha\/I-206/);
  assert.equal(rodarGit(c.repo, "rev-parse", BRANCH_DEMANDA), correcao);
  assert.equal(c.noRemoto(BRANCH_DEMANDA), BRANCH_DEMANDA);
  assert.equal(existsSync(c.demanda), true);
});

/** Threads já levadas ao problema 1, com um commit posterior em `app.py`, e o modelo falso que conta as consultas. */
async function cenarioComThreadsTratadas(
  comentarios: { arquivo: string }[],
  hospedagemDoProjeto: "github" | "azure-devops" = "github",
) {
  const c = await cenario({ hospedagemDoProjeto, problemas: [problemaAutomatico(1)] });
  abrirPRFinalComChecks(
    undefined,
    comentarios.map((comentario) => ({ ...COMENTARIO_ABERTO, ...comentario })),
  );
  comentarios.forEach(({ arquivo }, i) => {
    gravarComentarioDoPR(c.banco, {
      demanda_id: D,
      pr: 1,
      thread: hospedagemDoProjeto === "github" ? `T${String(i + 1)}` : String(i + 1),
      autor: "ana",
      texto: "troque isto",
      arquivo,
      linha: 12,
      url: URL_PR,
      problema: 1,
      estado: "aberto",
    });
  });
  const sha = c.commitar("app.py", 8);
  const prompts: string[] = [];
  let shaCitadoPeloModelo = sha;
  const sessoes = {
    ...modulosDoCicloDeTeste(c.banco).sessoes,
    consultar: ({ prompt }: { prompt: string }) => {
      prompts.push(prompt);
      const decisao = prompt.includes("em app.py") ? `CORRIGIDO ${shaCitadoPeloModelo.slice(0, 7)}` : "NAO_CORRIGIDO";
      return Promise.resolve(`${decisao}\nexplicação`);
    },
  };
  const gravados = () => lerComentariosDoPR(c.banco, D, 1);
  return {
    ...c,
    sha,
    prompts,
    gravados,
    conduzirComModelo: (ticketId?: number) => conduzir(c.banco, {}, { sessoes }, ticketId),
    citarNoModelo: (outroSha: string) => {
      shaCitadoPeloModelo = outroSha;
    },
    aceitarTodas: () => {
      for (const g of gravados()) concordarComAResposta(c.banco, D, g.thread, String(g.resposta));
    },
    naPlataforma: () => hospedagem.prs()[0]?.comentarios?.map(({ resposta, status }) => ({ resposta, status })),
  };
}

test("CA-1 e CA-3: a thread tratada ganha a proposta e espera o Auditor, sem postar, sem problema novo e sem merge humano", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);

  await c.conduzirComModelo();
  const ag = await c.conduzirComModelo();

  assert.equal(c.gravados()[0]?.resposta, `Corrigido no commit ${c.sha.slice(0, 7)}. explicação`);
  assert.equal(c.gravados()[0]?.estado, "proposta");
  assert.equal(c.prompts.length, 1);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(ag.problemas.length, 1);
  assert.deepEqual(c.naPlataforma(), [{ resposta: undefined, status: undefined }]);
});

test("CA-4: aceitas no Azure DevOps, a corrigida fica fixed, a outra wontFix e a demanda espera o merge humano", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }], "azure-devops");
  await c.conduzirComModelo();
  const [corrigida, justificada] = c.gravados();
  concordarComAResposta(c.banco, D, "1", String(corrigida?.resposta));
  await c.conduzirComModelo();
  assert.deepEqual(
    c.naPlataforma()?.map((t) => t.resposta),
    [undefined, undefined],
  );

  concordarComAResposta(c.banco, D, "2", String(justificada?.resposta));
  const ag = await c.conduzirComModelo();

  assert.deepEqual(c.naPlataforma(), [
    { resposta: corrigida?.resposta, status: "fixed" },
    { resposta: "explicação", status: "wontFix" },
  ]);
  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["postada", "postada"],
  );
  assert.equal(ag.problemas.length, 1);
});

test("CA-9: a plataforma recusa a postagem, o ticket falha com o erro dela e a resposta aceita continua gravada", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }], "azure-devops");
  await c.conduzirComModelo();
  c.aceitarTodas();
  hospedagem.falhar("devops invoke pullRequestThreadComments", "TF401444: faça login");

  const ag = await c.conduzirComModelo();

  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /TF401444/);
  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.equal(ag.encerramento.aguardando_merge_humano, undefined);
  assert.equal(c.gravados()[0]?.estado, "aceita");
});

test("CA-10: com uma thread tratada e uma nova, só a nova vira problema e a tratada segue com a proposta", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  hospedagem.mudar(1, {
    comentarios: [COMENTARIO_ABERTO, { autor: "bia", texto: "falta o teste" }],
  });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const descricao = String(ag.problemas.at(-1)?.descricao);
  assert.match(descricao, /falta o teste/);
  assert.doesNotMatch(descricao, /troque isto/);
  assert.deepEqual(
    c.gravados().map((g) => [g.thread, g.estado, g.problema, g.autor]),
    [
      ["T1", "proposta", 1, "ana"],
      ["T2", "aberto", 2, "bia"],
    ],
  );
});

async function reprovarEAprovarARevisao(c: Awaited<ReturnType<typeof cenarioComThreadsTratadas>>) {
  await c.conduzirComModelo();
  const reprovado = comentarioEsperandoOAuditor(c.banco, D, "T1");
  reabrirAprovadaNaRevisao(c.banco);
  descartarRespostaReprovada(c.banco, reprovado);
}

test("D-1: reprovada a resposta e aprovada a revisão sem código novo, o commit da correção continua valendo", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  await reprovarEAprovarARevisao(c);

  await c.conduzirComModelo(10);

  assert.ok(c.prompts[1]?.includes(`commit ${c.sha.slice(0, 7)}`));
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.desfecho, g.resposta]),
    [["proposta", "corrigido", `Corrigido no commit ${c.sha.slice(0, 7)}. explicação`]],
  );
});

test("D-1: com correção nova depois da reprovação, o commit antigo e o novo são aceitos", async () => {
  for (const citado of ["antigo", "novo"]) {
    const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
    await reprovarEAprovarARevisao(c);
    const novo = c.commitar("b.py", 9);
    const sha = citado === "antigo" ? c.sha : novo;
    c.citarNoModelo(sha);

    await c.conduzirComModelo(10);

    assert.ok(c.prompts[1]?.includes(`commit ${c.sha.slice(0, 7)}`));
    assert.ok(c.prompts[1]?.includes(`commit ${novo.slice(0, 7)}`));
    assert.equal(c.gravados()[0]?.resposta, `Corrigido no commit ${sha.slice(0, 7)}. explicação`);
  }
});

test("D-1: o commit anterior ao primeiro registro da thread continua recusado", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const anterior = rodarGit(c.demanda, "log", "--format=%H", "--", "a.txt");
  await reprovarEAprovarARevisao(c);
  c.citarNoModelo(anterior);

  const ag = await c.conduzirComModelo(10);

  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.ok(!c.prompts[1]?.includes(`commit ${anterior.slice(0, 7)}`));
  assert.equal(c.gravados()[0]?.estado, "aberto");
});

const threadNaPlataforma = (arquivo: string, status?: string) => ({
  ...COMENTARIO_ABERTO,
  arquivo,
  ...(status !== undefined && { status }),
});

function pendenciasParaVoce(banco: DatabaseSync, agendadorAtivo: boolean) {
  salvarConfiguracao(banco, Configuracao.parse({ agendadorAtivo, intervaloMin: 1 }));
  const leituras = leiturasDoCicloDeVida(banco);
  return leituras
    .pendencias(leituras.andamentos({ demandas: [D] }), {
      vivos: [],
      agora: em,
      predecessorasSatisfeitas: () => true,
      porIntegrar: () => [],
    })
    .map((p) => [p.tipo, p.acao_esperada]);
}

test("D-4: as duas threads resolvidas à mão deixam de esperar o Auditor, nada é postado e só resta integrar o PR", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }]);
  await c.conduzirComModelo();
  hospedagem.mudar(1, {
    comentarios: [threadNaPlataforma("app.py", "resolvida"), threadNaPlataforma("a.txt", "resolvida")],
  });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.resposta, g.desfecho]),
    [
      ["aberto", undefined, undefined],
      ["aberto", undefined, undefined],
    ],
  );
  assert.deepEqual(c.naPlataforma(), [
    { resposta: undefined, status: "resolvida" },
    { resposta: undefined, status: "resolvida" },
  ]);
  for (const agendadorAtivo of [true, false]) {
    assert.deepEqual(pendenciasParaVoce(c.banco, agendadorAtivo), [["acao_externa", "integrar_na_plataforma"]]);
  }
});

test("D-4: a thread resolvida à mão e reaberta na plataforma ganha proposta nova", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }]);
  await c.conduzirComModelo();
  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py", "resolvida"), threadNaPlataforma("a.txt")] });
  await c.conduzirComModelo();
  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["aberto", "proposta"],
  );

  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py"), threadNaPlataforma("a.txt")] });
  const ag = await c.conduzirComModelo();

  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["proposta", "proposta"],
  );
  assert.equal(c.prompts.length, 3);
  assert.equal(ag.problemas.length, 1);
});

test("D-4: a thread já respondida e resolvida à mão fica postada", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const [gravado] = c.gravados();
  assert.ok(gravado);
  gravarComentarioDoPR(c.banco, { ...gravado, resposta: "r", desfecho: "corrigido", estado: "respondida" });
  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py", "resolvida")] });

  await c.conduzirComModelo();

  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.resposta]),
    [["postada", "r"]],
  );
});

test("a thread postada que volta a aparecer aberta é um comentário novo", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const [gravado] = c.gravados();
  assert.ok(gravado);
  gravarComentarioDoPR(c.banco, { ...gravado, resposta: "r", desfecho: "corrigido", estado: "postada" });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.problema, g.resposta]),
    [["aberto", 2, undefined]],
  );
});
