import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { comprimirArquivo } from "../../../../shared/infra/texto_comprimido.ts";
import { lerConversaDoArquivo } from "./arquivo_da_conversa.ts";

const diretorio = mkdtempSync(join(tmpdir(), "fabriquinha-conversa-"));
after(() => {
  rmSync(diretorio, { recursive: true, force: true });
});

test("lerConversaDoArquivo: lê JSONL comprimido e ignora a linha final incompleta", () => {
  const arquivo = join(diretorio, "sessao.jsonl");
  writeFileSync(arquivo, '{"role":"user","content":"mensagem válida"}\n{"role":"assistant"');
  assert.deepEqual(lerConversaDoArquivo(arquivo), [{ role: "user", content: "mensagem válida" }]);
  comprimirArquivo(arquivo);
  assert.deepEqual(lerConversaDoArquivo(arquivo), [{ role: "user", content: "mensagem válida" }]);
});

test("lerConversaDoArquivo: sem arquivo, não há entradas", () => {
  assert.deepEqual(lerConversaDoArquivo(undefined), []);
});

test("lerConversaDoArquivo: caminho informado sem arquivo, não há entradas", () => {
  assert.deepEqual(lerConversaDoArquivo(join(diretorio, "inexistente.jsonl")), []);
});
