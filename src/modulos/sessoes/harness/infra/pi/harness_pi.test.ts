import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { PassThrough } from "node:stream";
import { getSystemErrorMap } from "node:util";
import { delimiter, join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { after, test } from "node:test";
import { instalarPiFalso } from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { createHash } from "node:crypto";
import { comprimirArquivo, lerTextoTalvezComprimido } from "../../../../../shared/infra/texto_comprimido.ts";
import { AmbienteHostLocal } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import type { executar } from "../../../../../shared/infra/processo.ts";
import type { Ambiente } from "../../../../ambiente/execucao/infra/ambiente.ts";
import { HarnessPi, divisorJsonl } from "./harness_pi.ts";
import { instalarProgramaFalsoEmNode } from "../../../../programa_falso_para_teste.ts";
import { PACOTE } from "../../../../../shared/infra/isolamento_do_ambiente.ts";

const harness = new HarnessPi();
const FERRAMENTAS_DA_ETAPA = ["read", "bash", "edit", "write", "perguntar", "Agent", "get_subagent_result"];

/** O código negativo que o sistema dá ao ENOENT de um processo que não pôde subir (-2 no POSIX, -4058 no Windows). */
const CODIGO_DO_ENOENT_DO_SISTEMA = [...getSystemErrorMap()].find(([, [nome]]) => nome === "ENOENT")?.[0];

/** O PATH de um ambiente, qualquer que seja a caixa do nome da variável (`Path` no Windows). */
const valorDoPath = (env: NodeJS.ProcessEnv): string | undefined =>
  env[Object.keys(env).find((chave) => chave.toUpperCase() === "PATH") ?? "PATH"];
const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-harness-pi-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});
const RAIZ_DO_PI = join(base, "r");
const EXECUCAO_E7 = join(RAIZ_DO_PI, "execucoes", "E-7");

test("framing: divide só em \\n, junta pedaços, tira \\r final e mantém U+2028 e U+2029 dentro da string", () => {
  const dividir = divisorJsonl();
  const evento = JSON.stringify({ type: "message_end", texto: "a\u2028b\u2029c" });
  assert.deepEqual(dividir(evento.slice(0, 10)), []);
  assert.deepEqual(dividir(evento.slice(10) + '\r\n\n{"type":'), [evento]);
  assert.deepEqual(dividir('"agent_settled"}\n'), ['{"type":"agent_settled"}']);
  assert.deepEqual(JSON.parse(evento), { type: "message_end", texto: "a\u2028b\u2029c" });
});

test("linha de comando do F4 §6.1: sessão, modelo, skills da etapa, guarda e confiança; sem prompt de sistema extra", () => {
  assert.equal(existsSync(join(PACOTE, "extensions", "guarda.ts")), true);
  assert.equal(existsSync(join(PACOTE, "extensions", "pergunta.ts")), true);
  assert.equal(existsSync(join(PACOTE, "extensions", "tempo_limite.ts")), true);
  const comum = {
    raiz: RAIZ_DO_PI,
    sessao: "s-1",
    modo: "autonomo" as const,
    ferramentas: FERRAMENTAS_DA_ETAPA,
    extensoes: ["pergunta.ts"],
  };
  assert.deepEqual(
    harness.argumentos({
      ...comum,
      skills: ["/e/skills/revisao-sql", "/e/skills/estilo-da-casa"],
      ferramentas: FERRAMENTAS_DA_ETAPA,
      modelo: { provedor: "anthropic", nome: "m 1" },
      confianca: true,
    }),
    [
      "--mode",
      "rpc",
      "--session-dir",
      join(RAIZ_DO_PI, "sessoes", "s-1"),
      "--session-id",
      "s-1",
      "--provider",
      "anthropic",
      "--model",
      "m 1",
      "--no-skills",
      "--skill",
      "/e/skills/revisao-sql",
      "--skill",
      "/e/skills/estilo-da-casa",
      "--tools",
      "read,bash,edit,write,perguntar,Agent,get_subagent_result",
      "-e",
      join(PACOTE, "extensions", "guarda.ts"),
      "-e",
      join(PACOTE, "extensions", "tempo_limite.ts"),
      "-e",
      join(PACOTE, "extensions", "protecoes_dos_subagentes.ts"),
      "-e",
      join(PACOTE, "extensions", "uso_dos_subagentes.ts"),
      "-e",
      join(PACOTE, "extensions", "pergunta.ts"),
      "--approve",
      "--exclude-tools",
      "ask_user_question",
    ],
  );
  const comEffort = harness.argumentos({ ...comum, skills: [], modelo: undefined, effort: "high", confianca: false });
  assert.deepEqual(comEffort.slice(6, 9), ["--thinking", "high", "--no-skills"]);
  assert.deepEqual(harness.argumentos({ ...comum, skills: [], modelo: undefined, confianca: false }), [
    "--mode",
    "rpc",
    "--session-dir",
    join(RAIZ_DO_PI, "sessoes", "s-1"),
    "--session-id",
    "s-1",
    "--no-skills",
    "--tools",
    "read,bash,edit,write,perguntar,Agent,get_subagent_result",
    "-e",
    join(PACOTE, "extensions", "guarda.ts"),
    "-e",
    join(PACOTE, "extensions", "tempo_limite.ts"),
    "-e",
    join(PACOTE, "extensions", "protecoes_dos_subagentes.ts"),
    "-e",
    join(PACOTE, "extensions", "uso_dos_subagentes.ts"),
    "-e",
    join(PACOTE, "extensions", "pergunta.ts"),
    "--no-approve",
    "--exclude-tools",
    "ask_user_question",
  ]);
  const comInstrucoes = harness.argumentos({
    ...comum,
    skills: [],
    modelo: undefined,
    confianca: false,
    arquivoDeInstrucoesDeSistema: "/execucao/instrucoes_de_sistema.md",
  });
  const posicao = comInstrucoes.indexOf("--append-system-prompt");
  assert.deepEqual(comInstrucoes.slice(posicao, posicao + 3), [
    "--append-system-prompt",
    "/execucao/instrucoes_de_sistema.md",
    "--no-skills",
  ]);
  assert.ok(!comEffort.includes("--append-system-prompt"));
  assert.deepEqual(harness.argumentos({ ...comum, skills: [], modelo: undefined, confianca: undefined }).slice(-3), [
    join(PACOTE, "extensions", "pergunta.ts"),
    "--exclude-tools",
    "ask_user_question",
  ]);
  const consulta = {
    ...comum,
    skills: [],
    modelo: undefined,
    confianca: undefined,
    modo: "consulta" as const,
  };
  assert.deepEqual(harness.argumentos(consulta).slice(-3), [
    join(PACOTE, "extensions", "pergunta.ts"),
    "--exclude-tools",
    "ask_user_question,edit,write,bash,powershell",
  ]);
  assert.ok(
    harness
      .argumentos(consulta)
      .join(" ")
      .includes("--tools read,bash,edit,write,perguntar,Agent,get_subagent_result "),
  );
});

test("o MCP do Auditor vale por padrão, e quem pede a sessão o desliga com mcp: false", () => {
  const agente = {
    raiz: RAIZ_DO_PI,
    sessao: "s-1",
    modo: "autonomo" as const,
    skills: [],
    ferramentas: ["read"],
    extensoes: [],
    confianca: undefined,
  };
  for (const mcp of [undefined, true]) assert.ok(!harness.argumentos({ ...agente, mcp }).includes("--no-mcp"));
  const semMcp = harness.argumentos({ ...agente, mcp: false });
  const posicaoDasFerramentas = semMcp.indexOf("--tools");
  assert.deepEqual(semMcp.slice(posicaoDasFerramentas, posicaoDasFerramentas + 3), ["--tools", "read", "--no-mcp"]);
});

test("ambiente: variáveis da Fabriquinha, sem credenciais e com gh e az num diretório vazio", () => {
  process.env.FABRIQUINHA_EXECUCAO = "9";
  process.env.FABRIQUINHA_ROOT = "/herdada";
  process.env.GH_TOKEN = "segredo";
  process.env.SYSTEM_ACCESSTOKEN = "segredo";
  process.env.SONAR_TOKEN = "segredo";
  try {
    const env = harness.variaveisDeAmbiente(EXECUCAO_E7);
    assert.equal(env.GH_TOKEN, undefined);
    assert.equal(env.SYSTEM_ACCESSTOKEN, undefined);
    assert.equal(env.SONAR_TOKEN, undefined);
    assert.equal(valorDoPath(env), `${join(PACOTE, "bin")}${delimiter}${String(process.env.PATH)}`);
    assert.equal(env.FABRIQUINHA_EXECUCAO, undefined);
    assert.equal(env.FABRIQUINHA_ROOT, undefined);
    assert.deepEqual(
      [env.FABRIQUINHA_SAIDA, env.GH_CONFIG_DIR, env.AZURE_CONFIG_DIR],
      [join(EXECUCAO_E7, "saida"), join(EXECUCAO_E7, "vazio"), join(EXECUCAO_E7, "vazio")],
    );
  } finally {
    delete process.env.FABRIQUINHA_EXECUCAO;
    delete process.env.FABRIQUINHA_ROOT;
    delete process.env.GH_TOKEN;
    delete process.env.SYSTEM_ACCESSTOKEN;
    delete process.env.SONAR_TOKEN;
  }
});

test("ambiente microvm: começa vazio, sem HOME, SSH_AUTH_SOCK nem credenciais de hospedagem ou do Sonar", () => {
  const herdadas = {
    HOME: "/home/host",
    SSH_AUTH_SOCK: join(base, "ssh"),
    GH_TOKEN: "segredo",
    AZURE_DEVOPS_EXT_PAT: "segredo",
    AZURE_OPENAI_API_KEY: "segredo",
    SONAR_TOKEN: "segredo",
    PI_CODING_AGENT_DIR: "/home/host/.pi/agent",
    ANTHROPIC_API_KEY: "chave",
  };
  const AMBIENTE_ISOLADO = { isolaAsVariaveisDoServico: true };
  const originais = Object.fromEntries(Object.keys(herdadas).map((nome) => [nome, process.env[nome]]));
  Object.assign(process.env, herdadas);
  try {
    assert.deepEqual(harness.variaveisDeAmbiente(EXECUCAO_E7, AMBIENTE_ISOLADO), {
      ANTHROPIC_API_KEY: "chave",
      FABRIQUINHA_SAIDA: join(EXECUCAO_E7, "saida"),
    });
  } finally {
    for (const [nome, valor] of Object.entries(originais)) {
      if (valor === undefined) Reflect.deleteProperty(process.env, nome);
      else process.env[nome] = valor;
    }
  }
});

test("pi que nem roda: o erro vai para o log, saiu resolve, e enviar e parar não derrubam o serviço", async () => {
  const log = join(base, "log-inexistente");
  process.env.FABRIQUINHA_PI = join(base, "nao-existe");
  try {
    const env = { ...process.env, SEM_VALOR: undefined };
    const pi = harness.lancarProcesso(new AmbienteHostLocal(), [], { cwd: base, env, log }, () => undefined);
    pi.enviar({ type: "prompt", message: "oi" });
    assert.equal(await pi.saiu, CODIGO_DO_ENOENT_DO_SISTEMA);
    await pi.parar();
    assert.match(readFileSync(log, "utf8"), /pi: não foi possível rodar .*nao-existe: spawn .*nao-existe ENOENT/);
  } finally {
    delete process.env.FABRIQUINHA_PI;
  }
});

function ambienteQueRegistraSinais(
  saiu: Promise<number | null>,
  gracaAteOSigkillMs?: number,
  aoSinalizar?: (sinal: NodeJS.Signals) => void,
) {
  const sinais: NodeJS.Signals[] = [];
  const processo = {
    identificador: { ambiente_id: "falso", grupo_processo: 1 },
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    saiu,
    saiuOProcesso: saiu.then(() => undefined),
    aoFalhar: () => undefined,
  };
  const ambiente = {
    lancar: () => processo,
    caminhoNoAmbiente: (caminho: string) => caminho,
    sinalizar: (_identificador: unknown, sinal: NodeJS.Signals) => {
      sinais.push(sinal);
      aoSinalizar?.(sinal);
      return Promise.resolve();
    },
  } as unknown as Ambiente;
  const pi = new HarnessPi(undefined, gracaAteOSigkillMs).lancarProcesso(
    ambiente,
    [],
    { cwd: base, env: {}, log: join(base, "log-sinais") },
    () => undefined,
  );
  return { pi, sinais };
}

test("parar: o processo que já saiu ainda recebe SIGTERM e SIGKILL no grupo, que pode ter membros", async () => {
  const { pi, sinais } = ambienteQueRegistraSinais(Promise.resolve(0));
  await new Promise((resolve) => setImmediate(resolve));
  await pi.parar();
  assert.deepEqual(sinais, ["SIGTERM", "SIGKILL"]);
});

const PI_QUE_SAI_COM_UM_NETO = `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'inherit' }).unref()`;
const NETO_ORFAO_NAO_SEGURA_O_STDOUT_NO_WINDOWS =
  process.platform === "win32" &&
  "no Windows o close não espera o neto órfão, e o taskkill /T não alcança neto cujo pai já morreu (aceito na demanda)";

test(
  "parar: o pi que saiu deixando um neto no grupo, que segura o stdout, mata o neto e saiu resolve",
  { skip: NETO_ORFAO_NAO_SEGURA_O_STDOUT_NO_WINDOWS },
  async () => {
    const piQueSaiDeixandoUmNeto = instalarProgramaFalsoEmNode(base, "pi-que-deixa-neto", PI_QUE_SAI_COM_UM_NETO);
    process.env.FABRIQUINHA_PI = piQueSaiDeixandoUmNeto;
    try {
      const ambiente = new AmbienteHostLocal();
      const pi = new HarnessPi(undefined, 1000).lancarProcesso(
        ambiente,
        [],
        { cwd: base, env: process.env, log: join(base, "log-neto") },
        () => undefined,
      );
      await dormir(300);
      assert.equal(await Promise.race([pi.saiu, dormir(100, "ainda preso")]), "ainda preso");
      await pi.parar();
      assert.equal(await pi.saiu, 0);
    } finally {
      delete process.env.FABRIQUINHA_PI;
    }
  },
);

test("parar: o processo que não sai dentro da graça recebe SIGTERM e depois SIGKILL", async () => {
  const { pi, sinais } = ambienteQueRegistraSinais(new Promise<number | null>(() => undefined), 1);
  const manterLoopVivo = setInterval(() => undefined, 10);
  await pi.parar();
  clearInterval(manterLoopVivo);
  assert.deepEqual(sinais, ["SIGTERM", "SIGKILL"]);
});

test("stdout: cada objeto JSON vira evento; texto solto, null e número vão para o log, e o stderr também", async () => {
  const log = join(base, "log-saida");
  instalarPiFalso(base).roteirizar([
    {
      saidaDoProcesso: {
        stdout: 'aviso solto\nnull\n5\n{"type":"agent_settled"}\n',
        stderr: "erro\n",
      },
    },
  ]);
  process.env.FABRIQUINHA_ROOT = base;
  try {
    const eventos: unknown[] = [];
    const pi = harness.lancarProcesso(new AmbienteHostLocal(), [], { cwd: base, env: process.env, log }, (e) =>
      eventos.push(e),
    );
    assert.equal(await pi.saiu, 0);
    assert.deepEqual(eventos, [{ type: "agent_settled" }]);
    const texto = readFileSync(log, "utf8");
    assert.match(
      texto,
      /pi, fora do protocolo: aviso solto\n.*pi, fora do protocolo: null\n.*pi, fora do protocolo: 5\n/,
    );
    assert.match(texto, /^erro$/m);
    pi.enviar({ type: "abort" });
    await pi.parar();
  } finally {
    delete process.env.FABRIQUINHA_PI;
  }
});

test("ambiente: no Windows a chave Path do sistema é preservada, sem segunda chave de PATH", () => {
  const pathOriginal = process.env.PATH;
  delete process.env.PATH;
  process.env.Path = "C:\\Windows";
  try {
    const env = harness.variaveisDeAmbiente(EXECUCAO_E7);
    const chavesDoPath = Object.keys(env).filter((chave) => chave.toUpperCase() === "PATH");
    assert.deepEqual(chavesDoPath, ["Path"]);
    assert.equal(env.Path, `${join(PACOTE, "bin")}${delimiter}C:\\Windows`);
  } finally {
    delete process.env.Path;
    process.env.PATH = pathOriginal;
  }
});

test("ambiente: sem PATH no serviço, só pacote-pi/bin", () => {
  const pathOriginal = process.env.PATH;
  delete process.env.PATH;
  try {
    assert.equal(harness.variaveisDeAmbiente(EXECUCAO_E7).PATH, join(PACOTE, "bin"));
  } finally {
    process.env.PATH = pathOriginal;
  }
});

test("padrões do Auditor: o pi do PATH", () => {
  delete process.env.FABRIQUINHA_PI;
  assert.equal(harness.binarioPi(), "pi");
});

test("perguntar: o modo consulta roda o pi uma vez, sem ferramentas e sem credenciais, e devolve o stdout e o Uso", async () => {
  const credenciais = ["GH_TOKEN", "GITHUB_TOKEN", "AZURE_DEVOPS_EXT_PAT", "SYSTEM_ACCESSTOKEN", "SONAR_TOKEN"];
  for (const nome of credenciais) process.env[nome] = "segredo";
  const chamadas: { args: readonly string[]; env: NodeJS.ProcessEnv }[] = [];
  const sessao = JSON.stringify({
    type: "message",
    timestamp: "2026-01-01T00:00:00.000Z",
    message: {
      role: "assistant",
      provider: "p",
      model: "m",
      usage: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1, cost: { total: 0.5 } },
    },
  });
  const pi =
    (codigo: number | null): typeof executar =>
    (_comando, args, opcoes) => {
      chamadas.push({ args, env: opcoes?.env ?? {} });
      const dirDaSessao = args[args.indexOf("--session-dir") + 1] ?? "";
      writeFileSync(join(dirDaSessao, "consulta.jsonl"), sessao + "\n");
      symlinkSync("inexistente.jsonl", join(dirDaSessao, "ausente.jsonl"));
      return Promise.resolve({ codigo, saida: "resposta", erro: "", limiteEstourado: false });
    };
  try {
    assert.deepEqual(await new HarnessPi(pi(0)).perguntar("pergunta", { provedor: "p", nome: "m" }, 1000), {
      saida: "resposta",
      uso: [
        {
          modelo: "p/m",
          tokens_entrada: 10,
          tokens_saida: 5,
          tokens_cache_leitura: 2,
          tokens_cache_escrita: 1,
          custo: 0.5,
          chamadas: 1,
        },
      ],
    });
    const dirDaSessao = chamadas[0]?.args[2] ?? "";
    assert.deepEqual(chamadas[0]?.args.toSpliced(2, 1), [
      "-p",
      "--session-dir",
      "--no-tools",
      "--no-skills",
      "--no-context-files",
      "--no-prompt-templates",
      "--no-mcp",
      "--model",
      "p/m",
      "pergunta",
    ]);
    assert.ok(!existsSync(dirDaSessao), "o diretório temporário da sessão é apagado");
    for (const nome of credenciais) assert.equal(chamadas[0].env[nome], undefined, nome);
    assert.equal(valorDoPath(chamadas[0].env), process.env.PATH);
    assert.equal(await new HarnessPi(pi(1)).perguntar("pergunta", undefined, 1000), undefined);
    assert.ok(!chamadas[1]?.args.includes("--model"));
    const quebra = (() => Promise.reject(new Error("spawn pi ENOENT"))) as unknown as typeof executar;
    assert.equal(await new HarnessPi(quebra).perguntar("pergunta", undefined, 1000), undefined);
  } finally {
    for (const nome of credenciais) Reflect.deleteProperty(process.env, nome);
  }
});

test("arquivoDaSessao: o arquivo do pi da sessão, nenhum se não há, e erro se há mais de um", () => {
  const raiz = join(base, "sessoes-do-pi");
  assert.equal(harness.arquivoDaSessao(raiz, "s-1"), undefined, "sem a pasta");
  mkdirSync(join(raiz, "sessoes"), { recursive: true });
  assert.equal(harness.arquivoDaSessao(raiz, "s-1"), undefined, "sem o arquivo");
  writeFileSync(join(raiz, "sessoes", "2026-10-11T00-00-00-000Z_s-1.jsonl"), "");
  writeFileSync(join(raiz, "sessoes", "2026-10-11T00-00-00-000Z_s-2.jsonl"), "");
  assert.equal(harness.arquivoDaSessao(raiz, "s-1"), join(raiz, "sessoes", "2026-10-11T00-00-00-000Z_s-1.jsonl"));
  writeFileSync(join(raiz, "sessoes", "2026-10-12T00-00-00-000Z_s-1.jsonl"), "");
  assert.throws(() => harness.arquivoDaSessao(raiz, "s-1"), ErroDeRegra);
});

test("a sessão tem pasta própria, e o core a acha pelo caminho de sempre mesmo que a pasta seja um link para o Espaço (microvm)", () => {
  const raiz = join(base, "sessoes-por-pasta");
  assert.equal(harness.pastaDaSessao(raiz, "s-7"), join(raiz, "sessoes", "s-7"));
  const doEspaco = join(base, "espaco-da-sessao", "s-7");
  mkdirSync(doEspaco, { recursive: true });
  writeFileSync(join(doEspaco, "2026-10-11T00-00-00-000Z_s-7.jsonl"), "");
  mkdirSync(join(raiz, "sessoes"), { recursive: true });
  symlinkSync(doEspaco, join(raiz, "sessoes", "s-7"), "junction");
  assert.equal(
    harness.arquivoDaSessao(raiz, "s-7"),
    join(raiz, "sessoes", "s-7", "2026-10-11T00-00-00-000Z_s-7.jsonl"),
  );
  assert.equal(harness.pastaDaSessao(raiz, "s-7"), join(raiz, "sessoes", "s-7"));
});

test("arquivoDaSessao: localiza o nome lógico de transcripts .jsonl.zst", () => {
  const raiz = join(base, "sessoes-comprimidas");
  const dir = join(raiz, "sessoes", "s-10");
  mkdirSync(dir, { recursive: true });
  const arquivo = join(dir, "2026-10-11T00-00-00-000Z_s-10.jsonl");
  writeFileSync(arquivo, "{}");
  comprimirArquivo(arquivo);
  writeFileSync(arquivo, "{}");
  assert.equal(harness.arquivoDaSessao(raiz, "s-10"), arquivo);
  assert.deepEqual(harness.lerUsoDaSessao(raiz, "s-10", 0, Infinity), []);
});

test("a sessão que já nasceu solta em sessoes/ (antes da pasta própria) continua lá, para o pi retomá-la", () => {
  const raiz = join(base, "sessoes-antigas");
  mkdirSync(join(raiz, "sessoes"), { recursive: true });
  writeFileSync(join(raiz, "sessoes", "2026-10-11T00-00-00-000Z_s-8.jsonl"), "");
  assert.equal(harness.pastaDaSessao(raiz, "s-8"), join(raiz, "sessoes"));
  assert.equal(harness.pastaDaSessao(raiz, "s-9"), join(raiz, "sessoes", "s-9"));
});

test("lançamento do ticket: --no-skills e um --skill por pasta das skills entregues (CA-1, CA-21) e a confiança do trust.json do pi do Auditor", () => {
  const agente = join(base, "agente-da-confianca");
  mkdirSync(agente);
  writeFileSync(join(agente, "trust.json"), JSON.stringify({ [base]: true }));
  const anterior = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agente;
  try {
    const dir = join(RAIZ_DO_PI, "execucoes", "E-1");
    const args = harness.argumentosDoLancamento(
      {
        raiz: RAIZ_DO_PI,
        sessao: "s-1",
        dir,
        skills: ["artefato-plano", "revisao-sql"],
        ferramentas: FERRAMENTAS_DA_ETAPA,
        extensoes: [],
        modelo: undefined,
        modo: "autonomo",
        repositorio: base,
      },
      { caminhoNoAmbiente: (caminho) => `/no-ambiente${caminho}` },
    );
    assert.ok(args.includes("--no-skills"));
    assert.deepEqual(
      args.flatMap((a, i) => (args[i - 1] === "--skill" ? [a] : [])),
      ["artefato-plano", "revisao-sql"].map((nome) => `/no-ambiente${join(dir, "skills", nome)}`),
    );
    assert.ok(args.includes("--approve"));
    assert.deepEqual(
      args.flatMap((a, i) => (args[i - 1] === "--tools" ? [a] : [])),
      ["read,bash,edit,write,perguntar,Agent,get_subagent_result"],
    );
  } finally {
    if (anterior === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = anterior;
  }
});

test("lancar: o ticket vai com a linha de comando no log, o stdin aberto e as variáveis do serviço por cima", async () => {
  const log = join(base, "log-do-lancamento");
  const dir = join(base, "processo-do-lancamento");
  const piFalso = instalarPiFalso(base).roteirizar([{ saidaDoProcesso: { esperaEof: true } }]);
  try {
    const ticket = harness.lancar(
      new AmbienteHostLocal(),
      {
        raiz: base,
        sessao: "s-2",
        dir,
        skills: [],
        ferramentas: FERRAMENTAS_DA_ETAPA,
        extensoes: [],
        modelo: undefined,
        modo: "autonomo",
        repositorio: base,
      },
      { cwd: base, log, variaveisDoServico: { FABRIQUINHA_EXECUCAO: "do-servico" } },
      () => undefined,
    );
    assert.equal(await Promise.race([ticket.saiu, dormir(200, "preso")]), "preso");
    for (let esperaMs = 0; piFalso.registro().length === 0; esperaMs += 10) {
      assert.ok(esperaMs < 15_000, "o pi falso não começou em 15 s");
      await dormir(10);
    }
    await ticket.parar();
    assert.match(readFileSync(log, "utf8"), /pi --mode rpc --session-dir /);
    assert.equal(piFalso.registro()[0]?.execucao, "do-servico", "as variáveis do serviço vão por cima");
  } finally {
    delete process.env.FABRIQUINHA_PI;
  }
});

test("lerUsoDaSessao: lê o Uso de um JSONL comprimido", () => {
  const raiz = join(base, "uso-comprimido-da-sessao");
  const dir = join(raiz, "sessoes", "s-11");
  mkdirSync(dir, { recursive: true });
  const arquivo = join(dir, "2026-10-11T00-00-00-000Z_s-11.jsonl");
  writeFileSync(
    arquivo,
    JSON.stringify({
      type: "message",
      timestamp: "2026-10-11T00:00:00.000Z",
      message: {
        role: "assistant",
        provider: "p",
        model: "m",
        usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0.5 } },
      },
    }),
  );
  comprimirArquivo(arquivo);
  assert.deepEqual(
    harness.lerUsoDaSessao(raiz, "s-11", 0, Infinity).map((linha) => linha.chamadas),
    [1],
  );
});

test("lerUsoDaSessao: o Uso do JSONL da sessão na janela, e nenhum sem o arquivo", () => {
  const raiz = join(base, "uso-da-sessao");
  assert.deepEqual(harness.lerUsoDaSessao(raiz, "s-1", 0, Infinity), []);
  mkdirSync(join(raiz, "sessoes", "s-1"), { recursive: true });
  const mensagem = (timestamp: string) =>
    JSON.stringify({
      type: "message",
      timestamp,
      message: {
        role: "assistant",
        provider: "p",
        model: "m",
        usage: { input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: { total: 0.5 } },
      },
    });
  writeFileSync(
    join(raiz, "sessoes", "s-1", "2026-10-11T00-00-00-000Z_s-1.jsonl"),
    [mensagem("2026-10-11T00:00:00.000Z"), mensagem("2026-10-12T00:00:00.000Z")].join("\n"),
  );
  assert.deepEqual(
    harness.lerUsoDaSessao(raiz, "s-1", Date.parse("2026-10-11T12:00:00.000Z"), Infinity).map((l) => l.chamadas),
    [1],
  );
});

test("compactarConversa: troca o base64 pela referência ao SHA-256, guarda o binário, comprime e mantém a linha incompleta", () => {
  const raiz = join(base, "compactar-conversa");
  const pasta = join(raiz, "sessoes", "s-1");
  mkdirSync(pasta, { recursive: true });
  const arquivo = join(pasta, "2026-10-11T00-00-00-000Z_s-1.jsonl");
  const binario = Buffer.from("conteudo-da-imagem");
  const sha256 = createHash("sha256").update(binario).digest("hex");
  const texto = { type: "text", text: "olá" };
  const imagem = { type: "image", data: binario.toString("base64"), mimeType: "image/png" };
  const linhaSemImagem = JSON.stringify({ type: "message", message: { role: "user", content: [texto] } });
  const linhaComImagem = JSON.stringify({ type: "message", message: { role: "toolResult", content: [texto, imagem] } });
  const linhaIncompleta = '{"type":"message","message":{"role":"assi';
  writeFileSync(arquivo, [linhaSemImagem, "lixo", linhaComImagem, linhaIncompleta].join("\n"));
  const guardadas: { bytes: Buffer; mimeType: string }[] = [];

  const { referencias, bytesLiberados } = harness.compactarConversa(raiz, "s-1", (bytes, mimeType) => {
    guardadas.push({ bytes, mimeType });
    return createHash("sha256").update(bytes).digest("hex");
  });

  assert.deepEqual(guardadas, [{ bytes: binario, mimeType: "image/png" }]);
  assert.deepEqual(referencias, [sha256]);
  assert.ok(bytesLiberados !== 0);
  assert.deepEqual(readdirSync(pasta), ["2026-10-11T00-00-00-000Z_s-1.jsonl.zst"]);
  const linhas = lerTextoTalvezComprimido(arquivo)?.split("\n");
  const referenciada = { ...imagem, data: `fabriquinha-arquivo:${sha256}` };
  assert.deepEqual(linhas, [
    linhaSemImagem,
    "lixo",
    JSON.stringify({ type: "message", message: { role: "toolResult", content: [texto, referenciada] } }),
    linhaIncompleta,
  ]);
  assert.deepEqual(
    harness.compactarConversa(raiz, "s-1", () => assert.fail("já compactada")),
    {
      referencias: [],
      bytesLiberados: 0,
    },
  );
});

test("compactarConversa: sem arquivo não faz nada; mantém a referência que já existe e imagem sem mimeType", () => {
  const raiz = join(base, "compactar-conversa-sem-mime");
  assert.deepEqual(
    harness.compactarConversa(raiz, "s-2", () => assert.fail("sem arquivo")),
    {
      referencias: [],
      bytesLiberados: 0,
    },
  );
  const pasta = join(raiz, "sessoes", "s-2");
  mkdirSync(pasta, { recursive: true });
  const jaGuardada = JSON.stringify({
    type: "image",
    data: `fabriquinha-arquivo:${"a".repeat(64)}`,
    mimeType: "image/png",
  });
  const semMime = JSON.stringify({ type: "image", data: "AAAA" });
  writeFileSync(join(pasta, "2026-10-11T00-00-00-000Z_s-2.jsonl"), [jaGuardada, semMime].join("\n"));
  const { referencias } = harness.compactarConversa(raiz, "s-2", (_bytes, mimeType) => `b${mimeType}`);
  assert.deepEqual(referencias, ["a".repeat(64), "b"]);
});
