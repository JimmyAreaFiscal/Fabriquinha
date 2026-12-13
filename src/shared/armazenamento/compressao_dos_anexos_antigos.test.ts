import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { dirname } from "node:path";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../apoio-testes/banco/banco_temporario.ts";
import { caminhoArquivo, caminhoArquivoComprimido, lerArquivo } from "./arquivos.ts";
import { comprimirAnexosAntigos } from "./compressao_dos_anexos_antigos.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const sha = (conteudo: Buffer) => createHash("sha256").update(conteudo).digest("hex");

function semearAnexo(banco: DatabaseSync, conteudo: Buffer): string {
  const hash = sha(conteudo);
  const cru = caminhoArquivo(banco, hash);
  mkdirSync(dirname(cru), { recursive: true });
  writeFileSync(cru, conteudo);
  return hash;
}

const texto = (marca: string) => Buffer.from(`${marca}\n`.repeat(50_000));

test("comprimirAnexosAntigos converte os informados, deixa o original só como .zst e relata os bytes liberados", async () => {
  const { banco } = abrirBancoTemporario();
  const log = semearAnexo(banco, texto("linha de log"));
  const html = semearAnexo(banco, Buffer.from(`<!doctype html>${"<p>x</p>".repeat(10_000)}`));
  const erros: unknown[] = [];

  const resumo = await comprimirAnexosAntigos(banco, [log, html], (erro) => erros.push(erro));

  assert.deepEqual(erros, []);
  assert.equal(resumo.convertidos, 2);
  assert.ok(resumo.bytesLiberados > 400_000);
  for (const hash of [log, html]) {
    assert.equal(existsSync(caminhoArquivo(banco, hash)), false);
    assert.ok(existsSync(caminhoArquivoComprimido(banco, hash)));
    assert.equal(sha(lerArquivo(banco, hash)), hash);
  }

  const segunda = await comprimirAnexosAntigos(banco, [log, html], () => undefined);
  assert.deepEqual(segunda, { convertidos: 0, bytesLiberados: 0 });
});

test("comprimirAnexosAntigos retoma após interrupção: .zst e original coexistindo, sem sobra de temporário", async () => {
  const { banco, raiz } = abrirBancoTemporario();
  const conteudo = texto("retomada");
  const hash = semearAnexo(banco, conteudo);
  const outro = semearAnexo(banco, texto("outro"));
  const comprimido = caminhoArquivoComprimido(banco, hash);
  writeFileSync(comprimido, Buffer.from("zst pela metade"));
  const erros: unknown[] = [];

  const resumo = await comprimirAnexosAntigos(banco, [hash, outro], (erro) => erros.push(erro));

  assert.deepEqual(erros, []);
  assert.equal(resumo.convertidos, 2);
  for (const h of [hash, outro]) {
    assert.equal(existsSync(caminhoArquivo(banco, h)), false);
    assert.equal(sha(lerArquivo(banco, h)), h);
  }
  assert.deepEqual(
    readdirSync(`${raiz}/arquivos`).filter((nome) => nome.startsWith(".tmp-")),
    [],
  );
});

test("comprimirAnexosAntigos interrompida pela parada não converte nada", async () => {
  const { banco } = abrirBancoTemporario();
  const hash = semearAnexo(banco, texto("parada"));
  const parada = new AbortController();
  parada.abort();

  const resumo = await comprimirAnexosAntigos(banco, [hash], () => undefined, parada.signal);

  assert.equal(resumo.convertidos, 0);
  assert.ok(existsSync(caminhoArquivo(banco, hash)));
});

test("comprimirAnexosAntigos não converte o original cujo conteúdo não tem o hash do nome e segue com os outros", async () => {
  const { banco } = abrirBancoTemporario();
  const adulterado = semearAnexo(banco, texto("adulterado"));
  writeFileSync(caminhoArquivo(banco, adulterado), "outro conteúdo");
  const bom = semearAnexo(banco, texto("bom"));
  const erros: unknown[] = [];

  const resumo = await comprimirAnexosAntigos(banco, [adulterado, bom], (erro) => erros.push(erro));

  assert.equal(resumo.convertidos, 1);
  assert.equal(erros.length, 1);
  assert.match(String(erros[0]), new RegExp(adulterado));
  assert.ok(existsSync(caminhoArquivo(banco, adulterado)));
  assert.ok(existsSync(caminhoArquivoComprimido(banco, bom)));
});
