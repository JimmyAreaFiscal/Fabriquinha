import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { setTimeout as dormir } from "node:timers/promises";
import { after, test } from "node:test";
import { erroDeProgramaQueNaoRodou, type executar } from "../../../../../shared/infra/processo.ts";
import type { Ambiente, ComandoNoAmbiente } from "../../../../ambiente/publico.ts";
import type { EventoDoAgente } from "../../nucleo/eventos.ts";
import type { LancamentoDoAgente } from "../../nucleo/harness.ts";
import { criarWindows } from "../../../../../shared/infra/plataforma/windows.ts";
import { HarnessClaudeCode } from "./harness_claude_code.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-harness-claude-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const RAIZ = join(base, "raiz");
const FERRAMENTAS_DA_ETAPA = ["read", "bash", "edit", "write", "perguntar", "Agent", "get_subagent_result"];

const lancamento = (sessao: string, extra: Partial<LancamentoDoAgente> = {}): LancamentoDoAgente => ({
  raiz: RAIZ,
  sessao,
  dir: join(base, `processo-${sessao}`),
  skills: [],
  ferramentas: FERRAMENTAS_DA_ETAPA,
  extensoes: [],
  modelo: undefined,
  modo: "autonomo",
  repositorio: base,
  harness: "claude-code",
  ...extra,
});

const proximoTurno = () => new Promise((resolve) => setImmediate(resolve));

/** O ambiente que guarda o comando lançado e dá ao teste os fios do processo do `claude`. */
function ambienteFalso(saiu = new Promise<number | null>(() => undefined)) {
  const sinais: NodeJS.Signals[] = [];
  const comandos: ComandoNoAmbiente[] = [];
  const escritasNoStdin: string[] = [];
  const stdin = new PassThrough();
  stdin.on("data", (parte: Buffer) => escritasNoStdin.push(parte.toString()));
  const processo = {
    identificador: { ambiente_id: "falso", grupo_processo: 7 },
    stdin,
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    saiu,
    saiuOProcesso: saiu.then(() => undefined),
    aoFalhar: (ouvinte: (erro: Error) => void) => {
      falhar = ouvinte;
    },
  };
  let falhar: (erro: Error) => void = () => undefined;
  const ambiente = {
    isolaAsVariaveisDoServico: false,
    lancar: (comando: ComandoNoAmbiente) => {
      comandos.push(comando);
      return processo;
    },
    caminhoNoAmbiente: (caminho: string) => `no-ambiente:${caminho}`,
    sinalizar: (_identificador: unknown, sinal: NodeJS.Signals) => {
      sinais.push(sinal);
      return Promise.resolve();
    },
  } as unknown as Ambiente;
  return {
    ambiente,
    processo,
    sinais,
    comandos,
    escritasNoStdin,
    falhar: (erro: Error) => {
      falhar(erro);
    },
  };
}

const linha = (registro: object) => `${JSON.stringify(registro)}\n`;

test("linha de comando: stream-json nos dois sentidos, sessão nova ou retomada, modelo, effort e só as ferramentas do Claude Code", () => {
  const harness = new HarnessClaudeCode();
  assert.deepEqual(
    harness.argumentos(lancamento("s-1", { modelo: { provedor: "anthropic", nome: "sonnet" }, effort: "high" }), false),
    [
      "-p",
      "--input-format",
      "stream-json",
      "--output-format",
      "stream-json",
      "--verbose",
      "--include-partial-messages",
      "--session-id",
      "s-1",
      "--model",
      "sonnet",
      "--effort",
      "high",
      "--tools",
      "Read,Bash,Edit,Write",
      "--allowedTools",
      "Read,Bash,Edit,Write",
    ],
  );
  const comInstrucoes = harness.argumentos(lancamento("s-1"), false, "/ambiente/instrucoes_de_sistema.md");
  assert.deepEqual(comInstrucoes.slice(-6, -4), ["--append-system-prompt-file", "/ambiente/instrucoes_de_sistema.md"]);
  assert.ok(!comInstrucoes.some((argumento) => argumento.includes("\n")));
  assert.ok(!harness.argumentos(lancamento("s-1"), false).includes("--append-system-prompt-file"));
  const retomada = harness.argumentos(lancamento("s-1", { effort: "off" }), true);
  assert.deepEqual(retomada.slice(7, 9), ["--resume", "s-1"]);
  assert.ok(!retomada.includes("--model") && !retomada.includes("--effort"));
  assert.ok(!harness.argumentos(lancamento("s-1", { effort: "minimal" }), false).includes("--effort"));
  const consulta = harness.argumentos(lancamento("s-1", { modo: "consulta" }), false);
  assert.deepEqual(consulta.slice(-3), ["Read", "--allowedTools", "Read"]);
  assert.deepEqual(harness.argumentos(lancamento("s-1", { ferramentas: [] }), false).slice(-3), [
    "",
    "--allowedTools",
    "",
  ]);
  for (const mcp of [undefined, true])
    assert.ok(!harness.argumentos(lancamento("s-1", { mcp }), false).includes("--strict-mcp-config"));
  assert.equal(harness.argumentos(lancamento("s-1", { mcp: false }), false).at(-1), "--strict-mcp-config");
});

test("lancar: sessão nova grava a conversa no formato do pi, traduz os eventos e dá o Uso, o arquivo e a compactação à Fabriquinha", async () => {
  const harness = new HarnessClaudeCode();
  const { ambiente, processo, comandos } = ambienteFalso();
  const log = join(base, "log-novo");
  const eventos: EventoDoAgente[] = [];
  harness.lancar(
    ambiente,
    lancamento("s-novo"),
    { cwd: base, log, variaveisDoServico: { FABRIQUINHA_TOKEN: "do-servico" } },
    (evento) => eventos.push(evento),
  );
  const [comando] = comandos;
  assert.equal(comando?.programa, "claude");
  assert.equal(comando.cwd, `no-ambiente:${base}`);
  assert.equal(comando.env.FABRIQUINHA_TOKEN, "do-servico");
  assert.equal(comando.env.FABRIQUINHA_SAIDA, join(base, "processo-s-novo", "saida"));
  assert.match(readFileSync(log, "utf8"), /^\S+ claude -p --input-format stream-json .* --session-id s-novo /m);
  processo.stdout.write(
    linha({
      type: "assistant",
      message: {
        id: "m1",
        model: "claude-sonnet-4-5",
        content: [{ type: "text", text: "pronto" }],
        usage: { input_tokens: 10, output_tokens: 5 },
      },
    }) + "texto solto\n",
  );
  processo.stdout.write(linha({ type: "result", is_error: false }));
  processo.stderr.write("aviso\n");
  await proximoTurno();
  assert.deepEqual(
    eventos.map((evento) => evento.type),
    ["agent_start", "message_end", "agent_settled"],
  );
  const arquivo = harness.arquivoDaSessao(RAIZ, "s-novo") ?? "";
  assert.match(arquivo, /[\\/]sessoes[\\/]s-novo[\\/]\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z_s-novo\.jsonl$/);
  const entradas = readFileSync(arquivo, "utf8")
    .trim()
    .split("\n")
    .map((texto) => JSON.parse(texto) as { type: string; timestamp: string; message: { role: string } });
  assert.deepEqual(
    entradas.map((entrada) => [entrada.type, entrada.message.role]),
    [["message", "assistant"]],
  );
  assert.match(readFileSync(log, "utf8"), /claude, fora do protocolo: texto solto\n.*aviso/s);
  assert.deepEqual(harness.lerUsoDaSessao(RAIZ, "s-novo", 0, Infinity), [
    {
      modelo: "anthropic/claude-sonnet-4-5",
      tokens_entrada: 10,
      tokens_saida: 5,
      tokens_cache_leitura: 0,
      tokens_cache_escrita: 0,
      custo: null,
      chamadas: 1,
    },
  ]);
  assert.deepEqual(harness.compactarConversa(RAIZ, "s-novo", () => "nunca").referencias, []);
  assert.ok(existsSync(`${arquivo}.zst`));
  assert.deepEqual(
    harness.compactarConversa(RAIZ, "s-sem-conversa", () => "nunca"),
    {
      referencias: [],
      bytesLiberados: 0,
    },
  );
});

test("lancar: a conversa que já existe é retomada com --resume e continua no mesmo arquivo", () => {
  const harness = new HarnessClaudeCode();
  const pasta = join(RAIZ, "sessoes", "s-retomada");
  mkdirSync(pasta, { recursive: true });
  const existente = join(pasta, "2026-01-01T00-00-00-000Z_s-retomada.jsonl");
  writeFileSync(existente, "");
  const { ambiente, comandos } = ambienteFalso();
  const processo = harness.lancar(
    ambiente,
    lancamento("s-retomada"),
    { cwd: base, log: join(base, "log-r") },
    () => undefined,
  );
  processo.enviar({ type: "prompt", message: "continue" });
  assert.deepEqual(comandos[0]?.argumentos.slice(7, 9), ["--resume", "s-retomada"]);
  assert.deepEqual(readdirSync(pasta), ["2026-01-01T00-00-00-000Z_s-retomada.jsonl"]);
  assert.match(readFileSync(existente, "utf8"), /"role":"user".*continue/);
});

test("enviar: prompt, steer e follow_up vão ao stdin como mensagem do usuário e entram na conversa; abort interrompe; o diálogo é ignorado", async () => {
  const harness = new HarnessClaudeCode();
  const { ambiente, processo, escritasNoStdin } = ambienteFalso();
  const eventos: EventoDoAgente[] = [];
  const agente = harness.lancar(
    ambiente,
    lancamento("s-enviar"),
    { cwd: base, log: join(base, "log-enviar") },
    (evento) => eventos.push(evento),
  );
  agente.enviar({ type: "prompt", message: "faça" });
  agente.enviar({ type: "steer", message: "devagar" });
  agente.enviar({ type: "follow_up", message: "depois" });
  agente.enviar({ type: "extension_ui_response", id: "d1", value: "sim" });
  agente.enviar({ type: "abort" });
  processo.stdout.write(linha({ type: "result", is_error: true, result: "interrompido" }));
  await proximoTurno();
  const escritas = escritasNoStdin.join("").trim().split("\n");
  assert.deepEqual(
    escritas.slice(0, 3).map((texto) => JSON.parse(texto) as object),
    ["faça", "devagar", "depois"].map((text) => ({
      type: "user",
      message: { role: "user", content: [{ type: "text", text }] },
    })),
  );
  assert.partialDeepStrictEqual(JSON.parse(escritas[3] ?? ""), {
    type: "control_request",
    request: { subtype: "interrupt" },
  });
  assert.equal(escritas.length, 4);
  assert.deepEqual(
    eventos.map((evento) => (evento.type === "message_end" ? evento.message?.role : evento.type)),
    ["user", "user", "user", "assistant", "agent_settled"],
  );
  assert.deepEqual(
    eventos.flatMap((evento) => (evento.type === "message_end" ? [evento.message?.stopReason] : [])),
    [undefined, undefined, undefined, "aborted"],
  );
});

test("claude fora do ambiente: o ENOENT do host e o código 126 ou 127 da microvm recusam o comando com o texto", async () => {
  const harness = new HarnessClaudeCode();
  const recusa = {
    type: "response",
    command: "prompt",
    success: false,
    error: "o claude não está no ambiente; instale o claude no sandbox do projeto",
  };
  const noHost = ambienteFalso();
  const eventosDoHost: EventoDoAgente[] = [];
  harness.lancar(noHost.ambiente, lancamento("s-host"), { cwd: base, log: join(base, "log-host") }, (e) =>
    eventosDoHost.push(e),
  );
  noHost.falhar(
    erroDeProgramaQueNaoRodou("claude", Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" })),
  );
  noHost.falhar(Object.assign(new Error("write EPIPE"), { code: "EPIPE" }));
  assert.deepEqual(eventosDoHost, [recusa]);
  assert.match(
    readFileSync(join(base, "log-host"), "utf8"),
    /claude: não foi possível rodar claude: spawn claude ENOENT \(instale claude ou confira o PATH\)\n.*claude: write EPIPE/s,
  );

  for (const [codigo, esperado] of [
    [127, [recusa]],
    [126, [recusa]],
    [1, []],
    [0, []],
    [null, []],
  ] as const) {
    const naMicrovm = ambienteFalso(Promise.resolve(codigo));
    const eventos: EventoDoAgente[] = [];
    const agente = harness.lancar(
      naMicrovm.ambiente,
      lancamento(`s-microvm-${String(codigo)}`),
      { cwd: base, log: join(base, "log-microvm") },
      (e) => eventos.push(e),
    );
    assert.equal(await agente.saiu, codigo);
    assert.deepEqual(eventos, esperado, String(codigo));
  }
});

test("parar: SIGTERM, a espera da saída ou da graça e SIGKILL, sempre no grupo", async () => {
  const harness = new HarnessClaudeCode(undefined, undefined, 5);
  const { ambiente, sinais } = ambienteFalso();
  const agente = harness.lancar(
    ambiente,
    lancamento("s-parar"),
    { cwd: base, log: join(base, "log-parar") },
    () => undefined,
  );
  assert.deepEqual(agente.identificador, { ambiente_id: "falso", grupo_processo: 7 });
  await Promise.all([agente.parar(), dormir(50)]);
  assert.deepEqual(sinais, ["SIGTERM", "SIGKILL"]);
});

test("a conversa com mais de um arquivo para a sessão recusa o lançamento, como no pi", () => {
  const pasta = join(RAIZ, "sessoes", "s-dupla");
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "2026-01-01T00-00-00-000Z_s-dupla.jsonl"), "");
  writeFileSync(join(RAIZ, "sessoes", "2026-01-02T00-00-00-000Z_s-dupla.jsonl"), "");
  const { ambiente, comandos } = ambienteFalso();
  assert.throws(
    () =>
      new HarnessClaudeCode().lancar(
        ambiente,
        lancamento("s-dupla"),
        { cwd: base, log: join(base, "log-d") },
        () => undefined,
      ),
    /a sessão s-dupla tem 2 arquivos/,
  );
  assert.deepEqual(comandos, []);
});

test("perguntar: o claude -p do host, sem ferramentas nem sessão, com o prompt no stdin, e o Uso do modelUsage", async () => {
  process.env.GH_TOKEN = "segredo";
  const chamadas: {
    programa: string;
    args: readonly string[];
    env: NodeJS.ProcessEnv;
    entrada?: string;
    limiteMs?: number;
  }[] = [];
  const claude =
    (codigo: number | null, saida: string): typeof executar =>
    (programa, args, opcoes) => {
      chamadas.push({ programa, args, env: opcoes?.env ?? {}, entrada: opcoes?.entrada, limiteMs: opcoes?.limiteMs });
      return Promise.resolve({ codigo, saida, erro: "", limiteEstourado: false });
    };
  const resposta = JSON.stringify({
    type: "result",
    result: "resposta",
    modelUsage: {
      "claude-sonnet-4-5": {
        inputTokens: 10,
        outputTokens: 5,
        cacheReadInputTokens: 2,
        cacheCreationInputTokens: 1,
        costUSD: 0.5,
      },
    },
  });
  try {
    assert.deepEqual(
      await new HarnessClaudeCode(undefined, claude(0, resposta)).perguntar(
        "pergunta",
        { provedor: "anthropic", nome: "opus" },
        1000,
        "high",
      ),
      {
        saida: "resposta",
        uso: [
          {
            modelo: "anthropic/claude-sonnet-4-5",
            tokens_entrada: 10,
            tokens_saida: 5,
            tokens_cache_leitura: 2,
            tokens_cache_escrita: 1,
            custo: 0.5,
            chamadas: 1,
          },
        ],
      },
    );
    assert.equal(chamadas[0]?.programa, "claude");
    assert.deepEqual(chamadas[0].args, [
      "-p",
      "--output-format",
      "json",
      "--no-session-persistence",
      "--model",
      "opus",
      "--effort",
      "high",
      "--tools",
      "",
    ]);
    assert.equal(chamadas[0].entrada, "pergunta");
    assert.equal(chamadas[0].limiteMs, 1000);
    assert.equal(chamadas[0].env.GH_TOKEN, undefined);
    assert.deepEqual(
      await new HarnessClaudeCode(undefined, claude(0, '{"result":"só texto"}')).perguntar("p", undefined, 1000),
      {
        saida: "só texto",
        uso: [],
      },
    );
    assert.deepEqual(chamadas[1]?.args, ["-p", "--output-format", "json", "--no-session-persistence", "--tools", ""]);
    assert.equal(
      await new HarnessClaudeCode(undefined, claude(1, resposta)).perguntar("p", undefined, 1000),
      undefined,
    );
    assert.equal(
      await new HarnessClaudeCode(undefined, claude(0, "não é json")).perguntar("p", undefined, 1000),
      undefined,
    );
    assert.equal(
      await new HarnessClaudeCode(undefined, claude(0, '{"result":5}')).perguntar("p", undefined, 1000),
      undefined,
    );
    const quebra = (() => Promise.reject(new Error("spawn claude ENOENT"))) as unknown as typeof executar;
    assert.equal(await new HarnessClaudeCode(undefined, quebra).perguntar("p", undefined, 1000), undefined);
  } finally {
    Reflect.deleteProperty(process.env, "GH_TOKEN");
  }
});

test("modelos e preços: os apelidos do --model e nenhum preço publicado", async () => {
  const harness = new HarnessClaudeCode();
  assert.deepEqual(await harness.listarModelos(), [
    { provedor: "anthropic", nome: "opus" },
    { provedor: "anthropic", nome: "sonnet" },
    { provedor: "anthropic", nome: "haiku" },
  ]);
  assert.deepEqual(await harness.precosDosModelos(), []);
});

test("lancar: as instruções de sistema vão por arquivo da pasta do processo, sem argumento com quebra de linha, e o claude.cmd as aceita", () => {
  const harness = new HarnessClaudeCode();
  const { ambiente, comandos } = ambienteFalso();
  const dir = join(base, "processo-instrucoes");
  const texto = "## Leitura e edição\n\n## Encerrar processos\n";
  harness.lancar(
    ambiente,
    lancamento("s-instrucoes", { dir, instrucoesDeSistema: texto }),
    { cwd: base, log: join(base, "log-instrucoes") },
    () => undefined,
  );
  const arquivo = join(dir, "instrucoes_de_sistema.md");
  assert.equal(readFileSync(arquivo, "utf8"), texto);
  const argumentos = comandos.flatMap((comando) => comando.argumentos);
  assert.deepEqual(argumentos.slice(-6, -4), ["--append-system-prompt-file", `no-ambiente:${arquivo}`]);
  assert.ok(!argumentos.some((argumento) => /[\r\n]/.test(argumento)));
  const windows = criarWindows({ existeNoDisco: (caminho) => caminho === "C:\\bin\\claude.cmd" });
  assert.doesNotThrow(() => windows.resolverExecutavel("claude", argumentos, { PATH: "C:\\bin" }));
});
