import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  fstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  statSync,
  writeFileSync,
} from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { dirname, join } from "node:path";
import { zstdCompressSync } from "node:zlib";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../apoio-testes/banco/banco_temporario.ts";
import { ErroDeRegra } from "../nucleo/erros.ts";
import {
  caminhoArquivo,
  caminhoArquivoComprimido,
  copiarArquivosParaPasta,
  guardarArquivos,
  guardarBytes,
  lerArquivo,
} from "./arquivos.ts";
import { raizDo } from "./banco.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const sha = (conteudo: string) => createHash("sha256").update(conteudo).digest("hex");
const permissao = (caminho: string) => statSync(caminho).mode & 0o777;

/** Guarda os arquivos dos caminhos pelos descritores, com a conferência dada (por padrão, aceita tudo). */
function guardarTodos(
  banco: DatabaseSync,
  caminhos: string[],
  conferir: (copia: number, bytes: number, origem: { fd: number; caminho: string }) => object = () => ({}),
) {
  const origens = caminhos.map((caminho) => ({ fd: openSync(caminho, "r"), caminho }));
  try {
    return guardarArquivos(banco, origens, conferir, Number.MAX_SAFE_INTEGER);
  } finally {
    for (const { fd } of origens) closeSync(fd);
  }
}

const guardar = (banco: DatabaseSync, caminho: string) => {
  const [guardado] = guardarTodos(banco, [caminho]);
  assert.ok(guardado);
  return guardado;
};

function preparar() {
  const { raiz, banco } = abrirBancoTemporario();
  const origem = (nome: string, conteudo: string) => {
    const caminho = join(raiz, nome);
    writeFileSync(caminho, conteudo);
    return caminho;
  };
  return { raiz, banco, origem };
}

test("raizDo() é a pasta do banco aberto", () => {
  const { raiz, banco } = preparar();
  assert.equal(raizDo(banco), raiz);
  banco.close();
});

test("guardarArquivos grava por SHA-256 em arquivos/<ab>/<hash>, 0600 em pastas 0700, sem sobra de temporário", () => {
  const { raiz, banco, origem } = preparar();
  const conteudo = "x".repeat(3 * 1024 * 1024 + 7);
  const guardado = guardar(banco, origem("log.txt", conteudo));

  assert.deepEqual(guardado, { sha256: sha(conteudo), bytes: conteudo.length });
  const caminho = caminhoArquivo(banco, guardado.sha256);
  assert.equal(caminho, join(raiz, "arquivos", guardado.sha256.slice(0, 2), guardado.sha256));
  assert.equal(readFileSync(caminho, "utf8"), conteudo);
  assert.equal(permissao(caminho), 0o600);
  assert.equal(permissao(join(raiz, "arquivos")), 0o700);
  assert.equal(permissao(join(raiz, "arquivos", guardado.sha256.slice(0, 2))), 0o700);
  assert.deepEqual(readdirSync(join(raiz, "arquivos")), [guardado.sha256.slice(0, 2)]);
  assert.deepEqual(guardar(banco, origem("vazio", "")), { sha256: sha(""), bytes: 0 });
  banco.close();
});

test("o mesmo conteúdo guardado duas vezes ocupa um arquivo só, que não é tocado", () => {
  const { raiz, banco, origem } = preparar();
  const primeiro = guardar(banco, origem("a.png", "mesmo"));
  const antes = statSync(caminhoArquivo(banco, primeiro.sha256));
  const segundo = guardar(banco, origem("b.png", "mesmo"));

  assert.deepEqual(segundo, primeiro);
  const depois = statSync(caminhoArquivo(banco, segundo.sha256));
  assert.deepEqual([depois.ino, depois.mtimeMs, depois.nlink], [antes.ino, antes.mtimeMs, 1]);
  assert.deepEqual(readdirSync(join(raiz, "arquivos", primeiro.sha256.slice(0, 2))), [primeiro.sha256]);
  banco.close();
});

test("guardarArquivos propaga a falha ao ligar o arquivo e não deixa temporário", () => {
  const { raiz, banco, origem } = preparar();
  const pasta = join(raiz, "arquivos", sha("bloqueado").slice(0, 2));
  mkdirSync(pasta, { recursive: true });
  chmodSync(pasta, 0o500);
  assert.throws(() => guardar(banco, origem("x", "bloqueado")), { code: "EACCES" });
  chmodSync(pasta, 0o700);
  assert.deepEqual(readdirSync(join(raiz, "arquivos")), [sha("bloqueado").slice(0, 2)]);
  banco.close();
});

test("conferir valida a cópia privada antes de ligá-la; uma recusa não guarda nenhum dos arquivos", () => {
  const { raiz, banco, origem } = preparar();
  const [a, b] = [origem("a.txt", "abc"), origem("b.txt", "rejeitado")];
  const vistos: [string, number, number, string][] = [];
  assert.throws(
    () =>
      guardarTodos(banco, [a, b], (copia, bytes, { caminho }) => {
        const conteudo = Buffer.alloc(bytes);
        readSync(copia, conteudo, 0, bytes, 0);
        vistos.push([caminho, bytes, fstatSync(copia).mode & 0o777, conteudo.toString()]);
        if (conteudo.toString() === "rejeitado") throw new ErroDeRegra("rejeitado", "teste");
        return {};
      }),
    ErroDeRegra,
  );
  assert.deepEqual(vistos, [
    [a, 3, 0o600, "abc"],
    [b, 9, 0o600, "rejeitado"],
  ]);
  assert.deepEqual(readdirSync(join(raiz, "arquivos")), []);

  const fd = openSync(a, "r");
  readFileSync(fd);
  assert.deepEqual(
    guardarArquivos(banco, [{ fd }], () => ({ mime: "text/plain" }), 3),
    [{ mime: "text/plain", sha256: sha("abc"), bytes: 3 }],
  );
  closeSync(fd);
  banco.close();
});

test("guardarArquivos para de ler em teto + 1 bytes e recusa, mesmo de uma origem que não acaba", () => {
  const { raiz, banco } = preparar();
  const fd = openSync("/dev/zero", "r");
  const recusa = (e: unknown) =>
    e instanceof ErroDeRegra &&
    e.message ===
      "um anexo passou de 3145728 bytes durante a cópia (anexe um arquivo menor, que não esteja sendo escrito)";
  assert.throws(() => guardarArquivos(banco, [{ fd }], () => ({}), 3 * 1024 * 1024), recusa);
  closeSync(fd);
  assert.deepEqual(readdirSync(join(raiz, "arquivos")), []);
  banco.close();
});

test("caminhoArquivo só aceita um SHA-256, nunca um caminho", () => {
  const { banco } = preparar();
  for (const ruim of ["../../etc/passwd", "A".repeat(64), "a".repeat(63)]) {
    assert.throws(() => caminhoArquivo(banco, ruim), ErroDeRegra);
  }
  banco.close();
});

test("guardarBytes grava o Buffer por SHA-256, 0600, deduplica e não deixa temporário", () => {
  const { raiz, banco } = preparar();
  const conteudo = Buffer.from("x".repeat(3 * 1024 * 1024 + 7));
  const guardado = guardarBytes(banco, conteudo);

  assert.deepEqual(guardado, { sha256: sha(conteudo.toString()), bytes: conteudo.length });
  const caminho = caminhoArquivo(banco, guardado.sha256);
  assert.deepEqual(readFileSync(caminho), conteudo);
  assert.equal(permissao(caminho), 0o600);
  assert.equal(permissao(join(raiz, "arquivos", guardado.sha256.slice(0, 2))), 0o700);

  const antes = statSync(caminho);
  assert.deepEqual(guardarBytes(banco, conteudo), guardado);
  const depois = statSync(caminho);
  assert.deepEqual([depois.ino, depois.mtimeMs, depois.nlink], [antes.ino, antes.mtimeMs, 1]);
  assert.deepEqual(guardarBytes(banco, Buffer.alloc(0)), { sha256: sha(""), bytes: 0 });
  assert.deepEqual(
    readdirSync(join(raiz, "arquivos")).toSorted(),
    [guardado.sha256.slice(0, 2), sha("").slice(0, 2)].toSorted(),
  );
  banco.close();
});

test("guardarBytes propaga a falha ao ligar o arquivo e não deixa temporário", () => {
  const { raiz, banco } = preparar();
  const pasta = join(raiz, "arquivos", sha("bloqueado").slice(0, 2));
  mkdirSync(pasta, { recursive: true });
  chmodSync(pasta, 0o500);
  assert.throws(() => guardarBytes(banco, Buffer.from("bloqueado")), { code: "EACCES" });
  chmodSync(pasta, 0o700);
  assert.deepEqual(readdirSync(join(raiz, "arquivos")), [sha("bloqueado").slice(0, 2)]);
  banco.close();
});

test("guardarArquivos com comprimir grava <hash>.zst com o hash do original e lerArquivo devolve o original", () => {
  const { banco, origem } = preparar();
  const conteudo = "linha repetida\n".repeat(50_000);
  const [guardado] = guardarTodos(banco, [origem("log.txt", conteudo)], () => ({
    mime: "text/plain",
    comprimir: true,
  }));

  assert.deepEqual(guardado, { mime: "text/plain", sha256: sha(conteudo), bytes: conteudo.length });
  assert.equal(existsSync(caminhoArquivo(banco, sha(conteudo))), false);
  const comprimido = caminhoArquivoComprimido(banco, sha(conteudo));
  assert.ok(statSync(comprimido).size < conteudo.length / 10);
  assert.equal(permissao(comprimido), 0o600);
  assert.equal(lerArquivo(banco, sha(conteudo)).toString(), conteudo);
  assert.deepEqual(
    readdirSync(join(raizDo(banco), "arquivos")).filter((nome) => nome.startsWith(".tmp-")),
    [],
  );
  banco.close();
});

test("lerArquivo lê o arquivo cru, e guardar de novo não cria a versão comprimida", () => {
  const { banco, origem } = preparar();
  const { sha256 } = guardar(banco, origem("a.bin", "cru"));
  guardarTodos(banco, [origem("b.bin", "cru")], () => ({ comprimir: true }));
  assert.equal(existsSync(caminhoArquivoComprimido(banco, sha256)), false);
  assert.equal(lerArquivo(banco, sha256).toString(), "cru");
  banco.close();
});

test("lerArquivo recusa arquivo ausente, .zst inválido e .zst cujo conteúdo não tem o hash", () => {
  const { banco, origem } = preparar();
  assert.throws(() => lerArquivo(banco, sha("ausente")), /não existe em arquivos/);

  const { sha256 } = guardarTodos(banco, [origem("a.txt", "bom\n".repeat(100))], () => ({ comprimir: true }))[0] ?? {
    sha256: "",
  };
  const comprimido = caminhoArquivoComprimido(banco, sha256);
  const inteiro = readFileSync(comprimido);
  writeFileSync(comprimido, inteiro.subarray(0, inteiro.length - 6));
  assert.throws(() => lerArquivo(banco, sha256), ErroDeRegra);
  writeFileSync(comprimido, "lixo");
  assert.throws(() => lerArquivo(banco, sha256), /está corrompido/);

  const outro = sha("outro");
  mkdirSync(dirname(caminhoArquivoComprimido(banco, outro)), { recursive: true });
  writeFileSync(caminhoArquivoComprimido(banco, outro), zstdCompressSync("conteúdo de outro hash"));
  assert.throws(() => lerArquivo(banco, outro), /está corrompido/);
  banco.close();
});

test("copiarArquivosParaPasta copia cada conteúdo para <pasta>/<sha256> com o mesmo hash e é idempotente", () => {
  const { raiz, banco } = preparar();
  const a = guardarBytes(banco, Buffer.from("log a"));
  const b = guardarBytes(banco, Buffer.from("log b"));
  const pasta = join(raiz, "execucao", "anexos");

  assert.deepEqual(copiarArquivosParaPasta(banco, pasta, [a.sha256, b.sha256]), []);
  assert.equal(sha(readFileSync(join(pasta, a.sha256), "utf8")), a.sha256);
  assert.equal(readFileSync(join(pasta, b.sha256), "utf8"), "log b");

  const antes = statSync(join(pasta, a.sha256));
  assert.deepEqual(copiarArquivosParaPasta(banco, pasta, [a.sha256]), []);
  assert.equal(statSync(join(pasta, a.sha256)).ino, antes.ino);
  assert.deepEqual(readdirSync(pasta).toSorted(), [a.sha256, b.sha256].toSorted());
  banco.close();
});

test("copiarArquivosParaPasta grava um arquivo só para anexos de mesmo conteúdo", () => {
  const { raiz, banco } = preparar();
  const { sha256 } = guardarBytes(banco, Buffer.from("igual"));
  const pasta = join(raiz, "anexos");

  assert.deepEqual(copiarArquivosParaPasta(banco, pasta, [sha256, sha256]), []);
  assert.deepEqual(readdirSync(pasta), [sha256]);
  banco.close();
});

test("copiarArquivosParaPasta informa os ausentes sem lançar erro e copia os demais", () => {
  const { raiz, banco } = preparar();
  const { sha256 } = guardarBytes(banco, Buffer.from("presente"));
  const ausente = sha("nunca guardado");
  const pasta = join(raiz, "anexos");

  assert.deepEqual(copiarArquivosParaPasta(banco, pasta, [ausente, sha256]), [ausente]);
  assert.deepEqual(readdirSync(pasta), [sha256]);
  banco.close();
});

test("copiarArquivosParaPasta recusa o que não é um SHA-256", () => {
  const { raiz, banco } = preparar();
  assert.throws(() => copiarArquivosParaPasta(banco, join(raiz, "anexos"), ["../fora"]), ErroDeRegra);
  banco.close();
});

test("copiarArquivosParaPasta grava descomprimido o que foi guardado em .zst", () => {
  const { raiz, banco, origem } = preparar();
  const conteudo = "linha repetida\n".repeat(1000);
  guardarTodos(banco, [origem("log.txt", conteudo)], () => ({ comprimir: true }));
  const pasta = join(raiz, "anexos");

  assert.deepEqual(copiarArquivosParaPasta(banco, pasta, [sha(conteudo)]), []);
  assert.equal(readFileSync(join(pasta, sha(conteudo)), "utf8"), conteudo);
  banco.close();
});
