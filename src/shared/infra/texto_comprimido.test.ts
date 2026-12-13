import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { zstdCompressSync } from "node:zlib";
import { ErroDeRegra } from "../nucleo/erros.ts";
import { comprimirArquivo, lerTextoTalvezComprimido } from "./texto_comprimido.ts";

const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-texto-comprimido-"));
after(() => {
  rmSync(pasta, { recursive: true, force: true });
});

const TEXTO = "2026-01-01T00:00:00.000Z linha do log\n".repeat(200);

test("comprimirArquivo: grava o .zst, apaga o original, devolve os bytes liberados e a leitura vê o mesmo texto", () => {
  const caminho = join(pasta, "log");
  writeFileSync(caminho, TEXTO);
  const bytes = comprimirArquivo(caminho);
  assert.equal(existsSync(caminho), false);
  assert.equal(existsSync(`${caminho}.zst.tmp`), false);
  assert.equal(bytes, Buffer.byteLength(TEXTO) - statSync(`${caminho}.zst`).size);
  assert.ok(bytes > 0);
  assert.equal(lerTextoTalvezComprimido(caminho), TEXTO);
});

test("comprimirArquivo: sem original não faz nada, nem com o .zst já gravado", () => {
  const caminho = join(pasta, "ausente");
  assert.equal(comprimirArquivo(caminho), 0);
  assert.equal(existsSync(`${caminho}.zst`), false);
  const gravado = join(pasta, "antigo");
  writeFileSync(gravado, "antigo");
  comprimirArquivo(gravado);
  renameSync(`${gravado}.zst`, `${caminho}.zst`);
  assert.equal(comprimirArquivo(caminho), 0);
  assert.equal(lerTextoTalvezComprimido(caminho), "antigo");
});

test("comprimirArquivo: achando o original e o .zst, fica com o .zst sem regravá-lo", () => {
  const caminho = join(pasta, "interrompido");
  writeFileSync(caminho, TEXTO);
  writeFileSync(`${caminho}.zst`, zstdCompressSync(TEXTO));
  const antes = readFileSync(`${caminho}.zst`);
  assert.equal(comprimirArquivo(caminho), Buffer.byteLength(TEXTO));
  assert.equal(existsSync(caminho), false);
  assert.deepEqual(readFileSync(`${caminho}.zst`), antes);
});

test("comprimirArquivo: um .zst.tmp sobrado de uma interrupção é sobrescrito", () => {
  const caminho = join(pasta, "com-sobra");
  writeFileSync(caminho, TEXTO);
  writeFileSync(`${caminho}.zst.tmp`, "lixo");
  comprimirArquivo(caminho);
  assert.equal(existsSync(`${caminho}.zst.tmp`), false);
  assert.equal(lerTextoTalvezComprimido(caminho), TEXTO);
});

test("lerTextoTalvezComprimido: lê o original, devolve undefined sem nenhum dos dois e prefere o original ao .zst", () => {
  const caminho = join(pasta, "puro");
  assert.equal(lerTextoTalvezComprimido(caminho), undefined);
  writeFileSync(caminho, "original");
  writeFileSync(`${caminho}.zst`, zstdCompressSync("comprimido"));
  assert.equal(lerTextoTalvezComprimido(caminho), "original");
});

function fechamentoComTamanho(tamanho: number): Buffer {
  const fechamento = Buffer.alloc(12);
  fechamento.writeUInt32LE(0x184d2a50, 0);
  fechamento.writeUInt32LE(4, 4);
  fechamento.writeUInt32LE(tamanho, 8);
  return fechamento;
}

test("lerTextoTalvezComprimido: .zst corrompido, truncado ou sem o fechamento vira ErroDeRegra com o nome do arquivo", () => {
  const caminho = join(pasta, "corrompido");
  const gravado = join(pasta, "valido");
  writeFileSync(gravado, TEXTO);
  comprimirArquivo(gravado);
  const valido = readFileSync(`${gravado}.zst`);
  const adulterado = Buffer.from(valido);
  const meio = Math.floor(valido.length / 2);
  adulterado.writeUInt8(~adulterado.readUInt8(meio) & 0xff, meio);
  const quadroSemFechamento = zstdCompressSync(TEXTO);
  const casos: Record<string, Buffer> = {
    "não é zstd": Buffer.from("isto não é zstd"),
    "byte alterado": adulterado,
    "truncado no meio": valido.subarray(0, valido.length - 20),
    "truncado antes do fechamento": valido.subarray(0, valido.length - 12),
    "sem fechamento, curto": zstdCompressSync(""),
    "sem fechamento": quadroSemFechamento,
    "tamanho errado no fechamento": Buffer.concat([quadroSemFechamento, fechamentoComTamanho(1)]),
  };
  for (const [nome, conteudo] of Object.entries(casos)) {
    writeFileSync(`${caminho}.zst`, conteudo);
    assert.throws(
      () => lerTextoTalvezComprimido(caminho),
      (erro: unknown) => erro instanceof ErroDeRegra && erro.message.includes(`${caminho}.zst`),
      nome,
    );
  }
});
