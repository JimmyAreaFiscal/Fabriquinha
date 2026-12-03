import assert from "node:assert/strict";
import { accessSync, constants, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { criarPosix } from "./posix.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-posix-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

const linux = criarPosix("linux");

test("comandoDoShell: /bin/sh -c com o stderr junto do stdout na mesma linha do comando", () => {
  assert.deepEqual(linux.comandoDoShell("echo oi"), { programa: "/bin/sh", argumentos: ["-c", "exec 2>&1; echo oi"] });
});

test("o processo lidera um grupo próprio, que o sinal alcança inteiro", () => {
  assert.equal(linux.processoLideraGrupoProprio, true);
  assert.equal(linux.identificadorSinalizavelDepoisDeSair, true);
});

test("encerrarArvoreDeProcessos: manda o sinal ao grupo inteiro", (t) => {
  const kill = t.mock.method(process, "kill", () => true);
  linux.encerrarArvoreDeProcessos(321, "SIGKILL");
  assert.deepEqual(kill.mock.calls[0]?.arguments, [-321, "SIGKILL"]);
});

test("encerrarArvoreDeProcessos: grupo que já acabou é ignorado", (t) => {
  t.mock.method(process, "kill", () => {
    throw new Error("ESRCH");
  });
  assert.doesNotThrow(() => {
    linux.encerrarArvoreDeProcessos(321, "SIGTERM");
  });
});

test("resolverExecutavel: o spawn já acha o programa pelo PATH", () => {
  assert.deepEqual(linux.resolverExecutavel("pi", ["--mode", "rpc"], {}), {
    programa: "pi",
    argumentos: ["--mode", "rpc"],
  });
});

test("comandoQueAbreUrl: xdg-open no Linux e open no macOS", () => {
  assert.deepEqual(linux.comandoQueAbreUrl("http://localhost:1"), {
    programa: "xdg-open",
    argumentos: ["http://localhost:1"],
  });
  assert.deepEqual(criarPosix("darwin").comandoQueAbreUrl("http://localhost:1"), {
    programa: "open",
    argumentos: ["http://localhost:1"],
  });
});

const SEM_BIT_DE_EXECUCAO =
  process.platform === "win32" && "o Windows não tem bit de execução: o acesso X_OK sempre passa";

test("gravarLancadoresDoCliDoAgente: o próprio CLI vira o lançador, executável", { skip: SEM_BIT_DE_EXECUCAO }, () => {
  const destino = join(raiz, "fabriquinha");
  writeFileSync(destino, "#!/usr/bin/env node\n", { mode: 0o600 });
  assert.throws(() => {
    accessSync(destino, constants.X_OK);
  });
  linux.gravarLancadoresDoCliDoAgente(destino);
  assert.doesNotThrow(() => {
    accessSync(destino, constants.X_OK);
  });
});
