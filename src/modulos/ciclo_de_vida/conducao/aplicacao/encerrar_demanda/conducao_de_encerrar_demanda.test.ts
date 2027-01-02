import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { prDaDemanda, podeTentarEncerramento, listarSessoesDosTickets } from "../../../processo/publico.ts";
import { FABRIQUINHA, Endereco } from "../../../etapas/publico.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { concluirResolucaoConflito } from "../../../processo/nucleo/transicoes/transicoes_encerramento.ts";
import {
  cursorDaBase,
  pendenciasDeLimpeza,
  garantirWorktreeDemanda,
  commitarArquivo,
  rodarGit,
} from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { leiturasDoCicloDeVida } from "../../../coordenacao/aplicacao/leituras_do_ciclo_de_vida.ts";
import {
  abrirPRFinalComChecks,
  ambiente,
  BRANCH_DEMANDA,
  BRANCH_RODADA,
  cenario,
  conduzir,
  D,
  em,
  hospedagem,
  merges,
  type OpcoesDoCenario,
  problemaAutomatico,
  reabrirAprovadaNaRevisao,
  temporario,
  URL_DO_CHECK_SEM_LOG,
  URL_PR,
  URL_PR_AZURE,
} from "../../../../../../apoio-testes/cenarios/cenario_de_encerramento_demanda.ts";
import { instalarPiFalso } from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import {
  carregarSessoesDoTicket,
  comSessoesDoTicket,
  criarSessao,
  iniciarExecucao,
  pastasDoProcesso,
  donoDoTicket,
} from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import {
  buscarPersona,
  listarEntradasDaPersona,
  listarMemoriaDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
  registrarFeedbackDaPersona,
} from "../../../../sessoes/publico.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { ConducaoDeEncerrarDemanda } from "./conducao_de_encerrar_demanda.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { reservarTicketParaAFabriquinha } from "../../../despacho/publico.ts";
import { montarDemandasDoBanco } from "../../../../../server/system/banco_da_fabriquinha.ts";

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

async function cenarioComDoisItensDoBoards() {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  const itens = [
    { numero: 512, tipo: "Bug", titulo: "Total errado no carrinho" },
    { numero: 513, tipo: "User Story", titulo: "Cupom no carrinho" },
  ];
  for (const { numero, tipo, titulo } of itens) hospedagem.semearItem(numero, { tipo, titulo, estado: "New" });
  const comLink = itens.map((item) => ({
    ...item,
    link: `https://dev.azure.com/org/loja/_workitems/edit/${String(item.numero)}`,
  }));
  c.banco.prepare("UPDATE demanda SET itens_do_boards = ? WHERE id = ?").run(JSON.stringify(comLink), D);
  return c;
}

test("CA-1: o PR final no Azure DevOps sai vinculado aos dois itens do Boards e os cita no corpo", async () => {
  const c = await cenarioComDoisItensDoBoards();

  await conduzir(c.banco);

  const [pr] = hospedagem.prs();
  assert.deepEqual(pr?.itens, [512, 513]);
  assert.ok(
    pr.corpo.endsWith(
      "## Itens do Azure Boards\n\n- #512 Bug: Total errado no carrinho\n- #513 User Story: Cupom no carrinho\n",
    ),
  );
});

test("CA-4 e CA-5: o vínculo recusado falha o ticket com o erro do Azure, e a nova execução vincula no mesmo PR", async () => {
  const c = await cenarioComDoisItensDoBoards();
  hospedagem.falhar("repos pr work-item add", "TF401232: sem permissão no item");

  await assert.rejects(conduzir(c.banco), /TF401232: sem permissão no item/);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /TF401232: sem permissão no item/);
  assert.equal(hospedagem.prs().length, 1);
  assert.equal(hospedagem.prs()[0]?.itens, undefined);

  hospedagem.voltarAAceitarTudo();
  c.reabrir();
  const retomada = await conduzir(c.banco);

  assert.equal(retomada.encerramento?.aguardando_merge_humano, true);
  assert.equal(hospedagem.prs().length, 1);
  assert.deepEqual(hospedagem.prs()[0]?.itens, [512, 513]);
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
const doJob = (job: string, passo: string, ...linhas: string[]) =>
  linhas.map((linha) => `${job}\t${passo}\t2026-12-13T10:00:00.0000000Z ${linha}`).join("\n");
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
      checks_falhos: [URL_DO_JOB_WINDOWS, URL_DO_CHECK_SEM_LOG, "https://ci.exemplo.com/sonar"],
      comentarios_abertos: 0,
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
  const casos: [OpcoesDoCenario, RegExp, (banco: DatabaseSync) => Promise<unknown>][] = [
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
    comSessoesDoTicket(banco, { demanda_id: D, ticket_id: 3 }, (estado) => {
      const id = `s-atuou-${String(persona_id)}`;
      const sessao = {
        dono: donoDoTicket({ demanda_id: D, ticket_id: 3 }),
        id,
        modo: "autonomo" as const,
        conversa_referencia: id,
      };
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
  listarSessoesDosTickets(modulosDoCicloDeTeste(banco).sessoes, { demandas: [D] })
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
  assert.match(prompt.prompt, /no máximo 2\.000 caracteres, do título até a próxima seção[^\n]*100 linhas/);
  assert.match(prompt.prompt, /só as três seções `## Erros a evitar`[^\n]*sem repetir/);
  assert.match(prompt.prompt, /compile os itens parecidos/);
  assert.match(prompt.prompt, /`--substitui <ids>`[^\n]*`--distinto-de <ids>`[^\n]*`--justificativa`/);
  assert.match(
    prompt.prompt,
    /Não registre como fato o que já está no `memoria\.md`, nem que uma regra continua valendo/,
  );
  assert.match(
    prompt.prompt,
    /primeiro `aprender`[^\n]*três seções[^\n]*depois de gravar como fatos os itens removidos/,
  );
  assert.doesNotMatch(prompt.prompt, /Ajudou|Atrapalhou/);
  const demandaMd = readFileSync(join(pastasDoProcesso(c.raiz, reprocessamento.id).dir, "demanda.md"), "utf8");
  assert.match(demandaMd, /^# Demanda I-206/);
  assert.match(demandaMd, /### I-206\.T3[\s\S]*- e-atuou-1: 0 s/);
  assert.deepEqual(
    listarEntradasDaPersona(c.banco, DESENVOLVIMENTO).map((entrada) => entrada.reprocessamento_id),
    [1, 1, 1],
  );
  assert.equal(listarReprocessamentosDaPersona(c.banco, DESENVOLVIMENTO)[0]?.execucao_id, reprocessamento.id);
  assert.equal(carregarSessoesDoTicket(c.banco, { demanda_id: D, ticket_id: 8 }).sessoes.length, 2);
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
      if (filtro?.donos?.grupos !== undefined) throw new Error("leitura das sessões caiu");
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

const urlDaBuild = (numero: number) => `https://dev.azure.com/org/loja/_build/results?buildId=${String(numero)}`;
const PASSA_NA_BUILD_NOVA = { buildId: 589, estado: "aprovado" as const, cancelado: false };
const PR_NAO_ENCONTRADO = "##[error]Could not find the pullrequest with key '1'";
const buildFalha = { nome: "build", estado: "falho" as const, buildId: 588 };
const buildCancelada = { ...buildFalha, cancelado: true };

const conduzirRepetindo = (banco: DatabaseSync) => conduzir(banco, { verificacao: { intervaloMs: 0 } });

const buildsRepetidas = () =>
  hospedagem.chamadas().filter(({ args }) => args.slice(0, 4).join(" ") === "repos pr policy queue").length;

function falharNasTarefas(log: string, ...nomes: string[]) {
  const records = nomes.map((name) => ({ name, type: "Task", result: "failed", log: { id: 5 } }));
  hospedagem.responder("devops invoke timeline", JSON.stringify({ records }));
  hospedagem.responder("devops invoke logs", `${log}\n`);
}

async function cenarioNoAzure(check: Parameters<typeof abrirPRFinalComChecks>[0], opcoes: OpcoesDoCenario = {}) {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops", ...opcoes });
  abrirPRFinalComChecks(check);
  return c;
}

function motivosDasPendencias(banco: DatabaseSync) {
  const leituras = leiturasDoCicloDeVida(banco);
  return leituras
    .pendencias(leituras.andamentos({ demandas: [D] }), {
      vivos: [],
      agora: em,
      predecessorasSatisfeitas: () => true,
      porIntegrar: () => [],
    })
    .map((p) => p.motivo);
}

const abriuRevisao = (ag: Awaited<ReturnType<typeof conduzir>>) =>
  ag.tickets.some((t) => t.etapa === "revisar_demanda");

test("CA-1 e CA-2: a build cancelada é repetida sem problema novo, e a que passa deixa só integrar o PR final", async () => {
  const c = await cenarioNoAzure([{ ...buildCancelada, aoRepetir: PASSA_NA_BUILD_NOVA }]);

  const ag = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 1);
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.deepEqual(ag.problemas, []);
  assert.deepEqual(motivosDasPendencias(c.banco), ["Integrar o PR final #1 na plataforma"]);
});

test("CA-3: a build nova também cancelada falha o ticket com o motivo e o link dela", async () => {
  const c = await cenarioNoAzure([{ ...buildCancelada, aoRepetir: { buildId: 589 } }]);

  const ag = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 1);
  assert.equal(c.ticket()?.estado, "falhou");
  assert.ok(c.motivo()?.includes(`a build do check build foi cancelada duas vezes: ${urlDaBuild(589)}`));
  assert.deepEqual(ag.problemas, []);
});

test("CA-4: a falha conhecida do SonarCloud repete a build uma vez, sem abrir a revisão", async () => {
  const c = await cenarioNoAzure([{ ...buildFalha, aoRepetir: PASSA_NA_BUILD_NOVA }]);
  falharNasTarefas(PR_NAO_ENCONTRADO, "SonarCloudAnalyze");

  const ag = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 1);
  assert.equal(abriuRevisao(ag), false);
  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
});

test("CA-5, CA-6 e CA-7: o SonarCloud que falha duas vezes para o ticket sem problema, e reaberto repete a build", async () => {
  const c = await cenarioNoAzure([{ ...buildFalha, aoRepetir: { buildId: 589 } }]);
  falharNasTarefas(PR_NAO_ENCONTRADO, "SonarCloudAnalyze");

  const parado = await conduzirRepetindo(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.ok(
    c.motivo()?.includes(`SonarCloud falhou duas vezes no check build: ${PR_NAO_ENCONTRADO} (${urlDaBuild(589)})`),
  );
  assert.equal(abriuRevisao(parado), false);
  assert.deepEqual(parado.problemas, []);

  hospedagem.mudar(1, {
    checks: [{ ...buildFalha, buildId: 589, aoRepetir: { buildId: 590, estado: "aprovado" } }],
  });
  c.reabrir();
  const reaberto = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 2);
  assert.equal(reaberto.encerramento?.aguardando_merge_humano, true);
});

for (const [caso, log, tarefas] of [
  ["CA-8: o quality gate reprovado", "##[error]The SonarQube Quality Gate has failed", ["SonarCloudPublish"]],
  ["CA-9: o SonarCloud fora junto de outra etapa falha", PR_NAO_ENCONTRADO, ["SonarCloudAnalyze", "Types"]],
] as const) {
  test(`${caso} volta a demanda à revisão com o log`, async () => {
    const c = await cenarioNoAzure([buildFalha]);
    falharNasTarefas(log, ...tarefas);

    const ag = await conduzirRepetindo(c.banco);

    assert.equal(buildsRepetidas(), 0);
    assert.equal(ag.demanda.estado, "revisar_demanda");
    assert.ok(ag.problemas[0]?.descricao.includes(log.replace("##[error]", "")));
  });
}

test("CA-10: a build cujo log não baixa volta à revisão só com o nome e o link", async () => {
  const c = await cenarioNoAzure([buildFalha]);
  falharNasTarefas(PR_NAO_ENCONTRADO, "SonarCloudAnalyze");
  hospedagem.falhar("devops invoke logs", "TF401444: faça login");

  const ag = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 0);
  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.problemas[0]?.descricao,
    `Checks que falharam no PR ${URL_PR_AZURE}:\n\n- build (${urlDaBuild(588)})`,
  );
});

test("CA-11: a build já registrada num problema é repetida em vez de gerar outro", async () => {
  const registrado = { ...problemaAutomatico(1), checks_falhos: [urlDaBuild(588)], comentarios_abertos: 0 };
  const c = await cenarioNoAzure([{ ...buildFalha, aoRepetir: PASSA_NA_BUILD_NOVA }], { problemas: [registrado] });

  const ag = await conduzirRepetindo(c.banco);

  assert.equal(buildsRepetidas(), 1);
  assert.equal(ag.problemas.length, 1);
  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
});

test("CA-14: a repetição recusada falha o ticket como infraestrutura, e a retomada repete a build", async () => {
  const c = await cenarioNoAzure([{ ...buildCancelada, aoRepetir: PASSA_NA_BUILD_NOVA }]);
  hospedagem.falhar("repos pr policy queue", "TF400813: pedido recusado");

  const recusado = await conduzirRepetindo(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /TF400813: pedido recusado/);
  assert.equal(recusado.tentativas.at(-1)?.resultado?.tipo, "falha_infraestrutura");

  hospedagem.voltarAAceitarTudo();
  c.reabrir();
  const retomado = await conduzirRepetindo(c.banco);

  assert.equal(retomado.encerramento?.aguardando_merge_humano, true);
});

test("CA-16: no GitHub, o job cancelado do Actions é repetido sem registrar problema", async () => {
  const c = await cenario();
  const url = "https://github.com/org/loja/actions/runs/1/job/10";
  abrirPRFinalComChecks([{ nome: "ci", estado: "falho", url, cancelado: true, aoRepetir: { estado: "aprovado" } }]);

  const ag = await conduzirRepetindo(c.banco);

  assert.ok(hospedagem.chamadas().some(({ args }) => args.join(" ") === "run rerun --job 10"));
  assert.deepEqual(ag.problemas, []);
  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
});
