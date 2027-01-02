import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  writeFileSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, test as testeDoNode, type TestContext } from "node:test";
import { esperarCondicaoOuFalhar } from "../../../../../../apoio-testes/espera_de_condicao.ts";
import { instalarSbxFalso, PULAR_SBX_FALSO_NO_WINDOWS } from "../../../../../../apoio-testes/falsos/sbx_falso.ts";
import { grupoEstaVivo } from "../../../../../../apoio-testes/grupo_de_processo.ts";
import type { ComandoNoAmbiente } from "../ambiente.ts";
import { AmbienteMicrovm } from "./ambiente_microvm.ts";
import { pastasDoAmbiente } from "../../../sandboxes/infra/pastas_do_ambiente.ts";

const test = (nome: string, corpo: (t: TestContext) => void | Promise<void>) => {
  void testeDoNode(nome, { skip: PULAR_SBX_FALSO_NO_WINDOWS }, corpo);
};

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-ambiente-microvm-")));
const caminhoOriginal = process.env.PATH;
const dirDoSbxFalso = join(base, "sbx");
const sbx = instalarSbxFalso(dirDoSbxFalso);
const binDoPacote = join(base, "pacote-pi", "bin");
const urlDaApi = "http://host.docker.internal:3000";
const { nome: nomeDaVaga } = sbx.semearSandbox({ nome: "fabt-slot-1" });

const ambienteDaVaga = (id: string, nome_da_vaga: string, levarCredenciais?: () => Promise<void>) =>
  new AmbienteMicrovm({
    id,
    nome_da_vaga,
    bin_do_pacote: binDoPacote,
    raiz: base,
    url_da_api: urlDaApi,
    levarCredenciais,
  });

const ambiente = ambienteDaVaga("amb-1", nomeDaVaga);

after(() => {
  rmSync(base, { recursive: true, force: true });
});

const envDoHost = {
  HOME: "/home/do-usuario-do-host",
  SSH_AUTH_SOCK: join(tmpdir(), "ssh-do-host", "agent.1"),
  GH_TOKEN: "gh-segredo",
  GH_CONFIG_DIR: join(tmpdir(), "vazio"),
  AZURE_DEVOPS_EXT_PAT: "azure-segredo",
  AZURE_OPENAI_API_KEY: "azure-chave",
  SONAR_TOKEN: "sonar-segredo",
  GITHUB_TOKEN: "github-segredo",
  USER: "usuario-do-host",
  PATH: "/usr/bin:/bin",
  FABRIQUINHA_API: "http://127.0.0.1:3000",
  FABRIQUINHA_TOKEN: "token-do-ticket",
  FABRIQUINHA_SAIDA: "/raiz/execucoes/E-1/saida",
  PI_CODING_AGENT_DIR: "/home/do-usuario-do-host/.pi/agent",
  ANTHROPIC_API_KEY: "chave-do-provedor",
};

function comando(programa: string, argumentos: string[], resto: Partial<ComandoNoAmbiente> = {}): ComandoNoAmbiente {
  return { programa, argumentos, cwd: base, env: envDoHost, ...resto };
}

function comandoNoShell(linha: string, resto: Partial<ComandoNoAmbiente> = {}): ComandoNoAmbiente {
  return comando(linha, [], { noShell: true, ultimosBytes: 1024, ...resto });
}

/** Os arquivos de pid que o roteiro gravou na vaga, pela pasta que o sbx falso usa no lugar de /fabriquinha/pids. */
const arquivosDePid = (): string[] => {
  const pasta = join(dirDoSbxFalso, "pids", nomeDaVaga);
  return existsSync(pasta) ? readdirSync(pasta) : [];
};

/**
 * O grupo sinalizado morre logo, mas não no mesmo instante em que o líder sai: o filho órfão do `sh` ainda existe até o
 * init recolhê-lo. Espera até 2 s antes de dizer que ele sobreviveu.
 */
async function grupoMorre(grupo: number): Promise<boolean> {
  const limite = Date.now() + 2000;
  while (grupoEstaVivo(grupo)) {
    if (Date.now() > limite) return false;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return true;
}

async function esperarOArquivoDePid(grupo: number): Promise<number> {
  const arquivo = join(dirDoSbxFalso, "pids", nomeDaVaga, String(grupo));
  await esperarCondicaoOuFalhar(
    () => existsSync(arquivo) && readFileSync(arquivo, "utf8").trim() !== "",
    `o arquivo de pid da vaga em ${arquivo}`,
  );
  return Number(readFileSync(arquivo, "utf8"));
}

function esperarOExecNaVaga(nome: string, trechoDoComando: string): Promise<void> {
  return esperarCondicaoOuFalhar(
    () =>
      sbx
        .registro()
        .some(
          (chamada) => chamada[0] === "exec" && chamada.includes(nome) && chamada.join(" ").includes(trechoDoComando),
        ),
    `o sbx exec com "${trechoDoComando}" na vaga ${nome}`,
  );
}

function simularRelogioEContarSigkills(t: TestContext): () => number {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const kill = t.mock.method(process, "kill");
  return () => kill.mock.calls.filter((chamada) => chamada.arguments[1] === "SIGKILL").length;
}

test("executar: o env da vaga tem só a lista permitida, nada do host", async () => {
  const saida = await ambiente.executar(comando("env", []));
  assert.equal(saida.codigo, 0);
  const variaveis: Record<string, string> = Object.fromEntries(
    saida.saida
      .split("\n")
      .filter(Boolean)
      .map((linha): [string, string] => [linha.split("=")[0] ?? "", linha.split("=").slice(1).join("=")]),
  );
  assert.deepEqual(
    Object.keys(variaveis)
      .filter((nome) => !["PWD", "SHLVL", "_", "NODE_V8_COVERAGE"].includes(nome))
      .sort(),
    [
      "ANTHROPIC_API_KEY",
      "FABRIQUINHA_API",
      "FABRIQUINHA_SAIDA",
      "FABRIQUINHA_TOKEN",
      "HOME",
      "HOSTNAME",
      "PATH",
      "PI_CODING_AGENT_DIR",
    ],
  );
  const homeDaVaga = sbx.homeDoSandbox(nomeDaVaga);
  assert.equal(variaveis.HOME, homeDaVaga);
  assert.equal(variaveis.FABRIQUINHA_API, urlDaApi);
  assert.equal(variaveis.PI_CODING_AGENT_DIR, join(homeDaVaga, ".pi", "agent"));
  assert.equal(variaveis.FABRIQUINHA_TOKEN, "token-do-ticket");
  assert.equal(variaveis.ANTHROPIC_API_KEY, "chave-do-provedor");
  assert.ok(String(variaveis.PATH).startsWith(`${binDoPacote}:`));
  assert.ok(!String(variaveis.PATH).startsWith(`${binDoPacote}:/usr/bin:/bin`));
  for (const segredo of [
    "gh-segredo",
    "azure-segredo",
    "azure-chave",
    "sonar-segredo",
    "github-segredo",
    "ssh-do-host",
  ])
    assert.ok(!saida.saida.includes(segredo), segredo);
});

test("executar: as variáveis do .env do projeto entram no env, sem sobrepor as da Fabriquinha, e o resto do host continua fora", async () => {
  const raizGit = join(base, "clone");
  mkdirSync(raizGit, { recursive: true });
  writeFileSync(
    join(raizGit, ".env"),
    'DATABASE_URL=postgres://localhost/loja\n# comentário\nCOM_ASPAS="a b"\nFABRIQUINHA_TOKEN=do-env\nGH_TOKEN=gh-do-env\nGITHUB_TOKEN=github-do-env\nSONAR_TOKEN=sonar-do-env\n',
  );
  ambiente.levarEnvDoProjeto(raizGit);
  const saida = await ambiente.executar(comando("env", []));
  assert.match(saida.saida, /^DATABASE_URL=postgres:\/\/localhost\/loja$/m);
  assert.match(saida.saida, /^COM_ASPAS=a b$/m);
  assert.match(saida.saida, /^FABRIQUINHA_TOKEN=token-do-ticket$/m);
  assert.ok(!saida.saida.includes("sonar-segredo"));
  assert.ok(!saida.saida.includes("ssh-do-host"));
  assert.doesNotMatch(saida.saida, /gh-do-env|github-do-env|sonar-do-env/);
  writeFileSync(join(raizGit, ".env"), 'COM_QUEBRA="a\nSONAR_TOKEN=x"\n');
  ambiente.levarEnvDoProjeto(raizGit);
  await assert.rejects(ambiente.executar(comando("true", [])), /quebra de linha/);
  writeFileSync(
    join(raizGit, ".env"),
    "GH_PAT=ghp_0123456789abcdefghijklmnopqrstuvwxyz\nSONAR_HOST_URL=http://sonar\nAZURE_DEVOPS_PAT=az\nGITHUB_PAT=github_pat_0123456789abcdefghijklmn\nVARIAVEL_COMUM=fica\n",
  );
  ambiente.levarEnvDoProjeto(raizGit);
  const saidaSemCredenciais = (await ambiente.executar(comando("env", []))).saida;
  assert.doesNotMatch(saidaSemCredenciais, /^(GH_PAT|SONAR_HOST_URL|AZURE_DEVOPS_PAT|GITHUB_PAT)=/m);
  assert.match(saidaSemCredenciais, /^VARIAVEL_COMUM=fica$/m);
  rmSync(join(raizGit, ".env"));
  ambiente.levarEnvDoProjeto(raizGit);
  assert.doesNotMatch((await ambiente.executar(comando("env", []))).saida, /DATABASE_URL|COM_ASPAS/);
});

test("executar: o NODE_USE_ENV_PROXY que o sbx põe na vaga não chega ao comando", async () => {
  const saida = await ambiente.executar(comando("sh", ["-c", 'echo "${NODE_USE_ENV_PROXY-ausente}"']));
  assert.equal(saida.saida, "ausente\n");
});

test("executar: o sbx exec leva -w, --env-file e a vaga, e o env-file some depois", async () => {
  await ambiente.executar(comando("true", []));
  const [exec] = sbx
    .registro()
    .filter(([comandoDoSbx, ...resto]) => comandoDoSbx === "exec" && String(resto.at(-1)).endsWith("exec 'true'"))
    .slice(-1);
  assert.ok(exec);
  const indiceDoEnvFile = exec.indexOf("--env-file");
  assert.deepEqual(exec.slice(0, 3), ["exec", "-w", base]);
  assert.equal(exec[indiceDoEnvFile + 2], nomeDaVaga);
  assert.ok(!existsSync(String(exec[indiceDoEnvFile + 1])));
  assert.ok(!exec.includes("-i"));
  assert.match(
    String(exec.at(-1)),
    /^mkdir -p \/fabriquinha\/pids; echo \$\$ > \/fabriquinha\/pids\/\d+; export PATH=/,
  );
  assert.match(String(exec.at(-1)), /; exec 'true'$/);
});

test("executar: devolve o código, o stdout e o stderr do programa", async () => {
  const saida = await ambiente.executar(comando("sh", ["-c", "echo ola; echo aviso >&2; exit 3"]));
  assert.deepEqual(
    { ...saida, duracaoMs: undefined },
    {
      codigo: 3,
      saida: "ola\n",
      erro: "aviso\n",
      limiteEstourado: false,
      duracaoMs: undefined,
    },
  );
  assert.ok(saida.duracaoMs >= 0);
});

test("executar: argumento com aspas e espaços chega inteiro ao programa", async () => {
  const saida = await ambiente.executar(comando("printf", ["%s|", "a 'b' $HOME", 'c"d']));
  assert.equal(saida.saida, "a 'b' $HOME|c\"d|");
});

test("executar no shell: stderr e stdout juntos, sem byte nulo, e o cwd vale", async () => {
  const dir = join(base, "pasta");
  mkdirSync(dir);
  const saida = await ambiente.executar(comandoNoShell("pwd; echo erro >&2; printf 'a\\0b'; exit 2", { cwd: dir }));
  assert.deepEqual(
    { ...saida, duracaoMs: undefined },
    {
      codigo: 2,
      saida: `${dir}\nerro\na\uFFFDb`,
      erro: "",
      limiteEstourado: false,
      duracaoMs: undefined,
    },
  );
});

test("executar: no limite o grupo inteiro morre dentro da vaga e o código é null", async () => {
  const antes = new Set(arquivosDePid());
  const saida = await ambiente.executar(comandoNoShell("sleep 30 & sleep 31", { limiteMs: 300 }));
  assert.deepEqual([saida.codigo, saida.limiteEstourado], [null, true]);
  const [novo] = arquivosDePid().filter((arquivo) => !antes.has(arquivo));
  assert.ok(novo);
  const grupo = Number(readFileSync(join(dirDoSbxFalso, "pids", nomeDaVaga, novo), "utf8"));
  assert.equal(await grupoMorre(grupo), true);
});

test("executar: dentro do limite, o relógio não dispara", async () => {
  const saida = await ambiente.executar(comando("true", [], { limiteMs: 60_000 }));
  assert.deepEqual([saida.codigo, saida.limiteEstourado], [0, false]);
});

test("executar: variável permitida com quebra de linha não cabe no env-file e é recusada", async () => {
  await assert.rejects(
    ambiente.executar(comando("true", [], { env: { ...envDoHost, FABRIQUINHA_TOKEN: "a\nSONAR_TOKEN=x" } })),
    /quebra de linha/,
  );
});

test("executar: vaga que não existe devolve a falha do sbx exec", async () => {
  const saida = await ambienteDaVaga("amb-2", "inexistente").executar(comando("true", []));
  assert.equal(saida.codigo, 125);
  assert.match(saida.erro, /sandbox 'inexistente' not found/);
});

test("lancar: -i, stdin e stdout do sbx exec são os do programa, e o identificador é do ambiente", async () => {
  const processo = ambiente.lancar(comando("sh", ["-c", "read linha; echo eco:$linha; echo aviso >&2"]));
  assert.equal(processo.identificador.ambiente_id, "amb-1");
  assert.ok(Number.isInteger(processo.identificador.grupo_processo));
  let saida = "";
  let erro = "";
  processo.stdout.setEncoding("utf8").on("data", (parte: string) => (saida += parte));
  processo.stderr.setEncoding("utf8").on("data", (parte: string) => (erro += parte));
  processo.stdin.write("oi\n");
  assert.equal(await processo.saiu, 0);
  assert.deepEqual([saida, erro], ["eco:oi\n", "aviso\n"]);
  const exec = sbx.registro().find(([comandoDoSbx, opcao]) => comandoDoSbx === "exec" && opcao === "-i");
  assert.ok(exec);
  assert.ok(!existsSync(String(exec[exec.indexOf("--env-file") + 1])));
});

test("lancar: saiuOProcesso resolve quando o processo sai", async () => {
  const processo = ambiente.lancar(comando("true", []));
  await processo.saiuOProcesso;
  assert.equal(await processo.saiu, 0);
});

test("lancar: falha do stdin e do sbx chegam a aoFalhar", async () => {
  const processo = ambiente.lancar(comando("true", []));
  const falhaDoStdin = new Promise<Error>((resolve) => {
    processo.aoFalhar(resolve);
  });
  processo.stdin.emit("error", new Error("EPIPE"));
  assert.equal((await falhaDoStdin).message, "EPIPE");
  await processo.saiu;
  process.env.PATH = "/nao-existe";
  try {
    const semSbx = ambiente.lancar(comando("true", []));
    const falha = await new Promise<Error>((resolve) => {
      semSbx.aoFalhar(resolve);
    });
    assert.match(falha.message, /ENOENT/);
  } finally {
    process.env.PATH = `${join(dirDoSbxFalso, "bin")}${delimiter}${caminhoOriginal ?? ""}`;
  }
});

test("sinalizar: o sinal chega ao grupo inteiro do processo, dentro da vaga", async () => {
  const processo = ambiente.lancar(comando("sh", ["-c", "sleep 30 & sleep 31"]));
  const grupo = await esperarOArquivoDePid(processo.identificador.grupo_processo);
  assert.equal(grupoEstaVivo(grupo), true);
  await ambiente.sinalizar(processo.identificador, "SIGKILL");
  assert.equal(await processo.saiu, 137);
  assert.equal(await grupoMorre(grupo), true);
  const exec = sbx
    .registro()
    .find(([comandoDoSbx, , , , roteiro]) => comandoDoSbx === "exec" && String(roteiro).includes("kill -KILL"));
  assert.ok(exec);
  assert.deepEqual(exec.slice(0, 4), ["exec", nomeDaVaga, "sh", "-c"]);
  assert.match(String(exec[4]), /^kill -KILL -"\$\(cat \/fabriquinha\/pids\/\d+ 2>\/dev\/null\)" 2>\/dev\/null$/);
});

test("sinalizar: o SIGTERM também alcança o grupo pelo sbx exec e o programa sai por ele", async () => {
  const processo = ambiente.lancar(comando("sleep", ["30"]));
  const grupo = await esperarOArquivoDePid(processo.identificador.grupo_processo);
  await ambiente.sinalizar(processo.identificador, "SIGTERM");
  assert.equal(await processo.saiu, 143);
  assert.equal(await grupoMorre(grupo), true);
  assert.ok(
    sbx
      .registro()
      .some(([comandoDoSbx, , , , roteiro]) => comandoDoSbx === "exec" && String(roteiro).startsWith("kill -TERM -")),
  );
});

test("sinalizar: grupo que já acabou ou que nunca existiu é ignorado", async () => {
  await assert.doesNotReject(ambiente.sinalizar({ ambiente_id: "amb-1", grupo_processo: 2 ** 30 }, "SIGTERM"));
});

test("sinalizar: processo de outro ambiente é recusado com orientação", async () => {
  await assert.rejects(
    ambiente.sinalizar({ ambiente_id: "host_local", grupo_processo: 1 }, "SIGTERM"),
    /é do ambiente host_local, não do amb-1.*sinalize pelo ambiente que lançou/s,
  );
});

test("sandboxCaiu: só a vaga rodando e com o sbx respondendo está de pé, e a parada não é religada", async () => {
  const { nome } = sbx.semearSandbox({ nome: "fabt-slot-2" });
  const daVaga = ambienteDaVaga("amb-2", nome);
  assert.equal(await daVaga.sandboxCaiu(), false);
  sbx.pararSbx();
  try {
    assert.equal(await daVaga.sandboxCaiu(), true);
  } finally {
    sbx.religarSbx();
  }
  sbx.pararSandbox(nome);
  assert.equal(await daVaga.sandboxCaiu(), true);
  assert.equal(sbx.sandboxes().find((vaga) => vaga.nome === nome)?.estado, "stopped");
  const pathComSbx = process.env.PATH;
  process.env.PATH = "/inexistente";
  try {
    assert.equal(await daVaga.sandboxCaiu(), true);
  } finally {
    process.env.PATH = pathComSbx;
  }
  assert.equal(await ambienteDaVaga("amb-3", "sumido").sandboxCaiu(), true);
});

test("sandboxCaiu: vaga rodando que não responde ao sbx exec caiu aos 30 s, não antes", async (t) => {
  const { nome } = sbx.semearSandbox({ nome: "fabt-slot-4" });
  sbx.travarSandbox(nome);
  const contarSigkills = simularRelogioEContarSigkills(t);
  const caiu = ambienteDaVaga("amb-4", nome).sandboxCaiu();
  try {
    await esperarOExecNaVaga(nome, "true");
    t.mock.timers.tick(29_999);
    assert.equal(contarSigkills(), 0, "a vaga foi dada como caída antes de 30 s");
    assert.equal(await Promise.race([caiu, Promise.resolve("pendente")]), "pendente");
    t.mock.timers.tick(1);
    assert.equal(contarSigkills(), 1, "o sbx exec sem resposta não foi encerrado aos 30 s");
    assert.equal(await caiu, true);
  } finally {
    t.mock.timers.tick(120_000);
  }
});

test("executar: comando que não volta nem com o kill sai em limiteMs mais 30 s, com limiteEstourado", async (t) => {
  const { nome } = sbx.semearSandbox({ nome: "fabt-slot-5" });
  sbx.travarSandbox(nome);
  const contarSigkills = simularRelogioEContarSigkills(t);
  const execucao = ambienteDaVaga("amb-5", nome).executar(comandoNoShell("npm run check", { limiteMs: 300 }));
  try {
    await esperarOExecNaVaga(nome, "npm run check");
    t.mock.timers.tick(300);
    await esperarOExecNaVaga(nome, "kill -KILL");
    t.mock.timers.tick(29_999);
    assert.equal(contarSigkills(), 0, "o comando foi encerrado antes do limite dele mais 30 s");
    assert.equal(await Promise.race([execucao, Promise.resolve("pendente")]), "pendente");
    t.mock.timers.tick(1);
    assert.equal(contarSigkills(), 2, "o comando e o kill sem resposta não foram encerrados no limite");
    const saida = await execucao;
    assert.deepEqual([saida.codigo, saida.limiteEstourado], [null, true]);
  } finally {
    t.mock.timers.tick(120_000);
  }
});

test("o caminho no ambiente é o do host (mesmos caminhos nas montagens)", () => {
  assert.equal(ambiente.caminhoNoAmbiente("/a/b"), "/a/b");
  assert.equal(ambiente.id, "amb-1");
});

test("a vaga isola as variáveis do serviço, não escreve em todo o .git do clone e o processo sobrevive ao serviço", () => {
  assert.deepEqual(
    [ambiente.isolaAsVariaveisDoServico, ambiente.escreveEmTodoOGitDoClone, ambiente.processosMorremComOServico],
    [true, false, false],
  );
});

test("abrigarProcesso: a pasta do processo e a da sessão vão para as pastas da vaga, e o caminho do host aponta para elas", () => {
  const pastaDaExecucao = join(base, "execucoes", "E-7");
  mkdirSync(join(pastaDaExecucao, "saida"), { recursive: true });
  ambiente.abrigarProcesso(pastaDaExecucao, "sessao-7");
  const { execucoes, sessoes } = pastasDoAmbiente(base, "amb-1");
  assert.ok(existsSync(join(execucoes, "E-7", "saida")), "a execução está na pasta da vaga");
  assert.equal(realpathSync(pastaDaExecucao), join(execucoes, "E-7"));
  assert.equal(realpathSync(join(base, "sessoes", "sessao-7")), join(sessoes, "sessao-7"));
});

test("executar leva à vaga a credencial que mudou no host antes do comando, e a falha da cópia é a do comando", async () => {
  const ordem: string[] = [];
  const comCredenciais = ambienteDaVaga("amb-1", nomeDaVaga, () => {
    ordem.push("credenciais");
    return Promise.resolve();
  });
  const saida = await comCredenciais.executar(comandoNoShell("echo comando"));
  ordem.push(saida.saida.trim());
  assert.deepEqual(ordem, ["credenciais", "comando"]);
  const semSbx = ambienteDaVaga("amb-1", nomeDaVaga, () => Promise.reject(new Error("sbx fora do ar")));
  await assert.rejects(semSbx.executar(comandoNoShell("echo nunca")), /sbx fora do ar/);
});
