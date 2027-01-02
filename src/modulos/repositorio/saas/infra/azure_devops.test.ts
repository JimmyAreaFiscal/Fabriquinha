import assert from "node:assert/strict";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { azureDevops } from "./azure_devops.ts";

const repositorio = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-azure-")));
const hospedagem = hospedagemFalsa(repositorio);
const branch = "fabriquinha/I-1";
const url = "https://dev.azure.com/org/loja/_git/loja/pullrequest/1";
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

function abrirPr(estado: "aberto" | "fechado" | "mergeado" = "aberto", corpo = "corpo", fork = false) {
  hospedagem.abrirPr({ head: branch, base: "main", titulo: "título", corpo, estado, fork });
}

function prDoAzure(alteracoes: object = {}) {
  return {
    pullRequestId: 1,
    status: "active",
    description: "corpo",
    targetRefName: "refs/heads/main",
    repository: { url: "https://dev.azure.com/org/loja/_apis/git/repositories/loja" },
    ...alteracoes,
  };
}

const repositorioDoAzure = {
  id: "loja-id",
  project: { name: "loja" },
  url: "https://dev.azure.com/org/loja/_apis/git/repositories/loja",
  webUrl: "https://dev.azure.com/org/loja/_git/loja",
};

function politica(status: string, tipo = "Build", settings?: object | null, context?: object | null) {
  return { status, configuration: { type: { displayName: tipo }, settings }, context };
}

async function recusar(promessa: Promise<unknown>, mensagem: string) {
  await assert.rejects(promessa, (erro) => erro instanceof ErroExterno && erro.message === mensagem);
}

const normalizarDescricao = (argumento: string) =>
  argumento.startsWith("@") ? `@${basename(argumento.slice(1))}` : argumento;

test("listar: --detect, URL da página, base, corpo nulo, estados e fork", async () => {
  abrirPr();
  abrirPr("fechado", "", true);
  abrirPr("mergeado");
  assert.deepEqual(await azureDevops.listar(repositorio, branch), [
    { id: "1", url, estado: "aberto", corpo: "corpo", base: "main", deFork: false },
    { id: "2", url: url.replace("/1", "/2"), estado: "fechado", corpo: "", base: "main", deFork: true },
    { id: "3", url: url.replace("/1", "/3"), estado: "mergeado", corpo: "corpo", base: "main", deFork: false },
  ]);
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, [
    "repos",
    "pr",
    "list",
    "--detect",
    "true",
    "--source-branch",
    branch,
    "--status",
    "all",
    "--output",
    "json",
  ]);
  assert.equal(existe(hospedagem.chamadas()[0]).cwd, repositorio);
  hospedagem.responder(
    "repos pr list",
    JSON.stringify([
      prDoAzure({
        description: undefined,
        targetRefName: "main",
        repository: { url: "api", webUrl: "https://pagina" },
      }),
    ]),
  );
  assert.deepEqual(await azureDevops.listar(repositorio, branch), [
    { id: "1", url: "https://pagina/pullrequest/1", estado: "aberto", corpo: "", base: "main", deFork: false },
  ]);
});

test("criar, reabrir e atualizar: descrição por arquivo e argumentos exatos", async () => {
  const corpo = "## Por quê\n\n`$(rm -rf /)`";
  assert.deepEqual(await azureDevops.criar(repositorio, "main", branch, "título", corpo), { id: "1", url });
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args.map(normalizarDescricao), [
    "repos",
    "pr",
    "create",
    "--detect",
    "true",
    "--source-branch",
    branch,
    "--target-branch",
    "main",
    "--title",
    "título",
    "--description",
    "@corpo.md",
    "--output",
    "json",
  ]);
  assert.equal(existsSync(existe(existe(hospedagem.chamadas()[0]).args[12]).slice(1)), false);
  assert.equal(existe(hospedagem.prs()[0]).corpo, corpo);
  hospedagem.mudar(1, { estado: "fechado" });
  await azureDevops.reabrir(repositorio, "1");
  assert.equal(existe(hospedagem.prs()[0]).estado, "aberto");
  const pr = existe((await azureDevops.listar(repositorio, branch))[0]);
  assert.deepEqual(await azureDevops.atualizar(repositorio, pr, "novo título", "novo\ncorpo"), { id: "1", url });
  assert.deepEqual(existe(hospedagem.chamadas()[1]).args, ["repos", "pr", "update", "--id", "1", "--status", "active"]);
  const chamadas = hospedagem.chamadas();
  const atualizacao = existe(chamadas.at(-1)).args;
  assert.deepEqual(atualizacao.map(normalizarDescricao), [
    "repos",
    "pr",
    "update",
    "--id",
    "1",
    "--title",
    "novo título",
    "--description",
    "@corpo.md",
    "--output",
    "json",
  ]);
  assert.equal(existsSync(existe(atualizacao[8]).slice(1)), false);
  assert.equal(existe(hospedagem.prs()[0]).titulo, "novo título");
  assert.equal(existe(hospedagem.prs()[0]).corpo, "novo\ncorpo");
});

test("CLI: JSON inválido, schema inválido, saída truncada e falha não são sucesso", async () => {
  hospedagem.responder("repos pr create", '{"pullRequestId":"7"}');
  await recusar(
    azureDevops.criar(repositorio, "main", branch, "t", "c"),
    'saída inesperada de az repos pr create: {"pullRequestId":"7"} (confira a versão do CLI e execute o ticket de novo)',
  );
  hospedagem.responder("repos pr list", "não é JSON");
  await recusar(
    azureDevops.listar(repositorio, branch),
    "saída inesperada de az repos pr list: não é JSON (confira a versão do CLI e execute o ticket de novo)",
  );
  hospedagem.responder("repos pr list", "x".repeat(600));
  await recusar(
    azureDevops.listar(repositorio, branch),
    `saída inesperada de az repos pr list: ${"x".repeat(500)} (confira a versão do CLI e execute o ticket de novo)`,
  );
  hospedagem.falhar("repos pr list", "ERROR: TF401019");
  await recusar(
    azureDevops.listar(repositorio, branch),
    "az repos pr list saiu com código 1: ERROR: TF401019 (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
});

test("listar e ler: estado desconhecido é erro", async () => {
  const resposta = prDoAzure({ status: "notSet" });
  hospedagem.responder("repos pr list", JSON.stringify([resposta]));
  hospedagem.responder("repos pr show", JSON.stringify(resposta));
  for (const consultar of [() => azureDevops.listar(repositorio, branch), () => azureDevops.ler(repositorio, "1")]) {
    await recusar(
      consultar(),
      "o az devolveu um estado de PR que a Fabriquinha não conhece: notSet (confira a versão do az; os estados conhecidos são active, abandoned, completed)",
    );
  }
});

test("ler: estados e metadados de merge, inclusive ausentes", async () => {
  abrirPr();
  for (const estado of ["aberto", "fechado", "mergeado"] as const) {
    hospedagem.mudar(1, { estado });
    const esperado = estado === "mergeado" ? { mergeadoEm: "2026-10-11T13:00:00.123Z", mergeSha: "abc" } : {};
    assert.deepEqual(await azureDevops.ler(repositorio, "1"), { estado, url, ...esperado });
  }
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, ["repos", "pr", "show", "--id", "1", "--output", "json"]);
  for (const lastMergeCommit of [undefined, null, { commitId: "" }]) {
    hospedagem.responder("repos pr show", JSON.stringify(prDoAzure({ status: "completed", lastMergeCommit })));
    assert.deepEqual(await azureDevops.ler(repositorio, "1"), { estado: "mergeado", url });
  }
  hospedagem.responder(
    "repos pr show",
    JSON.stringify(prDoAzure({ closedDate: "2026-01-01T00:00:00Z", lastMergeCommit: { commitId: "abc" } })),
  );
  assert.deepEqual(await azureDevops.ler(repositorio, "1"), { estado: "aberto", url });
  hospedagem.responder("repos pr show", "{}");
  await recusar(
    azureDevops.ler(repositorio, "1"),
    "saída inesperada de az repos pr show: {} (confira a versão do CLI e leia o estado do PR de novo)",
  );
  hospedagem.falhar("repos pr show", "login necessário");
  await recusar(
    azureDevops.ler(repositorio, "1"),
    "az repos pr show saiu com código 1: login necessário (confira o acesso do az à hospedagem e leia o estado do PR de novo)",
  );
});

test("integrar: pede completed e propaga recusa", async () => {
  hospedagem.responder("repos pr update", "");
  await azureDevops.integrar(repositorio, "1");
  assert.deepEqual(existe(hospedagem.chamadas()[0]).args, [
    "repos",
    "pr",
    "update",
    "--id",
    "1",
    "--status",
    "completed",
  ]);
  hospedagem.falhar("repos pr update", "not mergeable");
  await recusar(
    azureDevops.integrar(repositorio, "1"),
    "az repos pr update saiu com código 1: not mergeable (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
});

test("situacao: estados de conflito e políticas de CI, nomes e exclusões", async () => {
  hospedagem.responder(
    "repos pr policy list",
    JSON.stringify([
      politica("rejected", "Minimum number of reviewers"),
      politica("notApplicable"),
      politica("approved", "Build", { displayName: "ok" }),
      politica("queued"),
      politica("running", "Status", {}),
      politica("rejected", "Build", null),
      politica("broken", "Status", { displayName: null }),
      politica("rejected", "Build", { displayName: "build" }, { buildId: 77 }),
    ]),
  );
  for (const [mergeStatus, conflito] of [
    ["conflicts", "sim"],
    ["succeeded", "nao"],
    ["queued", "calculando"],
    ["notSet", "calculando"],
  ]) {
    hospedagem.responder("repos pr show", JSON.stringify({ mergeStatus, repository: repositorioDoAzure }));
    assert.deepEqual(await azureDevops.situacao(repositorio, "1"), {
      conflito,
      checks: [
        { nome: "ok", estado: "aprovado" },
        { nome: "Build", estado: "andamento" },
        { nome: "Status", estado: "andamento" },
        { nome: "Build", estado: "falho" },
        { nome: "Status", estado: "falho" },
        { nome: "build", estado: "falho", url: "https://dev.azure.com/org/loja/_build/results?buildId=77" },
      ],
    });
  }
  assert.deepEqual(
    hospedagem
      .chamadas()
      .slice(0, 2)
      .map(({ args }) => args),
    [
      ["repos", "pr", "show", "--id", "1", "--output", "json"],
      ["repos", "pr", "policy", "list", "--id", "1", "--detect", "true", "--output", "json"],
    ],
  );
  hospedagem.responder("repos pr policy list", JSON.stringify([politica("pausado")]));
  await recusar(
    azureDevops.situacao(repositorio, "1"),
    "o az devolveu um estado de política que a Fabriquinha não conhece: pausado (confira a versão do az; os estados conhecidos são approved, queued, running, rejected, broken)",
  );
  hospedagem.responder("repos pr policy list", "[]");
  hospedagem.responder("repos pr show", JSON.stringify({ mergeStatus: "failure", repository: repositorioDoAzure }));
  await recusar(
    azureDevops.situacao(repositorio, "1"),
    "o az devolveu um estado de conflito que a Fabriquinha não conhece: failure (confira a versão do az; os estados conhecidos são conflicts, succeeded, queued, notSet)",
  );
  hospedagem.responder("repos pr show", JSON.stringify({ mergeStatus: "succeeded", repository: repositorioDoAzure }));
  hospedagem.falhar("repos pr policy list", "Please run 'az login'");
  await recusar(
    azureDevops.situacao(repositorio, "1"),
    "az repos pr policy list saiu com código 1: Please run 'az login' (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
});

test("situacao: sem webUrl, o link do build sai da URL da API do repositório", async () => {
  hospedagem.responder(
    "repos pr show",
    JSON.stringify({
      mergeStatus: "succeeded",
      repository: {
        id: "loja-id",
        project: { name: "loja" },
        url: "https://dev.azure.com/org/projeto-id/_apis/git/repositories/loja",
      },
    }),
  );
  hospedagem.responder(
    "repos pr policy list",
    JSON.stringify([politica("rejected", "Build", { displayName: "build" }, { buildId: 77 })]),
  );
  assert.deepEqual((await azureDevops.situacao(repositorio, "1")).checks, [
    { nome: "build", estado: "falho", url: "https://dev.azure.com/org/projeto-id/_build/results?buildId=77" },
  ]);
});

function thread(status: string | undefined, comments: object[], threadContext?: object | null, id = 1) {
  return { id, status, comments, threadContext };
}

function comentarioDoAzure(alteracoes: object = {}) {
  return {
    author: { displayName: "SonarCloud" },
    content: "Reduza a complexidade",
    commentType: "text",
    isDeleted: false,
    ...alteracoes,
  };
}

test("comentariosAbertos: são as threads active e pending com comentário de pessoa ou ferramenta", async () => {
  hospedagem.responder("repos pr show", JSON.stringify({ repository: repositorioDoAzure }));
  hospedagem.responder(
    "devops invoke pullRequestThreads",
    JSON.stringify({
      count: 12,
      value: [
        thread("active", [comentarioDoAzure()], { filePath: "/src/app.py", rightFileStart: { line: 12 } }, 1),
        thread("pending", [{ author: { displayName: "Ana" } }], null, 2),
        thread("active", [comentarioDoAzure()], { filePath: "/README.md" }, 3),
        thread("active", [comentarioDoAzure()], { filePath: null, rightFileStart: { line: 3 } }, 4),
        thread(
          "active",
          [comentarioDoAzure({ commentType: "system" }), comentarioDoAzure({ author: { displayName: "Bia" } })],
          undefined,
          5,
        ),
        thread(undefined, [comentarioDoAzure()], undefined, 6),
        thread("fixed", [comentarioDoAzure()], undefined, 7),
        thread("wontFix", [comentarioDoAzure()], undefined, 8),
        thread("closed", [comentarioDoAzure()], undefined, 9),
        thread("active", [comentarioDoAzure({ commentType: "system" })], undefined, 10),
        thread(
          "active",
          [comentarioDoAzure({ isDeleted: true }), comentarioDoAzure({ isDeleted: true })],
          undefined,
          11,
        ),
        thread("active", [], undefined, 12),
      ],
    }),
  );
  const pagina = "https://dev.azure.com/org/loja/_git/loja/pullrequest/1";
  assert.deepEqual(await azureDevops.comentariosAbertos(repositorio, "1"), [
    {
      id: "1",
      autor: "SonarCloud",
      texto: "Reduza a complexidade",
      arquivo: "src/app.py",
      linha: 12,
      url: `${pagina}?discussionId=1`,
    },
    { id: "2", autor: "Ana", texto: "", url: `${pagina}?discussionId=2` },
    {
      id: "3",
      autor: "SonarCloud",
      texto: "Reduza a complexidade",
      arquivo: "README.md",
      url: `${pagina}?discussionId=3`,
    },
    {
      id: "4",
      autor: "SonarCloud",
      texto: "Reduza a complexidade",
      linha: 3,
      url: `${pagina}?discussionId=4`,
    },
    { id: "5", autor: "Bia", texto: "Reduza a complexidade", url: `${pagina}?discussionId=5` },
  ]);
  assert.deepEqual(existe(hospedagem.chamadas()[1]).args, [
    "devops",
    "invoke",
    "--area",
    "git",
    "--resource",
    "pullRequestThreads",
    "--api-version",
    "7.1",
    "--detect",
    "true",
    "--route-parameters",
    "project=loja",
    "repositoryId=loja-id",
    "pullRequestId=1",
    "--output",
    "json",
  ]);
});

test("comentariosAbertos: da hospedagem falsa e erros da leitura das threads", async () => {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [
      { autor: "Ana", texto: "revise", arquivo: "src/a.ts", linha: 4 },
      { autor: "Bia", texto: "geral" },
    ],
  });
  assert.deepEqual(await azureDevops.comentariosAbertos(repositorio, "1"), [
    { id: "1", autor: "Ana", texto: "revise", arquivo: "src/a.ts", linha: 4, url: `${url}?discussionId=1` },
    { id: "2", autor: "Bia", texto: "geral", url: `${url}?discussionId=2` },
  ]);
  hospedagem.falhar("devops invoke pullRequestThreads", "Please run 'az login'");
  await recusar(
    azureDevops.comentariosAbertos(repositorio, "1"),
    "az devops invoke saiu com código 1: Please run 'az login' (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
  hospedagem.zerar();
  abrirPr();
  hospedagem.responder("devops invoke pullRequestThreads", "não é json");
  await recusar(
    azureDevops.comentariosAbertos(repositorio, "1"),
    "saída inesperada de az devops invoke pullRequestThreads: não é json (confira a versão do CLI e execute o ticket de novo)",
  );
});

function prepararLog() {
  hospedagem.responder("repos pr show", JSON.stringify({ repository: { project: { name: "loja" } } }));
  hospedagem.responder(
    "repos pr policy list",
    JSON.stringify([
      politica("rejected", "Revisores", { displayName: "build" }, { buildId: 1 }),
      politica("rejected", "Build", { displayName: "outro" }, { buildId: 78 }),
      politica("approved", "Build", { displayName: "build" }, { buildId: 3 }),
      politica("rejected", "Build", { displayName: "build" }, { buildId: 77 }),
    ]),
  );
}

test("logDoCheckFalho: somente tarefas falhas do build correto, comandos e limpeza", async () => {
  prepararLog();
  hospedagem.responder(
    "devops invoke timeline",
    JSON.stringify({
      records: [
        { name: "Job", type: "Job", result: "failed", log: { id: 1 } },
        { name: "Testes", type: "Task", result: "failed", log: { id: 5 } },
        { name: "Instalar", type: "Task", result: "succeeded", log: { id: 4 } },
        { name: "Sem log", type: "Task", result: "failed", log: null },
        { name: "Sem resultado", type: "Task", log: { id: 9 } },
        { name: "Cobertura", type: "Task", result: "failed", log: { id: 6 } },
      ],
    }),
  );
  hospedagem.responder("devops invoke logs", "##[error]quebrou\n");
  assert.equal(
    await azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
    "### Testes\n##[error]quebrou\n\n### Cobertura\n##[error]quebrou\n",
  );
  const chamadas = hospedagem.chamadas();
  const prefixo = ["devops", "invoke", "--area", "build", "--resource"];
  const parametros = ["--api-version", "7.1", "--detect", "true", "--route-parameters", "project=loja", "buildId=77"];
  assert.deepEqual(existe(chamadas[0]).args, ["repos", "pr", "show", "--id", "1", "--output", "json"]);
  assert.deepEqual(existe(chamadas[1]).args, [
    "repos",
    "pr",
    "policy",
    "list",
    "--id",
    "1",
    "--detect",
    "true",
    "--output",
    "json",
  ]);
  assert.deepEqual(existe(chamadas[2]).args, [...prefixo, "timeline", ...parametros, "--output", "json"]);
  for (const [indice, idDoLog] of [5, 6].entries()) {
    const chamada = existe(chamadas[indice + 3]);
    const argumentos = chamada.args;
    const arquivo = existe(argumentos.at(-1));
    assert.deepEqual(argumentos, [
      ...prefixo,
      "logs",
      ...parametros,
      `logId=${String(idDoLog)}`,
      "--accept-media-type",
      "text/plain",
      "--out-file",
      arquivo,
    ]);
    assert.equal(basename(arquivo), `${String(indice)}.log`);
    assert.equal(existsSync(dirname(arquivo)), false);
    assert.equal(chamada.cwd, repositorio);
  }
});

test("logDoCheckFalho: política ausente, aprovada ou sem build é ErroExterno", async () => {
  prepararLog();
  for (const context of [undefined, null, {}, { buildId: null }]) {
    hospedagem.responder(
      "repos pr policy list",
      JSON.stringify([politica("rejected", "Build", { displayName: "build" }, context)]),
    );
    await recusar(
      azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
      "a política build do PR 1 não aponta o build que falhou (baixe o log do check pela plataforma)",
    );
  }
  prepararLog();
  for (const nome of ["inexistente", "Build"]) {
    await recusar(
      azureDevops.logDoCheckFalho(repositorio, "1", { nome }),
      `a política ${nome} do PR 1 não aponta o build que falhou (baixe o log do check pela plataforma)`,
    );
  }
  hospedagem.responder(
    "repos pr policy list",
    JSON.stringify([politica("approved", "Build", { displayName: "build" }, { buildId: 3 })]),
  );
  await recusar(
    azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
    "a política build do PR 1 não aponta o build que falhou (baixe o log do check pela plataforma)",
  );
});

test("logDoCheckFalho: sem tarefas devolve vazio; falhas de JSON e CLI orientam baixar pela plataforma", async () => {
  prepararLog();
  hospedagem.responder("devops invoke timeline", '{"records":[]}');
  assert.equal(await azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }), "");
  for (const [comando, descricao] of [
    ["repos pr show", "az repos pr show"],
    ["repos pr policy list", "az repos pr policy list"],
    ["devops invoke timeline", "az devops invoke timeline"],
  ] as const) {
    prepararLog();
    hospedagem.responder("devops invoke timeline", '{"records":[]}');
    hospedagem.responder(comando, "{}");
    await recusar(
      azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
      `saída inesperada de ${descricao}: {} (confira a versão do CLI e baixe o log do check pela plataforma)`,
    );
  }
  prepararLog();
  hospedagem.falhar("devops invoke timeline", "TF401444: faça login");
  await recusar(
    azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
    "az devops invoke saiu com código 1: TF401444: faça login (confira o acesso do az à hospedagem e baixe o log do check pela plataforma)",
  );
});

test("logDoCheckFalho: falha ao baixar trecho também limpa a pasta temporária", async () => {
  prepararLog();
  hospedagem.responder(
    "devops invoke timeline",
    JSON.stringify({ records: [{ name: "Testes", type: "Task", result: "failed", log: { id: 5 } }] }),
  );
  hospedagem.falhar("devops invoke logs", "logs expired");
  await recusar(
    azureDevops.logDoCheckFalho(repositorio, "1", { nome: "build" }),
    "az devops invoke saiu com código 1: logs expired (confira o acesso do az à hospedagem e baixe o log do check pela plataforma)",
  );
  const chamadas = hospedagem.chamadas();
  const argumentos = existe(chamadas.at(-1)).args;
  assert.equal(existsSync(dirname(existe(argumentos.at(-1)))), false);
});

const checkDaBuild = { nome: "build", url: "https://dev.azure.com/org/loja/_build/results?buildId=77" };
const causaDoBuild = () => azureDevops.causaDoCheckFalho(repositorio, "1", checkDaBuild);

function prepararCausa(tarefas: object[], log = "", resultado = "failed") {
  prepararLog();
  hospedagem.responder("devops invoke timeline", JSON.stringify({ records: tarefas }));
  hospedagem.responder("devops invoke logs", log);
  hospedagem.responder("pipelines build show", JSON.stringify({ id: 77, result: resultado }));
}

const tarefaFalha = (name: string, task?: string) => ({
  name,
  type: "Task",
  result: "failed",
  log: { id: 5 },
  ...(task && { task: { name: task } }),
});
const prSemChave = "##[error]Could not find the pullrequest with key '7'";

test("causaDoCheckFalho: build cancelada sem tarefa falha é cancelado; sem cancelamento é defeito", async () => {
  prepararCausa([{ name: "Testes", type: "Task", result: "canceled", log: { id: 5 } }], "", "canceled");
  assert.deepEqual(await causaDoBuild(), { tipo: "cancelado" });
  assert.deepEqual(existe(hospedagem.chamadas().at(-1)).args, [
    ...["pipelines", "build", "show", "--id", "77", "--project", "loja"],
    ...["--detect", "true", "--output", "json"],
  ]);
  prepararCausa([]);
  assert.deepEqual(await causaDoBuild(), { tipo: "defeito" });
});

test("causaDoCheckFalho: erro de acesso conhecido do SonarCloud é serviço externo, com a linha sem data", async () => {
  const erros = [
    prSemChave,
    "ERROR: Error status returned by url: HTTP 401",
    "##[error]GET https://sonarcloud.io/api failed with HTTP 403",
    "##[error]HTTP code 502",
    "ERROR HTTP 503 Service Unavailable",
    "##[error]HTTP 504",
  ];
  for (const erro of erros) {
    for (const tarefa of [tarefaFalha("SonarCloudPublish"), tarefaFalha("Análise", "SonarCloudAnalyze")]) {
      prepararCausa([tarefa], `2026-10-11T13:00:00.1234567Z início\r\n2026-10-11T13:00:01.1234567Z ${erro}\r\n`);
      assert.deepEqual(await causaDoBuild(), { tipo: "servico_externo", servico: "SonarCloud", mensagem: erro });
    }
  }
});

test("causaDoCheckFalho: quality gate, erro fora de linha de erro e outra tarefa falha são defeito", async () => {
  const sonar = tarefaFalha("SonarCloudPublish");
  for (const [tarefas, log] of [
    [[sonar], "##[error]Quality Gate failed"],
    [[sonar], "teste espera HTTP 503 e passou"],
    [[sonar], "##[error]esperado 200, veio 503"],
    [[sonar, tarefaFalha("Testes")], prSemChave],
    [[sonar, { name: "Sem log", type: "Task", result: "failed" }], prSemChave],
    [[{ name: "SonarCloudPublish", type: "Task", result: "failed" }], prSemChave],
  ] as const) {
    prepararCausa([...tarefas], log);
    assert.deepEqual(await causaDoBuild(), { tipo: "defeito" }, log);
  }
});

test("causaDoCheckFalho: leitura que falha é defeito, e check sem build nem consulta a plataforma", async () => {
  for (const comando of ["repos pr show", "devops invoke timeline", "devops invoke logs", "pipelines build show"]) {
    hospedagem.zerar();
    prepararCausa(comando === "pipelines build show" ? [] : [tarefaFalha("SonarCloudPublish")], prSemChave);
    hospedagem.falhar(comando, "indisponível");
    assert.deepEqual(await causaDoBuild(), { tipo: "defeito" }, comando);
  }
  hospedagem.zerar();
  for (const url of [undefined, "https://ci.exemplo.com/lint"]) {
    const check = { nome: "lint", url };
    assert.deepEqual(await azureDevops.causaDoCheckFalho(repositorio, "1", check), { tipo: "defeito" });
  }
  assert.deepEqual(hospedagem.chamadas(), []);
});

function abrirPrComBuildCancelada() {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "título",
    corpo: "corpo",
    estado: "aberto",
    checks: [{ nome: "build", estado: "falho", buildId: 77, cancelado: true, aoRepetir: { buildId: 78 } }],
  });
}

test("repetirChecks: enfileira a avaliação da política e devolve só os checks repetidos", async () => {
  abrirPrComBuildCancelada();
  const check = existe((await azureDevops.situacao(repositorio, "1")).checks[0]);
  assert.deepEqual(await azureDevops.causaDoCheckFalho(repositorio, "1", check), { tipo: "cancelado" });
  const semBuild = { nome: "build", url: "https://ci.exemplo.com/build" };
  const semPolitica = { nome: "outro", url: checkDaBuild.url };
  assert.deepEqual(await azureDevops.repetirChecks(repositorio, "1", [semBuild, semPolitica, check]), [check]);
  assert.deepEqual(existe(hospedagem.chamadas().at(-1)).args, [
    ...["repos", "pr", "policy", "queue", "--id", "1", "--evaluation-id", "avaliacao-build"],
    ...["--detect", "true", "--output", "json"],
  ]);
  assert.equal(existe((await azureDevops.situacao(repositorio, "1")).checks[0]).url?.endsWith("buildId=78"), true);
});

test("repetirChecks: sem build identificável não consulta a plataforma", async () => {
  assert.deepEqual(await azureDevops.repetirChecks(repositorio, "1", [{ nome: "build" }]), []);
  assert.deepEqual(hospedagem.chamadas(), []);
});

test("repetirChecks: recusa da plataforma ao enfileirar é erro externo", async () => {
  abrirPrComBuildCancelada();
  hospedagem.falhar("repos pr policy queue", "TF401027: sem permissão");
  await recusar(
    azureDevops.repetirChecks(repositorio, "1", [checkDaBuild]),
    "az repos pr policy queue saiu com código 1: TF401027: sem permissão (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
});

function abrirPrComDuasThreads() {
  hospedagem.abrirPr({
    head: branch,
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [
      { autor: "Ana", texto: "troque isto", arquivo: "src/a.ts", linha: 4 },
      { autor: "Bia", texto: "outra coisa", arquivo: "src/b.ts", linha: 9 },
    ],
  });
}

test("responderThread e resolverThread: comenta a thread e muda o status para fixed ou wontFix", async () => {
  abrirPrComDuasThreads();
  await azureDevops.responderThread(repositorio, "1", "1", "Corrigido no commit abc1234");
  await azureDevops.resolverThread(repositorio, "1", "1", "corrigido");
  await azureDevops.responderThread(repositorio, "1", "2", "O caso não ocorre");
  await azureDevops.resolverThread(repositorio, "1", "2", "nao_corrigido");
  const [corrigida, justificada] = existe(hospedagem.prs()[0]).comentarios ?? [];
  assert.deepEqual(
    [corrigida?.resposta, corrigida?.status, justificada?.resposta, justificada?.status],
    ["Corrigido no commit abc1234", "fixed", "O caso não ocorre", "wontFix"],
  );
  assert.deepEqual(await azureDevops.comentariosAbertos(repositorio, "1"), []);
  const comentario = existe(hospedagem.chamadas().find(({ args }) => args.includes("pullRequestThreadComments")));
  assert.deepEqual(comentario.args.slice(0, 12), [
    "devops",
    "invoke",
    "--area",
    "git",
    "--resource",
    "pullRequestThreadComments",
    "--api-version",
    "7.1",
    "--detect",
    "true",
    "--http-method",
    "POST",
  ]);
  assert.deepEqual(comentario.args.slice(14), [
    "--route-parameters",
    "project=loja",
    "repositoryId=loja-id",
    "pullRequestId=1",
    "threadId=1",
    "--output",
    "json",
  ]);
  assert.equal(existsSync(existe(comentario.args[13])), false);
});

async function lerItem(numero: number) {
  return existe(azureDevops.itemDoBoards)(repositorio, numero);
}

test("itemDoBoards: lê tipo, título e estado e deriva o link da página da url da API", async () => {
  hospedagem.semearItem(42, { tipo: "Bug", titulo: "Total errado", estado: "New" });
  assert.deepEqual(await lerItem(42), {
    numero: 42,
    tipo: "Bug",
    titulo: "Total errado",
    estado: "New",
    link: "https://dev.azure.com/org/loja/_workitems/edit/42",
  });
  const chamada = existe(hospedagem.chamadas()[0]);
  assert.deepEqual(chamada.args, ["boards", "work-item", "show", "--id", "42", "--detect", "true", "--output", "json"]);
  assert.equal(chamada.cwd, repositorio);
});

test("itemDoBoards: item inexistente e organização sem acesso citam o item, o erro do az e o que fazer", async () => {
  await recusar(
    lerItem(999),
    "item 999 do Azure Boards: az boards work-item show saiu com código 1: TF401232: Work item 999 does not exist, or you do not have permissions to read it. (confira o acesso do az à hospedagem e repita o comando)",
  );
  hospedagem.falhar("boards work-item show", "TF400813: The user is not authorized to access this resource.");
  await recusar(
    lerItem(7),
    "item 7 do Azure Boards: az boards work-item show saiu com código 1: TF400813: The user is not authorized to access this resource. (confira o acesso do az à hospedagem e repita o comando)",
  );
});

test("itemDoBoards: saída inesperada é erro externo, também quando a url não é a de um item", async () => {
  const semUrlDeItem = JSON.stringify({
    id: 7,
    url: "https://dev.azure.com/org/loja",
    fields: { "System.WorkItemType": "Bug", "System.Title": "t", "System.State": "New" },
  });
  hospedagem.responder("boards work-item show", semUrlDeItem);
  await recusar(
    lerItem(7),
    `item 7 do Azure Boards: saída inesperada de az boards work-item show: ${semUrlDeItem} (confira a versão do CLI e o acesso do az ao Boards, e repita o comando)`,
  );
});

async function vincular(numeros: number[]) {
  return existe(azureDevops.vincularItens)(repositorio, "1", numeros);
}

const chamadasDeWorkItemDoPr = () =>
  hospedagem.chamadas().flatMap(({ args }) => (args[2] === "work-item" ? [args] : []));

test("vincularItens: vincula ao PR os dois itens, sem mudar o estado deles", async () => {
  hospedagem.semearItem(42, { tipo: "Bug", titulo: "t", estado: "New" });
  abrirPr();
  await vincular([42, 43]);
  assert.deepEqual(existe(hospedagem.prs()[0]).itens, [42, 43]);
  assert.deepEqual(chamadasDeWorkItemDoPr(), [
    ["repos", "pr", "work-item", "list", "--id", "1", "--detect", "true", "--output", "json"],
    [
      "repos",
      "pr",
      "work-item",
      "add",
      "--id",
      "1",
      "--work-items",
      "42",
      "43",
      "--detect",
      "true",
      "--output",
      "json",
    ],
  ]);
  assert.equal((await lerItem(42)).estado, "New");
});

test("vincularItens: vincula só os que faltam e não chama o add quando todos já estão vinculados", async () => {
  abrirPr();
  hospedagem.mudar(1, { itens: [42] });
  await vincular([42, 43]);
  await vincular([42, 43]);
  assert.deepEqual(existe(hospedagem.prs()[0]).itens, [42, 43]);
  assert.equal(chamadasDeWorkItemDoPr().filter((args) => args[3] === "add").length, 1);
});

test("vincularItens: recusa do Azure ao vincular é erro externo com o stderr do az", async () => {
  abrirPr();
  hospedagem.falhar("repos pr work-item add", "TF401232: Work item 42 does not exist.");
  await recusar(
    vincular([42]),
    "az repos pr work-item add saiu com código 1: TF401232: Work item 42 does not exist. (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
});

test("responderThread: recusa do CLI chega como erro e não resolve a thread", async () => {
  abrirPrComDuasThreads();
  hospedagem.falhar("devops invoke pullRequestThreadComments", "Please run 'az login'");
  await recusar(
    azureDevops.responderThread(repositorio, "1", "1", "texto"),
    "az devops invoke saiu com código 1: Please run 'az login' (confira o acesso do az à hospedagem e execute o ticket de novo)",
  );
  assert.equal(existe(hospedagem.prs()[0]).comentarios?.[0]?.status, undefined);
});
