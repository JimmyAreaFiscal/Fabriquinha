import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { github } from "./github.ts";

const repositorio = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-github-")));
const hospedagem = hospedagemFalsa(repositorio);
const branch = "fabriquinha/I-1";
const url = "https://github.com/org/loja/pull/1";
const urlDoJob = "https://github.com/org/loja/actions/runs/49078478683/job/150967868900";
process.env.GH_TOKEN = "token-do-servico";
after(() => {
  rmSync(repositorio, { recursive: true, force: true });
});
beforeEach(() => {
  hospedagem.zerar();
});

function existe<T>(valor: T | undefined): T {
  assert(valor !== undefined);
  return valor;
}

function abrirPr(estado: "aberto" | "fechado" | "mergeado" = "aberto", fork = false) {
  hospedagem.abrirPr({ head: branch, base: "main", titulo: "título", corpo: "corpo", estado, fork });
}

async function recusar(promessa: Promise<unknown>, mensagem: string) {
  await assert.rejects(promessa, (erro) => erro instanceof ErroExterno && erro.message === mensagem);
}

test("listar: argumentos exatos, ambiente e estados, inclusive fork", async () => {
  abrirPr();
  abrirPr("fechado", true);
  abrirPr("mergeado");
  assert.deepEqual(await github.listar(repositorio, branch), [
    { id: "1", url, estado: "aberto", corpo: "corpo", base: "main", deFork: false },
    { id: "2", url: url.replace("/1", "/2"), estado: "fechado", corpo: "corpo", base: "main", deFork: true },
    { id: "3", url: url.replace("/1", "/3"), estado: "mergeado", corpo: "corpo", base: "main", deFork: false },
  ]);
  assert.deepEqual(hospedagem.chamadas(), [
    {
      cli: "gh",
      cwd: repositorio,
      token: "token-do-servico",
      args: [
        "pr",
        "list",
        "--head",
        branch,
        "--state",
        "all",
        "--json",
        "number,url,state,body,baseRefName,isCrossRepository",
      ],
    },
  ]);
});

test("criar e atualizar: corpo inteiro por arquivo, PATCH e limpeza", async () => {
  const corpo = "## Por quê\n\n`$(rm -rf /)`";
  assert.deepEqual(await github.criar(repositorio, "main", branch, "título", corpo), { id: "1", url });
  const criacao = existe(hospedagem.chamadas()[0]).args;
  assert.deepEqual(criacao.slice(0, -1), [
    "pr",
    "create",
    "--base",
    "main",
    "--head",
    branch,
    "--title",
    "título",
    "--body-file",
  ]);
  assert.equal(existsSync(existe(criacao[9])), false);
  assert.equal(existe(hospedagem.prs()[0]).corpo, corpo);
  const pr = existe((await github.listar(repositorio, branch))[0]);
  assert.deepEqual(await github.atualizar(repositorio, pr, "novo título", "novo\ncorpo"), { id: "1", url });
  const chamadas = hospedagem.chamadas();
  const atualizacao = existe(chamadas.at(-1)).args;
  const arquivo = existe(atualizacao[7]).slice("body=@".length);
  assert.deepEqual(atualizacao, [
    "api",
    "repos/{owner}/{repo}/pulls/1",
    "--method",
    "PATCH",
    "-f",
    "title=novo título",
    "-F",
    `body=@${arquivo}`,
    "--silent",
  ]);
  assert.equal(existsSync(arquivo), false);
  assert.equal(existe(hospedagem.prs()[0]).corpo, "novo\ncorpo");
  assert.equal(existe(hospedagem.prs()[0]).titulo, "novo título");
});

test("criar: falha da limpeza não substitui o PR criado", async (contexto) => {
  const remover = fsPromises.rm;
  const remocao = contexto.mock.method(fsPromises, "rm", async (...argumentos: Parameters<typeof fsPromises.rm>) => {
    await remover(...argumentos);
    throw new Error("EBUSY");
  });
  syncBuiltinESMExports();
  try {
    assert.deepEqual(await github.criar(repositorio, "main", branch, "título", "corpo"), { id: "1", url });
    assert.equal(remocao.mock.callCount(), 1);
  } finally {
    remocao.mock.restore();
    syncBuiltinESMExports();
  }
});

test("criar: última linha da saída é a URL; saída inválida e falha do CLI são erros", async () => {
  hospedagem.responder("pr create", `Warning: 1 uncommitted change\n${url}\n`);
  assert.deepEqual(await github.criar(repositorio, "main", branch, "t", "c"), { id: "1", url });
  hospedagem.responder("pr create", "aviso\nhttps://github.com/org/loja/discussions/9\n");
  await recusar(
    github.criar(repositorio, "main", branch, "t", "c"),
    "saída inesperada de gh pr create: https://github.com/org/loja/discussions/9 (confira a versão do gh)",
  );
  hospedagem.falhar("pr create", "HTTP 401: Bad credentials");
  await recusar(
    github.criar(repositorio, "main", branch, "t", "c"),
    "gh pr create saiu com código 1: HTTP 401: Bad credentials (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
});

test("listar: JSON inválido, schema inválido e estado desconhecido não viram lista vazia", async () => {
  for (const saida of ["não é JSON", "{}"]) {
    hospedagem.responder("pr list", saida);
    await recusar(
      github.listar(repositorio, branch),
      `saída inesperada de gh pr list: ${saida} (confira a versão do CLI e execute o ticket de novo)`,
    );
  }
  hospedagem.responder(
    "pr list",
    JSON.stringify([{ number: 1, url, state: "DRAFT", body: "", baseRefName: "main", isCrossRepository: false }]),
  );
  await recusar(
    github.listar(repositorio, branch),
    "o gh devolveu um estado de PR que a Fabriquinha não conhece: DRAFT (confira a versão do gh; os estados conhecidos são OPEN, CLOSED, MERGED)",
  );
});

test("reabrir e integrar: comandos diretos da plataforma", async () => {
  abrirPr("fechado");
  await github.reabrir(repositorio, "1");
  assert.equal(existe(hospedagem.prs()[0]).estado, "aberto");
  hospedagem.responder("pr merge", "");
  await github.integrar(repositorio, "1");
  assert.deepEqual(
    hospedagem.chamadas().map(({ args }) => args),
    [
      ["pr", "reopen", "1"],
      ["pr", "merge", "1", "--merge"],
    ],
  );
  hospedagem.falhar("pr merge", "not mergeable");
  await recusar(
    github.integrar(repositorio, "1"),
    "gh pr merge saiu com código 1: not mergeable (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
});

test("ler: estados, data normalizada e SHA apenas quando mergeado", async () => {
  abrirPr();
  for (const estado of ["aberto", "fechado", "mergeado"] as const) {
    hospedagem.mudar(1, { estado });
    const esperado = estado === "mergeado" ? { mergeadoEm: "2026-10-11T13:00:00.000Z", mergeSha: "abc" } : {};
    assert.deepEqual(await github.ler(repositorio, "1"), { estado, url, ...esperado });
  }
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, [
    "pr",
    "view",
    "1",
    "--json",
    "state,url,mergedAt,mergeCommit",
  ]);
  for (const mergeCommit of [undefined, null, { oid: "" }]) {
    hospedagem.responder("pr view", JSON.stringify({ state: "MERGED", url, mergedAt: null, mergeCommit }));
    assert.deepEqual(await github.ler(repositorio, "1"), { estado: "mergeado", url });
  }
  hospedagem.responder(
    "pr view",
    JSON.stringify({ state: "OPEN", url, mergedAt: "2026-01-01T00:00:00Z", mergeCommit: { oid: "abc" } }),
  );
  assert.deepEqual(await github.ler(repositorio, "1"), { estado: "aberto", url });
});

test("ler: erros preservam a orientação de releitura", async () => {
  hospedagem.responder("pr view", JSON.stringify({ state: "DRAFT", url, mergedAt: null }));
  await recusar(
    github.ler(repositorio, "1"),
    "o gh devolveu um estado de PR que a Fabriquinha não conhece: DRAFT (confira a versão do gh; os estados conhecidos são OPEN, CLOSED, MERGED)",
  );
  const saida = JSON.stringify({ state: "MERGED", url, mergedAt: "ontem" });
  hospedagem.responder("pr view", saida);
  await recusar(
    github.ler(repositorio, "1"),
    `saída inesperada de gh pr view: ${saida} (confira a versão do CLI e leia o estado do PR de novo)`,
  );
  hospedagem.falhar("pr view", "HTTP 401");
  await recusar(
    github.ler(repositorio, "1"),
    "gh pr view saiu com código 1: HTTP 401 (confira o acesso do gh à hospedagem e leia o estado do PR de novo)",
  );
});

test("situacao: CheckRun, StatusContext, URLs e todos os estados de conflito", async () => {
  const conclusoes = ["SUCCESS", "NEUTRAL", "SKIPPED", "CANCELLED", "TIMED_OUT", "FAILURE"];
  const estados = ["PENDING", "EXPECTED", "SUCCESS", "ERROR", "FAILURE"];
  const checks = [
    ...conclusoes.map((conclusion) => ({
      __typename: "CheckRun",
      name: conclusion,
      status: "COMPLETED",
      conclusion,
      detailsUrl: "https://ci/run",
    })),
    { __typename: "CheckRun", name: "fila", status: "QUEUED", conclusion: "", detailsUrl: "" },
    { __typename: "CheckRun", name: "executando", status: "IN_PROGRESS", conclusion: "" },
    ...estados.map((state) => ({ __typename: "StatusContext", context: state, state })),
    { __typename: "StatusContext", context: "com link", state: "SUCCESS", targetUrl: "https://ci/status" },
    { __typename: "StatusContext", context: "link vazio", state: "FAILURE", targetUrl: "" },
  ];
  for (const [mergeable, conflito] of [
    ["CONFLICTING", "sim"],
    ["MERGEABLE", "nao"],
    ["UNKNOWN", "calculando"],
  ]) {
    hospedagem.responder("pr view", JSON.stringify({ mergeable, statusCheckRollup: checks }));
    assert.deepEqual(await github.situacao(repositorio, "1"), {
      conflito,
      checks: [
        ...conclusoes.map((nome, indice) => ({
          nome,
          estado: indice < 3 ? "aprovado" : "falho",
          url: "https://ci/run",
        })),
        { nome: "fila", estado: "andamento" },
        { nome: "executando", estado: "andamento" },
        ...estados.map((nome, indice) => ({
          nome,
          estado: indice < 2 ? "andamento" : indice === 2 ? "aprovado" : "falho",
        })),
        { nome: "com link", estado: "aprovado", url: "https://ci/status" },
        { nome: "link vazio", estado: "falho" },
      ],
    });
  }
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, ["pr", "view", "1", "--json", "mergeable,statusCheckRollup"]);
  hospedagem.responder("pr view", JSON.stringify({ mergeable: "TALVEZ", statusCheckRollup: [] }));
  await recusar(
    github.situacao(repositorio, "1"),
    "o gh devolveu um estado de conflito que a Fabriquinha não conhece: TALVEZ (confira a versão do gh; os estados conhecidos são CONFLICTING, MERGEABLE, UNKNOWN)",
  );
  hospedagem.responder("pr view", "não é json");
  await recusar(
    github.situacao(repositorio, "1"),
    "saída inesperada de gh pr view: não é json (confira a versão do CLI e execute o ticket de novo)",
  );
});

function threadDoGithub(alteracoes: object = {}, comentario: object = {}) {
  return {
    id: "T1",
    isResolved: false,
    path: "src/app.py",
    line: 12,
    comments: {
      nodes: [
        { author: { login: "ana" }, body: "troque isto", url: "https://github.com/org/loja/pull/1#r1", ...comentario },
      ],
    },
    ...alteracoes,
  };
}

function respostaDasThreads(...nodes: object[]) {
  const pageInfo = { hasNextPage: false, endCursor: null };
  return JSON.stringify({ data: { repository: { pullRequest: { reviewThreads: { pageInfo, nodes } } } } });
}

function abrirPrComThreadAbertaNaSegundaPagina() {
  const resolvido = { autor: "bia", texto: "feito", arquivo: "src/a.ts", linha: 1, resolvido: true };
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [
      ...Array.from({ length: 100 }, () => resolvido),
      { autor: "ana", texto: "revise", arquivo: "src/a.ts", linha: 4 },
    ],
  });
}

test("comentariosAbertos: percorre todas as páginas de review threads", async () => {
  abrirPrComThreadAbertaNaSegundaPagina();
  assert.deepEqual(await github.comentariosAbertos(repositorio, "1"), [
    {
      id: "T101",
      autor: "ana",
      texto: "revise",
      arquivo: "src/a.ts",
      linha: 4,
      url: "https://github.com/org/loja/pull/1#discussion_r101",
    },
  ]);
  assert.deepEqual(
    hospedagem.chamadas().map(({ args }) => args.filter((arg) => arg.startsWith("cursor="))),
    [[], ["cursor=100"]],
  );
});

test("comentariosAbertos: uma página recusada falha a leitura inteira", async () => {
  abrirPrComThreadAbertaNaSegundaPagina();
  hospedagem.falhar("api graphql 100", "HTTP 502");
  await recusar(
    github.comentariosAbertos(repositorio, "1"),
    "gh api graphql saiu com código 1: HTTP 502 (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
});

test("comentariosAbertos: são as review threads não resolvidas", async () => {
  hospedagem.responder(
    "api graphql",
    respostaDasThreads(
      threadDoGithub(),
      threadDoGithub({ id: "T2", isResolved: true }),
      threadDoGithub({ id: "T3", line: null }, { author: null, url: "https://github.com/org/loja/pull/1#r3" }),
    ),
  );
  assert.deepEqual(await github.comentariosAbertos(repositorio, "1"), [
    {
      id: "T1",
      autor: "ana",
      texto: "troque isto",
      arquivo: "src/app.py",
      linha: 12,
      url: "https://github.com/org/loja/pull/1#r1",
    },
    {
      id: "T3",
      autor: "ghost",
      texto: "troque isto",
      arquivo: "src/app.py",
      url: "https://github.com/org/loja/pull/1#r3",
    },
  ]);
  const consulta = existe(hospedagem.chamadas()[0]).args;
  assert.deepEqual(consulta.slice(0, 8), [
    "api",
    "graphql",
    "-F",
    "owner={owner}",
    "-F",
    "name={repo}",
    "-F",
    "numero=1",
  ]);
  assert.match(consulta.join(" "), /reviewThreads/);
});

test("comentariosAbertos: da hospedagem falsa, e erros da leitura das threads", async () => {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [{ autor: "ana", texto: "revise", arquivo: "src/a.ts", linha: 4 }],
  });
  assert.deepEqual(await github.comentariosAbertos(repositorio, "1"), [
    {
      id: "T1",
      autor: "ana",
      texto: "revise",
      arquivo: "src/a.ts",
      linha: 4,
      url: "https://github.com/org/loja/pull/1#discussion_r1",
    },
  ]);
  hospedagem.falhar("api graphql", "HTTP 401");
  await recusar(
    github.comentariosAbertos(repositorio, "1"),
    "gh api graphql saiu com código 1: HTTP 401 (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
  hospedagem.zerar();
  abrirPr();
  hospedagem.responder("api graphql", "não é json");
  await recusar(
    github.comentariosAbertos(repositorio, "1"),
    "saída inesperada de gh api graphql: não é json (confira a versão do CLI e execute o ticket de novo)",
  );
});

test("logDoCheckFalho: job do Actions, saída literal e erros externos", async () => {
  hospedagem.responder("run view 150967868900", "windows\tRun tests\t✖ falhou\n");
  assert.equal(
    await github.logDoCheckFalho(repositorio, "1", { nome: "windows", url: urlDoJob }),
    "windows\tRun tests\t✖ falhou\n",
  );
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, ["run", "view", "--job", "150967868900", "--log-failed"]);
  for (const link of [undefined, "https://ci.exemplo.com/lint"]) {
    await recusar(
      github.logDoCheckFalho(repositorio, "1", { nome: "lint", url: link }),
      `o check lint não é de um job do GitHub Actions: ${link ?? "sem link"} (baixe o log do check pela plataforma)`,
    );
  }
  hospedagem.responder("run view 150967868900", " \n");
  assert.equal(await github.logDoCheckFalho(repositorio, "1", { nome: "windows", url: urlDoJob }), " \n");
  hospedagem.falhar("run view 150967868900", "HTTP 404: logs expired");
  await recusar(
    github.logDoCheckFalho(repositorio, "1", { nome: "windows", url: urlDoJob }),
    "gh run view saiu com código 1: HTTP 404: logs expired (confira o acesso do gh à hospedagem e baixe o log do check pela plataforma)",
  );
});

const jobDaRun = (run: number, job: number) =>
  `https://github.com/org/loja/actions/runs/${String(run)}/job/${String(job)}`;

function abrirPrComChecksFalhos(...jobs: { nome: string; run: number; job: number; cancelado?: boolean }[]) {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "título",
    corpo: "corpo",
    estado: "aberto",
    checks: jobs.map(({ nome, run, job, cancelado }) => ({
      nome,
      estado: "falho",
      url: jobDaRun(run, job),
      cancelado,
      aoRepetir: { estado: "andamento" },
    })),
  });
}

const checksDoPr = async () => (await github.situacao(repositorio, "1")).checks;
const reexecucoes = () =>
  hospedagem
    .chamadas()
    .map(({ args }) => args)
    .filter((args) => args[1] === "rerun");

test("causaDoCheckFalho: CANCELLED é cancelado; FAILURE, StatusContext e leitura recusada são defeito", async () => {
  abrirPrComChecksFalhos({ nome: "windows", run: 1, job: 10, cancelado: true }, { nome: "linux", run: 1, job: 11 });
  const causas = [];
  for (const check of await checksDoPr()) causas.push(await github.causaDoCheckFalho(repositorio, "1", check));
  assert.deepEqual(causas, [{ tipo: "cancelado" }, { tipo: "defeito" }]);
  const externo = { nome: "ci/externo", url: "https://ci.exemplo.com/ci/externo" };
  hospedagem.mudar(1, { checks: [{ ...externo, estado: "falho", cancelado: true }] });
  assert.deepEqual(await github.causaDoCheckFalho(repositorio, "1", externo), { tipo: "defeito" });
  hospedagem.falhar("pr view", "HTTP 502");
  assert.deepEqual(await github.causaDoCheckFalho(repositorio, "1", externo), { tipo: "defeito" });
});

test("repetirChecks: um job na run repete o job", async () => {
  abrirPrComChecksFalhos({ nome: "windows", run: 1, job: 10, cancelado: true });
  const checks = await checksDoPr();
  assert.deepEqual(await github.repetirChecks(repositorio, "1", checks), checks);
  assert.deepEqual(reexecucoes(), [["run", "rerun", "--job", "10"]]);
  assert.equal(existe((await checksDoPr())[0]).estado, "andamento");
});

test("repetirChecks: dois jobs da mesma run repetem os falhos dela; link fora do Actions não é repetido", async () => {
  abrirPrComChecksFalhos(
    { nome: "windows", run: 1, job: 10, cancelado: true },
    { nome: "linux", run: 1, job: 11, cancelado: true },
    { nome: "mac", run: 2, job: 20, cancelado: true },
  );
  const checks = await checksDoPr();
  const externos = [{ nome: "ci/externo", url: "https://ci.exemplo.com/ci/externo" }, { nome: "sem link" }];
  assert.deepEqual(await github.repetirChecks(repositorio, "1", [...externos, ...checks]), checks);
  assert.deepEqual(reexecucoes(), [
    ["run", "rerun", "1", "--failed"],
    ["run", "rerun", "--job", "20"],
  ]);
  assert.deepEqual(
    (await checksDoPr()).map((check) => check.estado),
    ["andamento", "andamento", "andamento"],
  );
});

test("repetirChecks: recusa do gh é erro externo", async () => {
  hospedagem.falhar("run rerun 10", "run 1 cannot be rerun");
  await recusar(
    github.repetirChecks(repositorio, "1", [{ nome: "windows", url: jobDaRun(1, 10) }]),
    "gh run rerun saiu com código 1: run 1 cannot be rerun (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
});

function abrirPrComUmaThread() {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [{ autor: "ana", texto: "revise", arquivo: "src/a.ts", linha: 4 }],
  });
}

test("responderThread e resolverThread: responde a review thread e a resolve", async () => {
  abrirPrComUmaThread();
  await github.responderThread(repositorio, "1", "T1", "Corrigido no commit abc1234\nlinha 2");
  await github.resolverThread(repositorio, "1", "T1", "corrigido");
  const comentario = existe(existe(hospedagem.prs()[0]).comentarios?.[0]);
  assert.deepEqual([comentario.resposta, comentario.status], ["Corrigido no commit abc1234\nlinha 2", "resolvida"]);
  assert.deepEqual(await github.comentariosAbertos(repositorio, "1"), []);
  const [resposta, resolucao] = hospedagem.chamadas().map(({ args }) => args);
  assert.deepEqual(existe(resposta).slice(0, 2), ["api", "graphql"]);
  assert.match(existe(resposta)[3] ?? "", /addPullRequestReviewThreadReply/);
  assert.deepEqual(existe(resposta).slice(4, 6), ["-f", "thread=T1"]);
  assert.match(existe(existe(resposta)[7]), /^texto=@.*corpo\.md$/);
  assert.equal(existsSync(existe(existe(resposta)[7]).slice("texto=@".length)), false);
  assert.match(existe(resolucao)[3] ?? "", /resolveReviewThread/);
  assert.deepEqual(existe(resolucao).slice(4), ["-f", "thread=T1"]);
});

test("responderThread: recusa do CLI chega como erro e não resolve a thread", async () => {
  abrirPrComUmaThread();
  hospedagem.falhar("api graphql", "HTTP 401");
  await recusar(
    github.responderThread(repositorio, "1", "T1", "texto"),
    "gh api graphql saiu com código 1: HTTP 401 (confira o acesso do gh à hospedagem e execute o ticket de novo)",
  );
  assert.equal(existe(hospedagem.prs()[0]).comentarios?.[0]?.status, undefined);
});
