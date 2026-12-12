import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { pastaDaSaida, pastasDoProcesso } from "../nucleo/pastas_da_execucao.ts";
import { removerSaidasDasExecucoes } from "./limpeza_das_execucoes.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-limpeza-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

function criarExecucao(id: string, conteudos: Record<string, string>): string {
  const { dir } = pastasDoProcesso(raiz, id);
  mkdirSync(join(dir, "saida", "build"), { recursive: true });
  writeFileSync(join(dir, "prompt.md"), "prompt");
  writeFileSync(join(dir, "log"), "log");
  for (const [nome, conteudo] of Object.entries(conteudos)) writeFileSync(join(dir, "saida", nome), conteudo);
  return dir;
}

test("removerSaidasDasExecucoes: apaga só a saida, soma os bytes e ignora execução sem saida", async () => {
  const dir = criarExecucao("a", { "tela.png": "12345", "build/lib.rlib": "123" });
  assert.equal(pastaDaSaida(raiz, "a"), join(dir, "saida"));
  const bytes = await removerSaidasDasExecucoes(raiz, ["a", "inexistente"]);
  assert.equal(bytes, 8);
  assert.equal(existsSync(join(dir, "saida")), false);
  assert.equal(existsSync(join(dir, "prompt.md")), true);
  assert.equal(existsSync(join(dir, "log")), true);
  assert.equal(await removerSaidasDasExecucoes(raiz, ["a"]), 0);
});

test("removerSaidasDasExecucoes: pasta abrigada atrás de link perde a saida e o link continua", async () => {
  const abrigo = join(raiz, "espacos", "e", "execucoes", "E-b");
  mkdirSync(join(abrigo, "saida"), { recursive: true });
  writeFileSync(join(abrigo, "saida", "video.webm"), "1234");
  writeFileSync(join(abrigo, "log"), "log");
  const link = pastasDoProcesso(raiz, "b").dir;
  symlinkSync(abrigo, link);
  assert.equal(await removerSaidasDasExecucoes(raiz, ["b"]), 4);
  assert.equal(existsSync(join(abrigo, "saida")), false);
  assert.equal(existsSync(join(abrigo, "log")), true);
  assert.equal(existsSync(link), true);
});

test(
  "removerSaidasDasExecucoes: falha de permissão propaga com o caminho",
  { skip: process.getuid?.() === 0 },
  async () => {
    const dir = criarExecucao("c", { "x.txt": "1" });
    const travada = join(dir, "saida", "build");
    writeFileSync(join(travada, "preso.so"), "1");
    chmodSync(travada, 0o500);
    try {
      await assert.rejects(removerSaidasDasExecucoes(raiz, ["c"]), (erro: Error) => erro.message.includes(travada));
    } finally {
      chmodSync(travada, 0o700);
    }
  },
);
