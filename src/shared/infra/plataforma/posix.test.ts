import assert from "node:assert/strict";
import {
  accessSync,
  chmodSync,
  closeSync,
  constants,
  mkdtempSync,
  readSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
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

test("restringirAoUsuario: pasta fica 0700 e arquivo 0600", { skip: SEM_BIT_DE_EXECUCAO }, () => {
  const pasta = mkdtempSync(join(raiz, "restrita-"));
  const arquivo = join(pasta, "fabriquinha.db");
  writeFileSync(arquivo, "", { mode: 0o644 });
  chmodSync(pasta, 0o755);
  linux.restringirAoUsuario(pasta);
  linux.restringirAoUsuario(arquivo);
  assert.equal(statSync(pasta).mode & 0o777, 0o700);
  assert.equal(statSync(arquivo).mode & 0o777, 0o600);
});

const SEM_PROC = process.platform === "win32" && "o Windows não tem /proc nem sincroniza pasta";

test("sincronizarDiretorio: sincroniza a pasta sem erro", { skip: SEM_PROC }, () => {
  assert.doesNotThrow(() => {
    linux.sincronizarDiretorio(raiz);
  });
});

test("sincronizarDiretorio: pasta que não existe falha", { skip: SEM_PROC }, () => {
  assert.throws(() => {
    linux.sincronizarDiretorio(join(raiz, "ausente"));
  });
});

test(
  "abrirArquivoSemSeguirLink e caminhoDoArquivoAberto: abrem o arquivo, dão o caminho do inode e recusam link",
  { skip: SEM_PROC },
  () => {
    const arquivo = join(raiz, "anexo.txt");
    const link = join(raiz, "link.txt");
    writeFileSync(arquivo, "oi");
    symlinkSync(arquivo, link);
    const descritor = linux.abrirArquivoSemSeguirLink(arquivo);
    try {
      assert.equal(linux.caminhoDoArquivoAberto(descritor, arquivo), arquivo);
      assert.equal(readSync(descritor, Buffer.alloc(2), 0, 2, 0), 2);
    } finally {
      closeSync(descritor);
    }
    assert.throws(() => linux.abrirArquivoSemSeguirLink(link), { code: "ELOOP" });
  },
);

test("criarArquivoEspecialSemEscritor: cria o FIFO em caminho e devolve esse caminho", { skip: SEM_PROC }, () => {
  const caminho = join(raiz, "fifo");
  assert.equal(linux.criarArquivoEspecialSemEscritor(caminho), caminho);
  assert.equal(statSync(caminho).isFIFO(), true);
});
