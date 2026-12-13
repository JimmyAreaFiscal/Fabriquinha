import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { git, gitComLimite } from "../../../../../shared/infra/processo.ts";
import { ambienteSemCredenciais } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import type { ComandoNoAmbiente } from "../ambiente.ts";
import { hostLocalComPidDoWindows } from "../../../../../../apoio-testes/falsos/host_local_com_pid_do_windows.ts";
import { plataformaDoSistema } from "../../../../../shared/infra/plataforma/plataforma.ts";
import { AmbienteHostLocal } from "./ambiente_host_local.ts";

const base = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-ambiente-")));
after(() => {
  rmSync(base, { recursive: true, force: true, maxRetries: 40, retryDelay: 250 });
});

const ambiente = new AmbienteHostLocal();
const envDoServico = process.env as Record<string, string>;

const FICA_VIVO = "setInterval(() => {}, 1000)";
const PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO = `require('node:child_process').spawn(process.execPath, ['-e', '${FICA_VIVO}'], { stdio: 'inherit' }); ${FICA_VIVO}`;
const PAI_QUE_SAI_COM_UM_FILHO_FORA_DO_GRUPO_QUE_SEGURA_O_STDOUT = `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 3000)'], { stdio: 'inherit', detached: true }).unref()`;
const PAI_QUE_SAI_COM_UM_FILHO_QUE_SEGURA_O_STDOUT = `require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'inherit' }).unref()`;

function comandoNode(script: string, resto: Partial<ComandoNoAmbiente> = {}): ComandoNoAmbiente {
  return { programa: process.execPath, argumentos: ["-e", script], cwd: base, env: envDoServico, ...resto };
}

function comandoNoShell(linha: string, resto: Partial<ComandoNoAmbiente> = {}): ComandoNoAmbiente {
  return { programa: linha, argumentos: [], cwd: base, env: envDoServico, noShell: true, ultimosBytes: 1024, ...resto };
}

const nodeNoShell = (script: string): string => `node -e "${script}"`;

const normalizarQuebras = (texto: string): string => texto.replaceAll("\r\n", "\n");

const ORDEM_ENTRE_STDOUT_E_STDERR_GARANTIDA = process.platform !== "win32";

const ULTIMOS_DEZ_BYTES_ESPERADOS = process.platform === "win32" ? /^é{3,4}a$/ : /^ééééa$/;

const linhasComOrdemSoOndeGarantida = (texto: string): string[] => {
  const linhas = normalizarQuebras(texto).split("\n");
  return ORDEM_ENTRE_STDOUT_E_STDERR_GARANTIDA ? linhas : linhas.sort();
};

function semDuracao<T extends { duracaoMs: number }>(saida: T): Omit<T, "duracaoMs"> {
  const { duracaoMs, ...resto } = saida;
  assert.ok(Number.isInteger(duracaoMs) && duracaoMs >= 0);
  return resto;
}

test("o host local se identifica, mantém os caminhos do host, herda as variáveis do serviço, escreve no .git e morre com o serviço", () => {
  assert.equal(ambiente.id, "host_local");
  assert.deepEqual(
    [ambiente.isolaAsVariaveisDoServico, ambiente.escreveEmTodoOGitDoClone, ambiente.processosMorremComOServico],
    [false, true, true],
  );
  assert.equal(ambiente.caminhoNoAmbiente("/a/b"), "/a/b");
  assert.doesNotThrow(() => {
    ambiente.abrigarProcesso();
  });
});

test("roda no cwd pedido e devolve código, stdout e stderr", async () => {
  const saida = await ambiente.executar(
    comandoNode("console.log(process.cwd()); console.error('erro'); process.exitCode = 3"),
  );
  assert.deepEqual(semDuracao(saida), { codigo: 3, saida: `${base}\n`, erro: "erro\n", limiteEstourado: false });
});

test("passado o limite, mata a árvore inteira, não só o processo lançado", async () => {
  const inicio = Date.now();
  const saida = await ambiente.executar(comandoNode(PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO, { limiteMs: 1500 }));
  assert.equal(saida.limiteEstourado, true);
  assert.equal(saida.codigo, null);
  assert.ok(Date.now() - inicio < 10_000);
});

const NETO_ORFAO_NAO_SEGURA_O_STDOUT_NO_WINDOWS =
  process.platform === "win32" &&
  "no Windows o close não espera o neto órfão, e o taskkill /T não alcança neto cujo pai já morreu (aceito na demanda)";

test(
  "o limite vale também para o filho que segura o stdout depois que o pai saiu",
  { skip: NETO_ORFAO_NAO_SEGURA_O_STDOUT_NO_WINDOWS },
  async () => {
    const inicio = Date.now();
    const saida = await ambiente.executar(
      comandoNode(PAI_QUE_SAI_COM_UM_FILHO_QUE_SEGURA_O_STDOUT, { limiteMs: 1500 }),
    );
    assert.equal(saida.limiteEstourado, true);
    assert.equal(saida.codigo, 0);
    assert.ok(Date.now() - inicio < 10_000);
  },
);

test(
  "filho fora do grupo (setsid) não derruba o limite: o kill sem alvo é ignorado e o close vem quando ele sai",
  { skip: process.platform === "win32" },
  async () => {
    const saida = await ambiente.executar(
      comandoNode(PAI_QUE_SAI_COM_UM_FILHO_FORA_DO_GRUPO_QUE_SEGURA_O_STDOUT, { limiteMs: 1500 }),
    );
    assert.equal(saida.limiteEstourado, true);
    assert.equal(saida.codigo, 0);
  },
);

test("com `ultimosBytes`, guarda só o fim de cada saída", async () => {
  const saida = await ambiente.executar(
    comandoNode("process.stdout.write('0'.repeat(49) + '7'); process.stderr.write('0'.repeat(49) + '8')", {
      ultimosBytes: 10,
    }),
  );
  assert.equal(saida.saida.slice(-10), "0000000007");
  assert.ok(saida.saida.length <= 20);
  assert.ok(saida.erro.endsWith("8") && saida.erro.length <= 20);
});

test("noShell: shell da plataforma no cwd, stdout e stderr intercalados na saída (em ordem onde ela é garantida), código e duração", async () => {
  const r = await ambiente.executar(
    comandoNoShell(
      nodeNoShell("console.log(process.cwd()); console.error('erro'); console.log(1 + 1); process.exitCode = 3"),
    ),
  );
  const { saida, ...resto } = semDuracao(r);
  assert.deepEqual(resto, { codigo: 3, erro: "", limiteEstourado: false });
  assert.deepEqual(linhasComOrdemSoOndeGarantida(saida), linhasComOrdemSoOndeGarantida(`${base}\nerro\n2\n`));
});

test("noShell: comando não encontrado vai para a saída com o nome dele", async () => {
  const r = await ambiente.executar(comandoNoShell("comando-que-nao-existe-na-fabriquinha"));
  assert.notEqual(r.codigo, 0);
  if (process.platform === "win32") {
    assert.match(r.saida, /comando-que-nao-existe-na-fabriquinha/);
  } else {
    assert.equal(r.codigo, 127);
    assert.match(r.saida, /comando-que-nao-existe-na-fabriquinha: (command )?not found/);
  }
});

test("noShell: passado o limite, o código é null e estourou", async () => {
  const r = await ambiente.executar(
    comandoNoShell(nodeNoShell(`console.log('antes'); ${FICA_VIVO}`), { limiteMs: 5000 }),
  );
  const { saida, ...resto } = semDuracao(r);
  assert.deepEqual(resto, { codigo: null, erro: "", limiteEstourado: true });
  if (process.platform === "win32") {
    assert.match(saida, /antes/);
  } else {
    assert.equal(saida, "antes\n");
  }
  assert.ok(r.duracaoMs >= 5000 && r.duracaoMs < 15_000);
});

test("noShell: guarda os últimos `ultimosBytes` bytes, sem cortar caractere nem levar byte nulo", async () => {
  const bytesComNulo = "process.stdout.write(Buffer.from([120, 0, 121]))";
  const r = await ambiente.executar(
    comandoNoShell(nodeNoShell(`${bytesComNulo}; process.stdout.write('\\u00e9'.repeat(6) + 'a')`), {
      ultimosBytes: 10,
    }),
  );
  assert.match(normalizarQuebras(r.saida).trimEnd(), ULTIMOS_DEZ_BYTES_ESPERADOS);
  const curto = await ambiente.executar(comandoNoShell(nodeNoShell(bytesComNulo)));
  assert.equal(curto.saida.trimEnd(), "x\uFFFDy");
});

test("noShell: erro de sintaxe, que impede o shell de rodar a linha, também vai para a saída", async () => {
  for (const linha of ["npm test (", 'echo "sem fim', "true &&"]) {
    const r = await ambiente.executar(comandoNoShell(linha));
    assert.notEqual(r.codigo, 0, linha);
    if (process.platform === "win32") {
      assert.match(r.saida, /\S/, linha);
    } else {
      assert.equal(r.codigo, 2, linha);
      assert.match(r.saida, /syntax error/i, linha);
    }
  }
});

test("ambienteSemCredenciais tira os tokens e aponta gh e az para a pasta vazia; o env chega ao comando", async () => {
  const comTokens = {
    PATH: "/bin",
    GH_TOKEN: "1",
    GITHUB_TOKEN: "2",
    GH_ENTERPRISE_TOKEN: "3",
    GITHUB_ENTERPRISE_TOKEN: "4",
    AZURE_DEVOPS_EXT_PAT: "5",
    SYSTEM_ACCESSTOKEN: "6",
    SONAR_TOKEN: "7",
    GH_CONFIG_DIR: "/home/x/.config/gh",
    SEM_VALOR: undefined,
  };
  const env = ambienteSemCredenciais(comTokens, "/vazio");
  assert.deepEqual(env, { PATH: "/bin", GH_CONFIG_DIR: "/vazio", AZURE_CONFIG_DIR: "/vazio" });
  assert.equal(comTokens.GH_TOKEN, "1");
  const envComOQueOShellPrecisaParaRodar = {
    ...env,
    PATH: process.env.PATH ?? "",
    PATHEXT: process.env.PATHEXT ?? "",
    SystemRoot: process.env.SystemRoot ?? "",
  };
  const r = await ambiente.executar(
    comandoNoShell(nodeNoShell("console.log('[' + (process.env.GH_TOKEN ?? '') + '] ' + process.env.GH_CONFIG_DIR)"), {
      env: envComOQueOShellPrecisaParaRodar,
    }),
  );
  assert.equal(normalizarQuebras(r.saida), "[] /vazio\n");
});

test("git tem limite: o git parado é morto e o stderr diz por quê; sem estourar, a saída vem igual", async () => {
  const dir = mkdtempSync(join(base, "git-"));
  const r = await gitComLimite(200, dir, "-c", `alias.dorme=!node -e 'setTimeout(() => {}, 30000)'`, "dorme");
  assert.equal(r.limiteEstourado, true);
  assert.equal(r.codigo, null);
  assert.match(r.erro, /passou do limite de 200 ms e foi morto$/);
  const v = await git(dir, "--version");
  assert.equal(v.limiteEstourado, false);
  assert.match(v.saida, /^git version /);
});

test("git recusa o clone cujo .git tem commondir, que um container forjaria para o git executar a config dele", async () => {
  const dir = mkdtempSync(join(base, "clone-"));
  await git(dir, "init", "-q");
  assert.equal((await git(dir, "status")).codigo, 0);
  writeFileSync(join(dir, ".git", "commondir"), "forjado\n");
  const r = await git(dir, "status");
  assert.notEqual(r.codigo, 0);
  assert.match(r.erro, /commondir existe num clone: recusado/);
});

test("lancar: conversa por stdin e stdout até saiu e devolve o grupo do processo", async () => {
  const processo = ambiente.lancar(
    comandoNode(
      "let t = ''; process.stdin.on('data', (d) => (t += d)).on('end', () => { console.log('eco:' + t.trim()); console.error('aviso'); })",
    ),
  );
  assert.equal(processo.identificador.ambiente_id, "host_local");
  assert.ok(processo.identificador.grupo_processo > 0);
  let saida = "";
  let erro = "";
  processo.stdout.setEncoding("utf8").on("data", (parte: string) => (saida += parte));
  processo.stderr.setEncoding("utf8").on("data", (parte: string) => (erro += parte));
  processo.stdin.end("oi\n");
  assert.equal(await processo.saiu, 0);
  assert.equal(normalizarQuebras(saida), "eco:oi\n");
  assert.equal(normalizarQuebras(erro), "aviso\n");
});

test("lancar: programa que não existe chega a aoFalhar com a orientação de instalar", async () => {
  const processo = ambiente.lancar({
    programa: "programa-que-nao-existe-na-fabriquinha",
    argumentos: [],
    cwd: base,
    env: envDoServico,
  });
  const falha = await new Promise<Error>((resolve) => {
    processo.aoFalhar(resolve);
  });
  assert.ok(falha instanceof ErroDeRegra);
  assert.match(
    falha.message,
    /^não foi possível rodar programa-que-nao-existe-na-fabriquinha: .*ENOENT.* \(instale programa-que-nao-existe-na-fabriquinha ou confira o PATH\)$/,
  );
});

test("lancar: saiuOProcesso resolve quando o pai sai, antes de saiu, que espera o filho soltar o stdout", async () => {
  const processo = ambiente.lancar(comandoNode(PAI_QUE_SAI_COM_UM_FILHO_FORA_DO_GRUPO_QUE_SEGURA_O_STDOUT));
  processo.stdout.resume();
  const primeiro = await Promise.race([
    processo.saiuOProcesso.then(() => "saiuOProcesso"),
    processo.saiu.then(() => "saiu"),
  ]);
  assert.equal(primeiro, "saiuOProcesso");
  assert.equal(await processo.saiu, 0);
});

test("lancar: saiuOProcesso resolve também quando o programa nem chega a rodar", async () => {
  const processo = ambiente.lancar({
    programa: "programa-que-nao-existe-na-fabriquinha",
    argumentos: [],
    cwd: base,
    env: envDoServico,
  });
  processo.aoFalhar(() => undefined);
  await assert.doesNotReject(processo.saiuOProcesso);
});

test("lancar: erro do stdin chega a aoFalhar como veio", async () => {
  const processo = ambiente.lancar(comandoNode(FICA_VIVO));
  const falha = new Promise<Error>((resolve) => {
    processo.aoFalhar(resolve);
  });
  processo.stdin.emit("error", new Error("EPIPE"));
  assert.equal((await falha).message, "EPIPE");
  await ambiente.sinalizar(processo.identificador, "SIGKILL");
  await processo.saiu;
});

test("sinalizar: o sinal chega à árvore inteira do processo lançado", async () => {
  const processo = ambiente.lancar(comandoNode(PAI_QUE_SEGURA_O_STDOUT_COM_UM_FILHO));
  await ambiente.sinalizar(processo.identificador, "SIGKILL");
  const saiu = await processo.saiu;
  if (process.platform === "win32") assert.notEqual(saiu, 0);
  else assert.equal(saiu, null);
});

test("sinalizar: grupo que já acabou é ignorado", async () => {
  await assert.doesNotReject(ambiente.sinalizar({ ambiente_id: "host_local", grupo_processo: 2 ** 22 + 1 }, "SIGTERM"));
});

test("sinalizar onde o identificador sobrevive à saída (POSIX): sinaliza o grupo mesmo de quem não foi lançado ou já saiu", async () => {
  const pidsEncerrados: number[] = [];
  const hostLocalComIdentificadorQueSobrevive = new AmbienteHostLocal({
    ...plataformaDoSistema(),
    identificadorSinalizavelDepoisDeSair: true,
    encerrarArvoreDeProcessos: (pid) => {
      pidsEncerrados.push(pid);
    },
  });
  const processo = hostLocalComIdentificadorQueSobrevive.lancar(comandoNode("process.exitCode = 0"));
  await processo.saiu;
  await processo.saiuOProcesso;
  await hostLocalComIdentificadorQueSobrevive.sinalizar(processo.identificador, "SIGTERM");
  await hostLocalComIdentificadorQueSobrevive.sinalizar({ ambiente_id: "host_local", grupo_processo: 7 }, "SIGKILL");
  assert.deepEqual(pidsEncerrados, [processo.identificador.grupo_processo, 7]);
});

test("sinalizar com a regra de PID do Windows: encerra a árvore do processo lançado que não saiu e nenhuma outra", async () => {
  const { ambiente: hostLocal, pidsEncerrados } = hostLocalComPidDoWindows();
  const processo = hostLocal.lancar(comandoNode(FICA_VIVO));
  await hostLocal.sinalizar({ ambiente_id: "host_local", grupo_processo: 2 ** 22 + 1 }, "SIGKILL");
  assert.deepEqual(pidsEncerrados, []);
  await hostLocal.sinalizar(processo.identificador, "SIGKILL");
  assert.deepEqual(pidsEncerrados, [processo.identificador.grupo_processo]);
  await processo.saiu;
});

test("sinalizar com a regra de PID do Windows: depois que o processo lançado sai, nenhum taskkill vai ao PID dele", async () => {
  const { ambiente: hostLocal, pidsEncerrados } = hostLocalComPidDoWindows();
  const processo = hostLocal.lancar(comandoNode("process.exitCode = 0"));
  await processo.saiu;
  await processo.saiuOProcesso;
  await hostLocal.sinalizar(processo.identificador, "SIGTERM");
  await hostLocal.sinalizar(processo.identificador, "SIGKILL");
  assert.deepEqual(pidsEncerrados, []);
});

test("sinalizar com a regra de PID do Windows: o programa que nem roda não deixa PID a sinalizar", async () => {
  const { ambiente: hostLocal, pidsEncerrados } = hostLocalComPidDoWindows();
  const processo = hostLocal.lancar({
    programa: "programa-que-nao-existe-na-fabriquinha",
    argumentos: [],
    cwd: base,
    env: envDoServico,
  });
  processo.aoFalhar(() => undefined);
  await processo.saiuOProcesso;
  await hostLocal.sinalizar(processo.identificador, "SIGKILL");
  assert.deepEqual(pidsEncerrados, []);
});

test("sinalizar: recusa processo de outro ambiente", async () => {
  await assert.rejects(
    ambiente.sinalizar({ ambiente_id: "container_x", grupo_processo: 1 }, "SIGTERM"),
    /o processo é do ambiente container_x, não do host_local/,
  );
});

test("sandboxCaiu: o host local nunca cai", async () => {
  assert.equal(await new AmbienteHostLocal().sandboxCaiu(), false);
});
