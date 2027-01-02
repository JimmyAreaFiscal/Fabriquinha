import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { instalarSbxFalso, PULAR_SBX_FALSO_NO_WINDOWS } from "./sbx_falso.ts";
import { esperarCondicaoOuFalhar } from "../espera_de_condicao.ts";

const base = mkdtempSync(join(tmpdir(), "fabriquinha-sbx-falso-"));
const falso = instalarSbxFalso(join(base, "estado"));
const kit = join(base, "kit");
mkdirSync(kit);
writeFileSync(join(kit, "kit.yaml"), "kind: mixin\n");
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const sbx = (...args: string[]) => spawnSync("sbx", args, { encoding: "utf8" });
const pular = { skip: PULAR_SBX_FALSO_NO_WINDOWS };
const listados = () => JSON.parse(sbx("ls", "--json").stdout) as { name: string; status: string }[];
const comandosDe = (nome: string) => falso.sandboxes().find((sandbox) => sandbox.nome === nome)?.comandos;

test("create grava nome, limites, montagens e kits; recusa o nome repetido e o kit que não existe", pular, () => {
  const args = ["--no-input", "create", "--name", "a-slot-1", "--cpus", "4", "--memory", "8192m", "shell"];
  assert.equal(sbx(...args, "/a", "/b:/c:ro", "--kit", kit).status, 0);
  assert.deepEqual(falso.sandboxes(), [
    {
      nome: "a-slot-1",
      kits: [kit],
      montagens: ["/a", "/b:/c:ro"],
      memoria_mb: 8192,
      cpus: 4,
      estado: "running",
      comandos: [],
    },
  ]);
  const repetido = sbx(...args);
  assert.equal(repetido.status, 1);
  assert.match(repetido.stderr, /already exists/);
  const semKit = sbx("create", "--name", "a-slot-2", "shell", "--kit", join(base, "nada"));
  assert.equal(semKit.status, 1);
  assert.match(semKit.stderr, /kit not found/);
  assert.deepEqual(falso.registro()[0], [...args, "/a", "/b:/c:ro", "--kit", kit]);
});

test("ls --json lista cada sandbox com o nome e o estado, e rm leva o HOME dele", pular, () => {
  falso.semearSandbox({ nome: "parado" });
  falso.pararSandbox("parado");
  falso.semearSandbox({ nome: "removido" });
  mkdirSync(falso.homeDoSandbox("removido"), { recursive: true });
  assert.equal(sbx("rm", "--force", "removido").status, 0);
  assert.equal(existsSync(falso.homeDoSandbox("removido")), false);
  assert.equal(listados().find(({ name }) => name === "parado")?.status, "stopped");
  assert.equal(
    listados().some(({ name }) => name === "removido"),
    false,
  );
  const inexistente = sbx("rm", "--force", "removido");
  assert.equal(inexistente.status, 1);
  assert.match(inexistente.stderr, /sandbox 'removido' not found/);
});

test("exec religa o sandbox parado e sai com 125 no que não existe", pular, () => {
  falso.semearSandbox({ nome: "religado" });
  falso.pararSandbox("religado");
  const religado = sbx("exec", "religado", "true");
  assert.equal(religado.status, 0);
  assert.match(religado.stderr, /started/);
  assert.equal(listados().find(({ name }) => name === "religado")?.status, "running");
  assert.equal(sbx("exec", "fantasma", "true").status, 125);
});

test(
  "exec com -w e --env-file roda o roteiro no host só com o env do arquivo, e o código de saída volta",
  pular,
  () => {
    falso.semearSandbox({ nome: "env" });
    const arquivoDeEnv = join(base, "env-do-exec");
    writeFileSync(arquivoDeEnv, "DE_DENTRO=valor=com=igual\n");
    const roteiro = "mkdir -p /fabriquinha/pids; echo $$ > /fabriquinha/pids/5; exec sh -c 'env; pwd; exit 4'";
    process.env.SEGREDO_DO_HOST = "valor";
    const executado = sbx("exec", "-w", base, "--env-file", arquivoDeEnv, "env", "sh", "-c", roteiro);
    delete process.env.SEGREDO_DO_HOST;
    assert.equal(executado.status, 4);
    assert.match(executado.stdout, /^DE_DENTRO=valor=com=igual$/m);
    assert.match(executado.stdout, new RegExp(`^HOME=${falso.homeDoSandbox("env")}$`, "m"));
    assert.match(executado.stdout, /^HOSTNAME=env$/m);
    assert.ok(!executado.stdout.includes("SEGREDO_DO_HOST"));
    assert.ok(executado.stdout.endsWith(`${base}\n`));
    assert.deepEqual(comandosDe("env"), [["sh", "-c", roteiro]]);
    const semPasta = sbx("exec", "-w", join(base, "nada"), "env", "sh", "-c", roteiro);
    assert.equal(semPasta.status, 126);
  },
);

test("exec -i entrega o stdin ao roteiro, e o kill no grupo gravado alcança o processo", pular, async () => {
  falso.semearSandbox({ nome: "sinal" });
  const comStdin = spawnSync("sbx", ["exec", "-i", "sinal", "sh", "-c", "echo $$ > /fabriquinha/pids/6; exec cat"], {
    encoding: "utf8",
    input: "oi",
  });
  assert.equal(comStdin.stdout, "oi");
  const roteiro = "echo $$ > /fabriquinha/pids/9; sleep 30 & exec sleep 31";
  const processo = spawn("sbx", ["exec", "sinal", "sh", "-c", roteiro], { stdio: "ignore" });
  const arquivoDePid = join(base, "estado", "pids", "sinal", "9");
  await esperarCondicaoOuFalhar(() => existsSync(arquivoDePid), "o arquivo de pid 9 do comando no sandbox");
  assert.equal(sbx("exec", "sinal", "sh", "-c", 'kill -KILL -"$(cat /fabriquinha/pids/9)"').status, 0);
  const [codigo] = (await once(processo, "close")) as [number];
  assert.equal(codigo, 137);
});

test("o roteiro que lê o /proc responde com o uso semeado, e outro exec só vai para o registro", pular, () => {
  falso.semearSandbox({ nome: "medido", uso: { cpus: 1, memoria_mb: 1024 } });
  const roteiro = "nproc && head -n 1 /proc/stat";
  assert.equal(
    sbx("exec", "medido", "sh", "-c", roteiro).stdout,
    "4\ncpu  0 0 0 0 0 0 0 0 0 0\ncpu  250 0 0 750 0 0 0 0 0 0\nMemTotal: 8388608 kB\nMemAvailable: 7340032 kB\n",
  );
  falso.mudarUso("medido", { cpus: 2, memoria_mb: 2048 });
  assert.match(sbx("exec", "medido", "sh", "-c", roteiro).stdout, /cpu {2}500 0 0 500/);
  assert.equal(sbx("exec", "medido", "sh", "-c", "exit 9").status, 0);
});

test("pararSbx e falharComando derrubam os comandos; o sem suporte sai com 2", pular, () => {
  assert.equal(sbx("volume", "ls").status, 2);
  falso.falharComando("ls", "sem login");
  const falha = sbx("ls", "--json");
  assert.deepEqual([falha.status, falha.stderr.trim()], [1, "sem login"]);
  falso.pararSbx();
  const parado = sbx("exec", "env", "true");
  assert.equal(parado.status, 1);
  assert.match(parado.stderr, /daemon is not running/);
  falso.religarSbx();
  assert.equal(sbx("exec", "env", "true").status, 0);
});

test("o sandbox travado segue rodando e o exec nele não volta", pular, async () => {
  falso.semearSandbox({ nome: "travado" });
  falso.travarSandbox("travado");
  const processo = spawn("sbx", ["exec", "travado", "true"], { stdio: "ignore" });
  const resposta = await Promise.race([
    once(processo, "close").then(() => "voltou"),
    new Promise<string>((resolve) => setTimeout(resolve, 500, "pendurado")),
  ]);
  processo.kill("SIGKILL");
  assert.equal(resposta, "pendurado");
});
