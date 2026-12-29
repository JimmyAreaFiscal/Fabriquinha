import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import { after, test as testeDoNode, type TestContext } from "node:test";
import { instalarSbxFalso, PULAR_SBX_FALSO_NO_WINDOWS } from "../../../../../apoio-testes/falsos/sbx_falso.ts";
import { plataformaDoSistema } from "../../../../shared/infra/plataforma/plataforma.ts";
import { pastasDoAmbiente } from "./pastas_do_ambiente.ts";
import { PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { GeradorDeAmbientes } from "./gerador_de_ambientes.ts";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";

const base = mkdtempSync(join(tmpdir(), "fabriquinha-gerador-"));
const caminhoOriginal = process.env.PATH;
const sbx = instalarSbxFalso(join(base, "sbx"));
const PATH_COM_O_SBX_FALSO = () => `${join(base, "sbx", "bin")}${delimiter}${caminhoOriginal ?? ""}`;
const test = (nome: string, corpo: (t: TestContext) => void | Promise<void>) => {
  void testeDoNode(nome, { skip: PULAR_SBX_FALSO_NO_WINDOWS }, corpo);
};

/** Instala em `pasta` um programa falso `nome`, escrito em node, que o sistema lança pelo PATH como qualquer executável. */
function instalarProgramaFalso(pasta: string, nome: string, scriptEmNode: string): void {
  const caminho = join(pasta, nome);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(caminho, `#!/usr/bin/env node\n${scriptEmNode}\n`);
  plataformaDoSistema().gravarLancadoresDoCliDoAgente(caminho);
}

/** Roda `corpo` com os programas falsos de `pasta` à frente do PATH. */
async function comProgramasFalsos(pasta: string, corpo: () => Promise<void>): Promise<void> {
  process.env.PATH = `${pasta}${delimiter}${PATH_COM_O_SBX_FALSO()}`;
  try {
    await corpo();
  } finally {
    process.env.PATH = PATH_COM_O_SBX_FALSO();
  }
}

let ultimoSlot = 100;
const proximoSlot = () => ++ultimoSlot;
const limites = { memoria_maxima_mb: 512, cpus: 2, destinos_de_rede: ["api.anthropic.com:443"] };
const PORTA_DA_API = 4999;
const INSTANCIA = "fab-3f9a";
const pastaDosKits = join(base, "kits");
const gerador = new GeradorDeAmbientes(INSTANCIA, pastaDosKits);
const kitDeDependencias = join(base, "kit-de-dependencias");
mkdirSync(kitDeDependencias);
writeFileSync(join(kitDeDependencias, "kit.yaml"), "kind: mixin\n");

after(() => {
  rmSync(base, { recursive: true, force: true });
});

const criarNoProximoSlot = (
  ...opcionais: [Parameters<typeof gerador.criar>[4]?, Parameters<typeof gerador.criar>[5]?]
) => gerador.criar(kitDeDependencias, limites, PORTA_DA_API, proximoSlot(), ...opcionais);

const sandbox = (nome: string) => sbx.sandboxes().find((criado) => criado.nome === nome);

test("garantirImagem devolve a pasta do Kit de dependências dentro da pasta dos Kits", async () => {
  const kit = await gerador.garantirImagem({
    nome: "sem-dependencias",
    raiz_git: base,
    branch_base: "main",
    arquivos_de_dependencias: [],
  });
  assert.equal(dirname(kit), pastaDosKits);
  assert.ok(existsSync(join(kit, "kit.yaml")));
});

test("criar sobe a vaga <instância>-slot-<n> com CPUs, memória e os três Kits, sem o agente shell do registro, e o ambiente volta com o nome e o slot", async () => {
  const antes = sbx.registro().length;
  const criado = await gerador.criar(kitDeDependencias, limites, PORTA_DA_API, 7);
  assert.deepEqual(criado, { id: criado.id, nome_da_vaga: "fab-3f9a-slot-7", slot: 7 });
  const [criacao, limpeza] = sbx.registro().slice(antes);
  const kitDaImagemBase = criacao?.[8] ?? "";
  const kitDaVaga = criacao?.at(-1) ?? "";
  assert.match(readFileSync(join(kitDaImagemBase, "kit.yaml"), "utf8"), /^kind: workload$/m);
  assert.deepEqual(criacao, [
    "--no-input",
    "create",
    "--name",
    "fab-3f9a-slot-7",
    "--cpus",
    "2",
    "--memory",
    "512m",
    kitDaImagemBase,
    "--kit",
    kitDeDependencias,
    "--kit",
    kitDaVaga,
  ]);
  const descritor = readFileSync(join(kitDaVaga, "kit.yaml"), "utf8");
  assert.ok(descritor.includes('"localhost:4999"') && descritor.includes('"api.anthropic.com:443"'), descritor);
  assert.equal(sbx.registro().length, antes + 2);
  assert.deepEqual(limpeza?.slice(0, -1), ["exec", "-u", "0", "fab-3f9a-slot-7", "sh", "-c"]);
  const roteiro = limpeza.at(-1) ?? "";
  assert.match(roteiro, /docker rm --force \$ids/);
  assert.match(roteiro, /docker volume prune --all --force/);
  assert.match(roteiro, /docker network prune --force/);
  assert.doesNotMatch(roteiro, /rmi|image (rm|prune)|system|builder prune/);
});

const DOCKER_FALSO_COM_CACHE_DE_TRES_IMAGENS = `docker() {
  case "$1 $2" in
    "buildx du") printf 'Description:  %s\\n' \\
      'pulled from docker.io/library/alpine:3.21@sha256:a1' \\
      'pulled from docker.io/library/python:3.12-slim@sha256:b2' \\
      'pulled from registro:5000/sem-tag@sha256:c3' \\
      '[2/3] RUN echo ok' \\
      'pulled from docker.io/library/redis:7@sha256:d4' ;;
    "image inspect") [ "$3" = docker.io/library/python:3.12-slim ] ;;
    "build --quiet") read -r receita; echo "$4 <- $receita" >&2; return 1 ;;
  esac
}
`;

test("eliminar marca, pelo digest do cache de build, cada imagem de FROM sem tag no Docker interno, antes de remover a vaga", async () => {
  const criado = await gerador.criar(kitDeDependencias, limites, PORTA_DA_API, 6);
  const antes = sbx.registro().length;
  await gerador.eliminar(criado);
  const [marcacao, remocao] = sbx.registro().slice(antes);
  assert.deepEqual(marcacao?.slice(0, -1), ["exec", "-u", "0", "fab-3f9a-slot-6", "sh", "-c"]);
  assert.deepEqual(remocao, ["rm", "--force", "fab-3f9a-slot-6"]);
  const roteiro = marcacao.at(-1) ?? "";
  const execucao = spawnSync("sh", ["-c", DOCKER_FALSO_COM_CACHE_DE_TRES_IMAGENS + roteiro], { encoding: "utf8" });
  assert.equal(execucao.status, 0, execucao.stderr);
  assert.deepEqual(execucao.stderr.trim().split("\n"), [
    "docker.io/library/alpine:3.21 <- FROM docker.io/library/alpine:3.21@sha256:a1",
    "docker.io/library/redis:7 <- FROM docker.io/library/redis:7@sha256:d4",
  ]);
});

test("criar elimina a vaga quando a limpeza do Docker interno falha", async (t) => {
  sbx.falharComando("exec", "Cannot connect to the Docker daemon");
  t.after(() => {
    rmSync(join(base, "sbx", "falhas", "exec"));
  });
  await assert.rejects(
    gerador.criar(kitDeDependencias, limites, PORTA_DA_API, 8),
    /sbx exec falhou: Cannot connect to the Docker daemon/,
  );
  assert.equal(sandbox("fab-3f9a-slot-8"), undefined);
});

test("criar com o nome do slot já tomado no sbx falha por nome repetido e orienta conferir o sbx e o login", async () => {
  sbx.semearSandbox({ nome: "fab-3f9a-slot-9" });
  await assert.rejects(
    gerador.criar(kitDeDependencias, limites, PORTA_DA_API, 9),
    /sbx create falhou: .*already exists.*sbx login/s,
  );
});

const RELATOS_DE_REGISTRO_INACESSIVEL = {
  "a cota de imagens estourada":
    "error: resolve kits: ERROR: failed to solve: failed to copy: httpReadSeeker: unexpected status 429 Too Many Requests: toomanyrequests: You have reached your unauthenticated pull rate limit.",
  "o manifesto que não se lê": "error: resolve kits: fetch manifest: connection reset by peer",
  "o registro fora da rede":
    'error: resolve kits: ERROR: failed to solve: failed to resolve source metadata for docker.io/docker/sandbox-kit:3: failed to do request: Head "https://registry-1.docker.io": connect: connection refused',
};

for (const [caso, relato] of Object.entries(RELATOS_DE_REGISTRO_INACESSIVEL))
  test(`criar com ${caso} é falha externa que manda esperar, sem pedir login, e a causa sobrevive ao corte do motivo`, async (t) => {
    const logDoBuild = "#1 [internal] load build definition\n".repeat(100);
    sbx.falharComando("create", `${logDoBuild}${relato}`);
    t.after(() => {
      rmSync(join(base, "sbx", "falhas", "create"));
    });
    await assert.rejects(criarNoProximoSlot(), (erro) => {
      assert.ok(erro instanceof ErroExterno);
      assert.ok(erro.message.length < 2000, String(erro.message.length));
      assert.ok(erro.message.includes(relato), erro.message);
      assert.match(erro.message, /espere a cota ou a rede voltar, sem refazer o login/);
      assert.doesNotMatch(erro.message, /sbx login/);
      return true;
    });
  });

test("criar monta exatamente a pasta das worktrees, o .git, as pastas próprias de sessão e de execução, o pacote e o harness (ro)", async () => {
  const raiz = join(base, "fabriquinha-raiz");
  const raizGit = join(base, "repo");
  const pastaDasWorktreesDoProjeto = join(raiz, "worktrees", "projeto");
  const pacote = join(base, "pacote-pi");
  const harness = {
    comando: "pi",
    executavel: join(base, "pi-do-host", "dist", "cli.js"),
    raiz: join(base, "pi-do-host"),
  };
  const antes = sbx.registro().length;
  const criado = await criarNoProximoSlot({ pastaDasWorktreesDoProjeto, raiz_git: raizGit, raiz, pacote, harness });
  const { sessoes, execucoes } = pastasDoAmbiente(raiz, criado.id);
  const gitDoClone = join(raizGit, ".git");
  assert.deepEqual(sandbox(criado.nome_da_vaga)?.montagens, [
    pastaDasWorktreesDoProjeto,
    `${gitDoClone}:ro`,
    join(gitDoClone, "objects"),
    join(gitDoClone, "refs"),
    join(gitDoClone, "logs"),
    join(gitDoClone, PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA),
    `${sessoes}:${join(raiz, "sessoes")}`,
    `${execucoes}:${join(raiz, "execucoes")}`,
    `${pacote}:ro`,
    `${harness.raiz}:ro`,
  ]);
  assert.deepEqual(sbx.registro().slice(antes).at(-1), [
    "exec",
    "-u",
    "0",
    criado.nome_da_vaga,
    "sh",
    "-c",
    `ln -sf '${harness.executavel}' /usr/local/bin/pi`,
  ]);
  assert.deepEqual([readdirSync(sessoes), readdirSync(execucoes)], [[], []]);
});

test("criar copia só a configuração do pi, do .claude e do .codex: credenciais, sessões, históricos, logs e o resto ficam no host", async () => {
  const dirDoPi = join(base, "pi-com-sessoes");
  const home = join(base, "home-com-sessoes");
  const vivos = {
    [dirDoPi]: ["sessions/s.jsonl", "run-history.jsonl", "qualquer.txt", "auth.json"],
    [join(home, ".claude")]: [
      "projects/p/t.jsonl",
      "history.jsonl",
      "file-history/f",
      "daemon.log",
      "shell-snapshots/s.sh",
      ".credentials.json",
    ],
    [join(home, ".codex")]: [
      "sessions/s.jsonl",
      "history.jsonl",
      "logs_2.sqlite",
      "logs_2.sqlite-wal",
      "shell_snapshots/s",
    ],
  };
  for (const [pasta, arquivos] of Object.entries(vivos))
    for (const arquivo of arquivos) {
      mkdirSync(dirname(join(pasta, arquivo)), { recursive: true });
      writeFileSync(join(pasta, arquivo), "vivo");
    }
  writeFileSync(join(dirDoPi, "trust.json"), "{}");
  writeFileSync(join(home, ".claude", "CLAUDE.md"), "instruções");
  mkdirSync(join(home, ".claude", "skills", "s"), { recursive: true });
  writeFileSync(join(home, ".claude", "skills", "s", "SKILL.md"), "skill");
  writeFileSync(join(home, ".codex", "config.toml"), "modelo");
  const antes = sbx.registro().length;
  const criado = await criarNoProximoSlot(undefined, { dir_do_pi: dirDoPi, home_do_usuario: home });
  const homeDaVaga = sbx.homeDoSandbox(criado.nome_da_vaga);
  const destinos = {
    [dirDoPi]: join(".pi", "agent"),
    [join(home, ".claude")]: ".claude",
    [join(home, ".codex")]: ".codex",
  };
  for (const [pasta, arquivos] of Object.entries(vivos))
    for (const arquivo of arquivos)
      assert.ok(!existsSync(join(homeDaVaga, destinos[pasta] ?? "", arquivo)), `${pasta}/${arquivo} foi copiado`);
  assert.equal(readFileSync(join(homeDaVaga, ".pi", "agent", "trust.json"), "utf8"), "{}");
  assert.equal(readFileSync(join(homeDaVaga, ".claude", "CLAUDE.md"), "utf8"), "instruções");
  assert.ok(existsSync(join(homeDaVaga, ".claude", "skills", "s", "SKILL.md")));
  assert.equal(readFileSync(join(homeDaVaga, ".codex", "config.toml"), "utf8"), "modelo");
  assert.ok(
    !sbx
      .registro()
      .slice(antes)
      .some((chamada) => chamada.some((argumento) => argumento === dirDoPi || argumento.startsWith(`${dirDoPi}:`))),
  );
});

test("criar pula a pasta do usuário que não tem nada de configuração", async () => {
  const dirDoPi = join(base, "pi-minimo");
  const home = join(base, "home-sem-configuracao");
  mkdirSync(join(home, ".claude"), { recursive: true });
  mkdirSync(dirDoPi);
  writeFileSync(join(dirDoPi, "auth.json"), "{}");
  writeFileSync(join(dirDoPi, "trust.json"), "{}");
  writeFileSync(join(home, ".claude", "history.jsonl"), "vivo");
  const criado = await criarNoProximoSlot(undefined, { dir_do_pi: dirDoPi, home_do_usuario: home });
  assert.deepEqual(readdirSync(sbx.homeDoSandbox(criado.nome_da_vaga)), [".pi"]);
});

test("criar tira das cópias o token do GitHub, e o resto do arquivo continua igual", async () => {
  const dirDoPi = join(base, "pi-com-token");
  const home = join(base, "home-com-token");
  const token = `ghp_${"a1B2".repeat(9)}`;
  const tokenFinoDoGithub = `github_pat_${"x9".repeat(15)}`;
  mkdirSync(dirDoPi);
  mkdirSync(join(home, ".claude", "skills"), { recursive: true });
  writeFileSync(join(dirDoPi, "auth.json"), "{}");
  writeFileSync(join(dirDoPi, "settings.json"), `{"github":"${token}","tema":"escuro"}`);
  writeFileSync(
    join(home, ".claude", "skills", "arquivo com espaço.md"),
    `token ${tokenFinoDoGithub} e ${token}\noutra linha`,
  );
  const criado = await criarNoProximoSlot(undefined, { dir_do_pi: dirDoPi, home_do_usuario: home });
  const homeDaVaga = sbx.homeDoSandbox(criado.nome_da_vaga);
  assert.equal(
    readFileSync(join(homeDaVaga, ".pi", "agent", "settings.json"), "utf8"),
    '{"github":"[token-do-github-removido]","tema":"escuro"}',
  );
  assert.equal(
    readFileSync(join(homeDaVaga, ".claude", "skills", "arquivo com espaço.md"), "utf8"),
    "token [token-do-github-removido] e [token-do-github-removido]\noutra linha",
  );
});

test("criar com cópia que falha mata o sbx exec da cópia, elimina a vaga e diz o motivo", async () => {
  const dirDoPi = join(base, "pi-com-cópia-ruim");
  const home = join(base, "home-com-cópia-ruim");
  mkdirSync(dirDoPi);
  mkdirSync(home);
  writeFileSync(join(dirDoPi, "auth.json"), "{}");
  writeFileSync(join(dirDoPi, "trust.json"), "{}");
  const comExecDaCopiaPreso = join(base, "com-exec-da-copia-preso");
  const arquivoDoPidDoExecPreso = join(comExecDaCopiaPreso, "pid");
  instalarProgramaFalso(
    comExecDaCopiaPreso,
    "sbx",
    `const argumentos = process.argv.slice(2);
if (argumentos.join(" ").includes("tar -x")) {
  require("node:fs").writeFileSync(${JSON.stringify(arquivoDoPidDoExecPreso)}, process.pid + "\\n");
  setTimeout(() => {}, 30000);
} else {
  const { spawnSync } = require("node:child_process");
  process.exit(spawnSync(${JSON.stringify(join(base, "sbx", "bin", "sbx"))}, argumentos, { stdio: "inherit" }).status ?? 1);
}`,
  );
  instalarProgramaFalso(
    comExecDaCopiaPreso,
    "tar",
    `const fs = require("node:fs");
const pausa = new Int32Array(new SharedArrayBuffer(4));
while (!fs.existsSync(${JSON.stringify(arquivoDoPidDoExecPreso)}) || fs.statSync(${JSON.stringify(arquivoDoPidDoExecPreso)}).size === 0) Atomics.wait(pausa, 0, 0, 10);
console.error("tar: sem espaço");
process.exit(2);`,
  );
  const antes = sbx.sandboxes().length;
  await comProgramasFalsos(comExecDaCopiaPreso, async () => {
    await assert.rejects(
      criarNoProximoSlot(undefined, { dir_do_pi: dirDoPi, home_do_usuario: home }),
      /não foi possível copiar .*pi-com-cópia-ruim para o sandbox: saiu com código 2; tar: sem espaço/,
    );
  });
  assert.throws(() => process.kill(Number(readFileSync(arquivoDoPidDoExecPreso, "utf8")), 0), { code: "ESRCH" });
  assert.equal(sbx.sandboxes().length, antes);
});

test("gravarCredencial grava pelo stdin, troca o arquivo inteiro e o que a vaga grava nele não chega ao host", async () => {
  const criado = await criarNoProximoSlot();
  const homeDaVaga = sbx.homeDoSandbox(criado.nome_da_vaga);
  const antes = sbx.registro().length;
  await gerador.gravarCredencial(criado.nome_da_vaga, ".claude/.credentials.json", '{"token":"um"}');
  const alvoDoLinkDaVaga = join(base, "alvo-do-link-da-vaga");
  writeFileSync(alvoDoLinkDaVaga, "intocado");
  rmSync(join(homeDaVaga, ".claude", ".credentials.json"));
  linkSync(alvoDoLinkDaVaga, join(homeDaVaga, ".claude", ".credentials.json"));
  await gerador.gravarCredencial(criado.nome_da_vaga, ".claude/.credentials.json", '{"token":"dois"}');
  assert.equal(readFileSync(join(homeDaVaga, ".claude", ".credentials.json"), "utf8"), '{"token":"dois"}');
  assert.equal(readFileSync(alvoDoLinkDaVaga, "utf8"), "intocado");
  assert.deepEqual(readdirSync(join(homeDaVaga, ".claude")), [".credentials.json"]);
  assert.equal(statSync(join(homeDaVaga, ".claude", ".credentials.json")).mode & 0o777, 0o600);
  assert.ok(!JSON.stringify(sbx.registro().slice(antes)).includes("token"));
  await assert.rejects(gerador.gravarCredencial("nao-existe", ".codex/auth.json", "{}"), /sbx exec falhou/);
});

test("criar com cópia sem o auth.json do pi falha antes de subir a vaga, com a orientação", async () => {
  const antes = sbx.registro().length;
  await assert.rejects(
    criarNoProximoSlot(undefined, { dir_do_pi: join(base, "nao-existe"), home_do_usuario: base }),
    /não existe o .*auth\.json.*entre no pi \(login\) antes de usar um Ambiente microvm/s,
  );
  assert.equal(sbx.registro().length, antes);
});

test("listarDaFabriquinha devolve só as vagas <instância>-slot-<n>, paradas ou não, e diz quais rodam", async () => {
  const antes = (await gerador.listarDaFabriquinha()).length;
  for (const nome of ["teste-microvm", "fabriquinha-slot-15", "fab-bbbb-slot-14", "antes-fab-3f9a-slot-13"])
    sbx.semearSandbox({ nome });
  sbx.semearSandbox({ nome: "fab-3f9a-slot-abc" });
  sbx.semearSandbox({ nome: "fab-3f9a-slot-12" });
  const listadas = await gerador.listarDaFabriquinha();
  assert.equal(listadas.length, antes + 1);
  assert.deepEqual(
    listadas.find(({ nome_da_vaga }) => nome_da_vaga === "fab-3f9a-slot-12"),
    { nome_da_vaga: "fab-3f9a-slot-12", rodando: true },
  );
  sbx.pararSandbox("fab-3f9a-slot-12");
  assert.equal(
    (await gerador.listarDaFabriquinha()).find(({ nome_da_vaga }) => nome_da_vaga === "fab-3f9a-slot-12")?.rodando,
    false,
  );
  const tomados = await gerador.listarSlotsTomadosNoSbx();
  assert.ok(tomados.has(12));
  assert.ok(![13, 14, 15, Number.NaN].some((numero) => tomados.has(numero)));
});

test("estaRodando: a vaga parada ou sumida não está, e o sbx fora do ar lança", async () => {
  const criado = await criarNoProximoSlot();
  assert.equal(await gerador.estaRodando(criado), true);
  sbx.pararSandbox(criado.nome_da_vaga);
  assert.equal(await gerador.estaRodando(criado), false, "parada");
  assert.equal(await gerador.estaRodando({ nome_da_vaga: "fab-3f9a-slot-999" }), false, "sumida");
  sbx.pararSbx();
  await assert.rejects(gerador.estaRodando(criado), /sbx ls falhou: .*daemon is not running/);
  sbx.religarSbx();
});

test("medirUso lê o /proc de dentro de cada vaga rodando, sem religar a parada", async () => {
  const [ocupada, parada, zerada] = [
    await criarNoProximoSlot(),
    await criarNoProximoSlot(),
    await criarNoProximoSlot(),
  ];
  sbx.mudarUso(ocupada.nome_da_vaga, { cpus: 0.5, memoria_mb: 128 });
  sbx.pararSandbox(parada.nome_da_vaga);
  const antes = sbx.registro().length;
  const uso = await gerador.medirUso([
    ocupada.nome_da_vaga,
    parada.nome_da_vaga,
    zerada.nome_da_vaga,
    "fab-3f9a-slot-999",
  ]);
  assert.deepEqual(
    uso,
    new Map([
      [ocupada.nome_da_vaga, { cpus: 0.5, memoria_mb: 128 }],
      [zerada.nome_da_vaga, { cpus: 0, memoria_mb: 0 }],
    ]),
  );
  const execucoes = sbx
    .registro()
    .slice(antes)
    .filter(([comando]) => comando === "exec");
  assert.deepEqual(
    execucoes.map(([, nome]) => nome).sort((a, b) => String(a).localeCompare(String(b))),
    [ocupada.nome_da_vaga, zerada.nome_da_vaga],
  );
  assert.equal(sandbox(parada.nome_da_vaga)?.estado, "stopped");
});

test("medirUso sem vaga não chama o sbx", async () => {
  const antes = sbx.registro().length;
  assert.deepEqual(await gerador.medirUso([]), new Map());
  assert.equal(sbx.registro().length, antes);
});

test("o ls e o /proc que respondem o que não se lê são uma falha", async () => {
  const estranho = join(base, "sbx-estranho");
  instalarProgramaFalso(estranho, "sbx", 'console.log("nada");');
  await comProgramasFalsos(estranho, async () => {
    await assert.rejects(gerador.listarDaFabriquinha(), /o sbx ls --json respondeu o que não se lê/);
  });
  instalarProgramaFalso(
    estranho,
    "sbx",
    `console.log(process.argv[2] === "ls" ? '[{"name":"fab-3f9a-slot-1","status":"running"}]' : "nada");`,
  );
  await comProgramasFalsos(estranho, async () => {
    await assert.rejects(gerador.medirUso(["fab-3f9a-slot-1"]), /o \/proc da vaga respondeu o que não se lê: nada/);
  });
});

test("eliminar remove a vaga, e uma que já não existe está eliminada", async () => {
  const criado = await criarNoProximoSlot();
  await gerador.eliminar(criado);
  assert.equal(sandbox(criado.nome_da_vaga), undefined);
  await gerador.eliminar(criado);
});

test("eliminar não esconde outra falha do sbx", async () => {
  sbx.falharComando("rm", "permission denied");
  await assert.rejects(gerador.eliminar({ nome_da_vaga: "b" }), /sbx rm falhou: permission denied/);
  rmSync(join(base, "sbx", "falhas", "rm"));
});

test("comando que passa do limite é morto e a falha diz o limite", async () => {
  const travado = join(base, "sbx-travado");
  instalarProgramaFalso(travado, "sbx", "setTimeout(() => {}, 30000);");
  await comProgramasFalsos(travado, async () => {
    await assert.rejects(
      new GeradorDeAmbientes(INSTANCIA, pastaDosKits, 100).listarDaFabriquinha(),
      /sbx ls falhou: passou do limite de 100 ms/,
    );
  });
});
