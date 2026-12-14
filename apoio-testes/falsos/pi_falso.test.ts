import assert from "node:assert/strict";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { instalarPiFalso, type PassoPi } from "./pi_falso.ts";

const base = mkdtempSync(join(tmpdir(), "fabriquinha-pi-falso-"));
const piFalso = join(import.meta.dirname, "pi_falso.ts");
const ambiente = (roteiro: PassoPi[] | undefined, extra: Record<string, string> = {}) => ({
  ...process.env,
  FABRIQUINHA_ROOT: join(base, "raiz"),
  FALSO_PI_ROTEIRO: roteiro ? JSON.stringify(roteiro) : "",
  FALSO_PI_REGISTRO: "",
  ...extra,
});
let numero = 0;
const pasta = () => mkdtempSync(join(base, `t${String(++numero)}-`));

after(() => {
  rmSync(base, { recursive: true, force: true });
});

type Evento = Record<string, unknown> & { type: string };

/** Um pi em RPC: manda comandos pelo stdin e espera eventos do stdout. */
function subir(roteiro: PassoPi[] | undefined, argumentos: string[] = [], extra: Record<string, string> = {}) {
  const cwd = pasta();
  const filho: ChildProcess = spawn(piFalso, ["--mode", "rpc", ...argumentos], { cwd, env: ambiente(roteiro, extra) });
  const eventos: Evento[] = [];
  let resto = "";
  let stderr = "";
  filho.stdout?.setEncoding("utf8").on("data", (parte: string) => {
    const linhas = (resto + parte).split("\n");
    resto = linhas.pop() ?? "";
    for (const linha of linhas) eventos.push(JSON.parse(linha) as Evento);
  });
  filho.stderr?.setEncoding("utf8").on("data", (parte: string) => (stderr += parte));
  const saida = new Promise<{ codigo: number | null; sinal: string | null }>((pronto) =>
    filho.on("close", (codigo, sinal) => {
      pronto({ codigo, sinal });
    }),
  );
  const esperar = async (condicao: () => boolean) => {
    for (let i = 0; i < 300 && !condicao(); i++) await new Promise((p) => setTimeout(p, 20));
    assert.ok(condicao(), `não chegou: ${JSON.stringify(eventos)}`);
  };
  return {
    cwd,
    eventos,
    saida,
    stderr: () => stderr,
    filho,
    enviar: (comando: object) => filho.stdin?.write(`${JSON.stringify(comando)}\n`),
    esperarEvento: (tipo: string, quantos = 1) =>
      esperar(() => eventos.filter((e) => e.type === tipo).length >= quantos),
    tipos: () => eventos.map((e) => e.type),
    fechar: () => filho.stdin?.end(),
  };
}

/** Um prompt até o fim: devolve os eventos, depois do `agent_settled`, e encerra o pi. */
async function umPrompt(roteiro: PassoPi[] | undefined, texto = "oi", argumentos: string[] = []) {
  const pi = subir(roteiro, argumentos);
  pi.enviar({ type: "prompt", message: texto });
  await pi.esperarEvento("agent_settled");
  pi.fechar();
  await pi.saida;
  return pi;
}

const rodar = (argumentos: string[], roteiro?: PassoPi[], extra: Record<string, string> = {}) =>
  spawnSync(piFalso, argumentos, { cwd: pasta(), env: ambiente(roteiro, extra), encoding: "utf8", input: "" });

test("--version e --list-models respondem como o pi, sem roteiro", () => {
  assert.equal(rodar(["--version"]).stdout.trim(), "0.0.0-falso");
  const modelos = rodar(["--list-models"]).stdout.split("\n");
  assert.match(modelos[0] ?? "", /^provider\s+model/);
  assert.match(modelos[1] ?? "", /^anthropic\s{2,}claude-opus-5-5\s/);
});

test("--list-models aceita tabela crua, stderr e código do roteiro", () => {
  const tabela = "provider  model\nlocal  modelo com espaços\n";
  const listado = rodar(["--list-models", "local/modelo"], [{ listaDeModelos: { tabela } }]);
  assert.deepEqual([listado.status, listado.stdout], [0, tabela]);
  const falha = rodar(["--list-models"], [{ listaDeModelos: { tabela: "", stderr: "sem configuração", codigo: 2 } }]);
  assert.deepEqual([falha.status, falha.stdout, falha.stderr], [2, "", "sem configuração"]);
});

test("saída crua preserva stdout, stderr e código; esperaEof mantém o processo até fechar o stdin", async () => {
  const saida = rodar([], [{ saidaDoProcesso: { stdout: "null\n5\naviso\n", stderr: "erro", codigo: 3 } }]);
  assert.deepEqual([saida.status, saida.stdout, saida.stderr], [3, "null\n5\naviso\n", "erro"]);
  const pi = spawn(piFalso, [], { cwd: pasta(), env: ambiente([{ saidaDoProcesso: { esperaEof: true } }]) });
  const fim = new Promise((pronto) => pi.on("close", pronto));
  await new Promise((pronto) => setTimeout(pronto, 200));
  assert.equal(pi.exitCode, null);
  pi.stdin.end();
  assert.equal(await fim, 0);
});

test("-p imprime a saída do passo (objeto em JSON, texto cru) e sem saída sai com 1", () => {
  const decisao = rodar(["-p", "triar"], [{ chamadaUnica: { saida: { decisao: "responder", resposta: "Sim" } } }]);
  assert.deepEqual([decisao.status, JSON.parse(decisao.stdout)], [0, { decisao: "responder", resposta: "Sim" }]);
  const resumo = rodar(["-p", "resumir"], [{ chamadaUnica: { saida: "resumo pronto" } }]);
  assert.deepEqual([resumo.status, resumo.stdout], [0, "resumo pronto\n"]);
  assert.equal(rodar(["-p", "x"], [{}]).status, 1);
  assert.equal(rodar(["-p", "x"], [{ chamadaUnica: { saida: "parcial", codigo: 2 } }]).status, 2);
});

test("RPC: o passo vazio responde, grava user e assistant (com custo) na sessão e assenta", async () => {
  const sessoes = join(pasta(), "sessoes");
  const pi = await umPrompt([{}], "olá", [
    "--session-dir",
    sessoes,
    "--session-id",
    "s1",
    "--provider",
    "p",
    "--model",
    "m",
  ]);
  assert.deepEqual(pi.tipos(), ["response", "agent_start", "message_end", "message_end", "agent_settled"]);
  const [arquivo] = readdirSync(sessoes);
  assert.match(arquivo ?? "", /^.+_s1\.jsonl$/);
  const mensagens = readFileSync(join(sessoes, arquivo ?? ""), "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { type: string; message: Record<string, unknown> });
  assert.deepEqual(
    mensagens.map((m) => [m.type, m.message.role]),
    [
      ["message", "user"],
      ["message", "assistant"],
    ],
  );
  const assistente = mensagens.at(-1)?.message ?? {};
  assert.deepEqual([assistente.provider, assistente.model, assistente.stopReason], ["p", "m", "stop"]);
  assert.deepEqual(assistente.usage, {
    input: 10,
    output: 2,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 12,
    cost: { total: 0.01 },
  });
});

test("RPC: resposta, parada com erro, custo e uso do passo; sem sessão nem usuário só emite", async () => {
  const sessoes = join(pasta(), "sessoes");
  const pi = await umPrompt(
    [
      {
        resposta: "",
        parada: "error",
        custo: null,
        uso: { cacheRead: 100 },
        sessao: false,
        usuario: false,
        inicio: false,
      },
    ],
    "x",
    ["--session-dir", sessoes, "--session-id", "s2"],
  );
  assert.deepEqual(pi.tipos(), ["response", "message_end", "agent_settled"]);
  assert.equal(existsSync(sessoes), false);
  const message = pi.eventos[1]?.message as Record<string, unknown>;
  assert.deepEqual([message.content, message.stopReason, message.errorMessage], [[], "error", "limite de uso"]);
  assert.deepEqual(message.usage, { input: 10, output: 2, cacheRead: 100, cacheWrite: 0, totalTokens: 12 });
  const semUso = await umPrompt([{ uso: null }]);
  assert.equal("usage" in (semUso.eventos.at(-2)?.message as object), false);
});

test("RPC: a sessão reaproveita o arquivo do id, leva o cabeçalho pedido e copia o --fork", async () => {
  const sessoes = join(pasta(), "sessoes");
  await umPrompt([{ cabecalhoDaSessao: true }], "um", ["--session-dir", sessoes, "--session-id", "s3"]);
  await umPrompt([{}], "dois", ["--session-dir", sessoes, "--session-id", "s3"]);
  const [arquivo, ...outros] = readdirSync(sessoes);
  assert.deepEqual(outros, []);
  const linhas = readFileSync(join(sessoes, arquivo ?? ""), "utf8")
    .trim()
    .split("\n");
  assert.deepEqual(JSON.parse(linhas[0] ?? ""), { type: "session", version: 3, id: "s3" });
  assert.equal(linhas.length, 5);
  await umPrompt([{}], "fork", [
    "--session-dir",
    sessoes,
    "--session-id",
    "s4",
    "--fork",
    join(sessoes, arquivo ?? ""),
  ]);
  const copia = readFileSync(join(sessoes, `2026-10-11T00-00-00-000Z_s4.jsonl`), "utf8").trim().split("\n");
  assert.equal(copia.length, 5 + 2);
});

test("RPC: cada prompt consome um passo e o último se repete; a recusa vira response com erro", async () => {
  const pi = subir([{ termina: "nunca" }, { recusa: "Agent is already processing." }, { resposta: "fim" }]);
  pi.enviar({ type: "prompt", message: "um" });
  await pi.esperarEvento("agent_start");
  pi.enviar({ type: "prompt", message: "dois" });
  await pi.esperarEvento("response", 2);
  assert.deepEqual(
    pi.eventos.filter((e) => e.type === "response").map((e) => e.success),
    [true, false],
  );
  assert.equal(pi.eventos.at(-1)?.error, "Agent is already processing.");
  pi.enviar({ type: "prompt", message: "três" });
  await pi.esperarEvento("agent_settled");
  pi.fechar();
  await pi.saida;
});

test("RPC: eventos crus, pausas e diálogo; a resposta do diálogo assenta, o cancelamento não", async () => {
  const dialogo = { type: "extension_ui_request", id: "c1", method: "confirm", title: "Seguir?", timeout: 150 };
  const pi = subir([{ eventos: [{ pausaMs: 30 }, dialogo], termina: "nunca" }]);
  pi.enviar({ type: "prompt", message: "x" });
  await pi.esperarEvento("extension_ui_request");
  assert.deepEqual(pi.eventos.at(-1), dialogo);
  pi.enviar({ type: "extension_ui_response", id: "c1", cancelled: true });
  pi.enviar({ type: "follow_up", message: "y" });
  await pi.esperarEvento("response", 2);
  assert.equal(pi.tipos().includes("agent_settled"), false);
  pi.enviar({ type: "extension_ui_response", id: "c1", value: "Sim" });
  await pi.esperarEvento("agent_settled");
  pi.fechar();
  await pi.saida;
});

test("RPC: mensagem aberta que não fecha, trava e abort (com e sem mensagem)", async () => {
  const aberta = subir([{ mensagemAberta: true, termina: "nunca" }]);
  aberta.enviar({ type: "prompt", message: "x" });
  await aberta.esperarEvento("message_start");
  aberta.enviar({ type: "abort" });
  await aberta.esperarEvento("agent_settled");
  assert.equal(aberta.tipos().filter((t) => t === "message_end").length, 1);
  aberta.fechar();
  await aberta.saida;

  const abortada = subir([{ termina: "nunca", abortaComMensagem: true }]);
  abortada.enviar({ type: "prompt", message: "x" });
  await abortada.esperarEvento("agent_start");
  abortada.enviar({ type: "abort" });
  await abortada.esperarEvento("agent_settled");
  assert.equal((abortada.eventos.at(-2)?.message as { stopReason: string }).stopReason, "aborted");
  abortada.fechar();
  await abortada.saida;

  const trava = subir([{ termina: "trava" }]);
  trava.enviar({ type: "prompt", message: "x" });
  await trava.esperarEvento("agent_start");
  trava.fechar();
  await new Promise((p) => setTimeout(p, 300));
  assert.equal(trava.filho.exitCode, null);
  trava.filho.kill();
  assert.equal((await trava.saida).sinal, "SIGTERM");
});

test("RPC: sai com código e stderr no prompt, ao iniciar (com sessão) ou antes da sessão", async () => {
  const noPrompt = subir([{ sai: { codigo: 1, stderr: "falha do pi falso" } }]);
  noPrompt.enviar({ type: "prompt", message: "x" });
  assert.equal((await noPrompt.saida).codigo, 1);
  assert.match(noPrompt.stderr(), /falha do pi falso/);
  assert.equal(noPrompt.eventos.length, 0);

  const sessoes = join(pasta(), "sessoes");
  const argumentos = ["--session-dir", sessoes, "--session-id", "s5"];
  const antes = subir(
    [{ sai: { codigo: 3, stderr: "nenhum modelo", quando: "antes_da_sessao" }, cabecalhoDaSessao: true }],
    argumentos,
  );
  assert.equal((await antes.saida).codigo, 3);
  assert.equal(existsSync(sessoes), false);
  const aoIniciar = subir([{ sai: { codigo: 3, quando: "ao_iniciar" }, cabecalhoDaSessao: true }], argumentos);
  assert.equal((await aoIniciar.saida).codigo, 3);
  assert.equal(readdirSync(sessoes).length, 1);
});

test("RPC: SIGTERM mata o pi, ou assenta e sai com 0 quando o passo manda", async () => {
  const mata = subir([{ termina: "nunca" }]);
  mata.enviar({ type: "prompt", message: "x" });
  await mata.esperarEvento("agent_start");
  mata.filho.kill("SIGTERM");
  assert.equal((await mata.saida).sinal, "SIGTERM");

  const assenta = subir([{ termina: "nunca", sigterm: "assenta" }]);
  assenta.enviar({ type: "prompt", message: "x" });
  await assenta.esperarEvento("agent_start");
  assenta.filho.kill("SIGTERM");
  assert.deepEqual(await assenta.saida, { codigo: 0, sinal: null });
  assert.equal(assenta.tipos().at(-1), "agent_settled");

  const ignora = subir([{ termina: "trava", sigterm: "ignora" }]);
  ignora.enviar({ type: "prompt", message: "x" });
  await ignora.esperarEvento("agent_start");
  ignora.filho.kill("SIGTERM");
  await new Promise((p) => setTimeout(p, 300));
  assert.equal(ignora.filho.exitCode, null);
  ignora.filho.kill("SIGKILL");
  assert.equal((await ignora.saida).sinal, "SIGKILL");
});

test("RPC: o pi que trava sai sozinho quando a pasta do teste que o instalou some", { timeout: 5000 }, async (t) => {
  const pastaDoTeste = pasta();
  const trava = subir([{ termina: "trava", sigterm: "ignora" }], [], {
    FALSO_PI_REGISTRO: join(pastaDoTeste, "pi-registro.jsonl"),
  });
  t.after(() => trava.filho.kill("SIGKILL"));
  trava.enviar({ type: "prompt", message: "x" });
  await trava.esperarEvento("agent_start");
  rmSync(pastaDoTeste, { recursive: true, force: true });
  assert.deepEqual(await trava.saida, { codigo: 1, sinal: null });
});

test("RPC: o agente escreve, apaga, acrescenta, roda shell, chama o CLI e um módulo, e o fim do agente", async () => {
  const agente = join(pasta(), "agente.mjs");
  writeFileSync(
    agente,
    'import { writeFileSync } from "node:fs";\nexport default async () => writeFileSync("do-agente", "feito");\n',
  );
  const cwd = pasta();
  writeFileSync(join(cwd, "velho"), "x");
  const passo: PassoPi = {
    escreve: { novo: "conteudo", velho: null },
    anexa: { "achados.jsonl": "a\n" },
    shell: "echo ok > pelo-shell",
    cli: [["--help"]],
    agente,
    fimDoAgente: true,
  };
  const pi = spawn(piFalso, ["--mode", "rpc"], { cwd, env: ambiente([passo, { ...passo, escreve: undefined }]) });
  const eventos: string[] = [];
  pi.stdout.on("data", (parte: Buffer) => eventos.push(parte.toString()));
  pi.stdin.write(`${JSON.stringify({ type: "prompt", message: "x" })}\n`);
  await new Promise((p) => setTimeout(p, 800));
  pi.stdin.write(`${JSON.stringify({ type: "prompt", message: "y" })}\n`);
  pi.stdin.end();
  await new Promise((p) => pi.on("close", p));
  assert.deepEqual(readdirSync(cwd).sort(), ["achados.jsonl", "do-agente", "novo", "pelo-shell"]);
  assert.equal(readFileSync(join(cwd, "achados.jsonl"), "utf8"), "a\na\n");
  assert.equal(eventos.join("").includes('"agent_end"'), true);
});

test("RPC: chamar um comando que o CLI não conhece derruba o pi", async () => {
  const pi = subir([{ cli: [["comando-que-nao-existe"]] }]);
  pi.enviar({ type: "prompt", message: "x" });
  assert.notEqual((await pi.saida).codigo, 0);
});

test("RPC: sem roteiro vale o comportamento do e2e, escolhido pelas marcas do prompt", async () => {
  const eco = await umPrompt(undefined, "eco: exatamente isto");
  const resposta = eco.eventos.filter((e) => e.type === "message_end").at(-1)?.message as {
    content: { text: string }[];
  };
  assert.equal(resposta.content[0]?.text, "exatamente isto");

  const padrao = await umPrompt(undefined, "qualquer coisa");
  assert.equal((padrao.eventos.at(-2)?.message as { content: { text: string }[] }).content[0]?.text, "pronto");

  const pergunta = subir(undefined);
  pergunta.enviar({ type: "prompt", message: "pergunte perguntar" });
  await pergunta.esperarEvento("extension_ui_request");
  assert.equal(
    pergunta.eventos.some((e) => e.type === "tool_execution_start" && e.toolName === "perguntar"),
    true,
  );
  pergunta.enviar({ type: "extension_ui_response", id: "d-select", value: "Validade mais próxima" });
  await pergunta.esperarEvento("agent_settled");
  const eco2 = pergunta.eventos.filter((e) => e.type === "message_end").at(-1)?.message as {
    content: { text: string }[];
  };
  assert.match(eco2.content[0]?.text ?? "", /Resposta do diálogo: .*Validade mais próxima/);
  pergunta.fechar();
  await pergunta.saida;
});

test("RPC (marcas): [ao vivo] transmite sem terminar, o steer o redireciona e o abort fecha o fluxo", async () => {
  const pi = subir(undefined);
  pi.enviar({ type: "prompt", message: "[ao vivo] vai" });
  await pi.esperarEvento("message_update", 3);
  assert.equal(
    pi.eventos.some((e) => e.type === "tool_execution_end" && e.isError === true),
    true,
  );
  pi.enviar({ type: "steer", message: "outra ordem" });
  await pi.esperarEvento("extension_ui_request");
  const fechada = pi.eventos
    .filter((e) => e.type === "message_end")
    .map((e) => e.message as { role: string; content: { text?: string }[] });
  assert.match(fechada.at(-1)?.content[0]?.text ?? "", /Redirecionado: outra ordem/);
  pi.enviar({ type: "abort" });
  await pi.esperarEvento("agent_settled");
  pi.fechar();
  await pi.saida;
});

test("instalarPiFalso aponta o ambiente para o pi, roteiriza e registra início, comandos e prompts", async () => {
  const antes = { ...process.env };
  try {
    const dir = pasta();
    const falso = instalarPiFalso(dir);
    assert.equal(process.env.FABRIQUINHA_PI, falso.caminho);
    assert.equal(process.env.FALSO_PI_ROTEIRO, join(dir, "pi-roteiro.json"));
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "pi-roteiro.json"), "utf8")), [{}]);
    falso.roteirizar([{ resposta: "a" }, { resposta: "b" }]);
    const cwd = pasta();
    for (const texto of ["um", "dois"]) {
      const pi = spawn(falso.caminho, ["--mode", "rpc", "--session-id", "reg"], { cwd, env: process.env });
      pi.stdin.end(`${JSON.stringify({ type: "prompt", message: texto })}\n`);
      await new Promise((p) => pi.on("close", p));
    }
    assert.deepEqual(
      falso.prompts().map((p) => [p.prompt, p.sessao, p.cwd === cwd]),
      [
        ["um", "reg", true],
        ["dois", "reg", true],
      ],
    );
    assert.deepEqual(
      falso.registro().map((e) => e.evento),
      ["inicio", "comando", "inicio", "comando"],
    );
    writeFileSync(join(dir, "pi-registro.jsonl"), '{"evento":"inicio"}\n{"evento":"com');
    assert.deepEqual(
      falso.registro().map((e) => e.evento),
      ["inicio"],
    );
    assert.deepEqual(falso.roteirizar().registro(), []);
  } finally {
    process.env = antes;
  }
});

const ARQUIVO_DE_TESTE_QUE_FALHA_COM_PI_ABERTO = `
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { test } from "node:test";
import { criarRepositorioDeTeste } from ${JSON.stringify(join(import.meta.dirname, "..", "repositorio_de_teste.ts"))};
import { instalarPiFalso } from ${JSON.stringify(piFalso)};

test("falha com o pi aberto", () => {
  const repositorio = criarRepositorioDeTeste();
  const falso = instalarPiFalso(repositorio.dir).roteirizar([{ termina: "trava" }]);
  const pi = spawn(falso.lancador, ["--mode", "rpc"], { stdio: ["pipe", "ignore", "ignore"] });
  writeFileSync(process.env.ARQUIVO_DO_PID_DO_PI as string, String(pi.pid));
  assert.fail("falha antes de encerrar a sessão");
});
`;

const piEstaVivo = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test(
  "o arquivo de teste que falha com o pi aberto termina reportando a falha, sem deixar o pi vivo",
  { timeout: 90_000 },
  () => {
    const pastaDoArquivo = pasta();
    const arquivoDeTeste = join(pastaDoArquivo, "falha_com_pi_aberto.test.ts");
    const arquivoDoPid = join(pastaDoArquivo, "pid-do-pi");
    writeFileSync(arquivoDeTeste, ARQUIVO_DE_TESTE_QUE_FALHA_COM_PI_ABERTO);
    const filho = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--import",
        join(import.meta.dirname, "..", "harness_do_teste.ts"),
        "--test",
        arquivoDeTeste,
      ],
      {
        env: { ...process.env, NODE_TEST_CONTEXT: undefined, ARQUIVO_DO_PID_DO_PI: arquivoDoPid },
        encoding: "utf8",
        timeout: 60_000,
        killSignal: "SIGKILL",
      },
    );
    const pidDoPi = Number(readFileSync(arquivoDoPid, "utf8"));
    try {
      assert.equal(filho.error, undefined, "o arquivo de teste travou");
      assert.notEqual(filho.status, 0);
      assert.match(filho.stdout, /^not ok \d+ - falha com o pi aberto/m);
      assert.equal(piEstaVivo(pidDoPi), false);
    } finally {
      if (piEstaVivo(pidDoPi)) process.kill(pidDoPi, "SIGKILL");
    }
  },
);
