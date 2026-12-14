/**
 * O fato da memória: o schema recusa texto vazio e a situação vira consulta FTS5 sem a pontuação virar sintaxe.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { consultaDaSituacao, NovoFato } from "./fato.ts";

const fato = {
  persona_id: 1,
  fato: "a migração quebrou",
  resultado: "o banco ficou inconsistente",
  conclusao: "rode a migração num banco copiado",
  justificativa: "o erro se repetiu",
  demanda_id: "I-1",
  em: "2026-10-01T12:00:00.000Z",
};

test("o fato novo apara o texto e recusa o campo vazio", () => {
  assert.equal(NovoFato.parse({ ...fato, fato: "  a migração quebrou  " }).fato, "a migração quebrou");
  for (const campo of ["fato", "resultado", "conclusao", "justificativa"]) {
    assert.throws(() => NovoFato.parse({ ...fato, [campo]: "  " }), campo);
  }
});

test("a situação vira palavras entre aspas ligadas por OR, sem a pontuação", () => {
  assert.equal(consultaDaSituacao("renomear coluna: SQLite-3?"), '"renomear" OR "coluna" OR "SQLite" OR "3"');
  assert.equal(consultaDaSituacao('aspas " e (parênteses)'), '"aspas" OR "e" OR "parênteses"');
});

test("a situação sem palavra nenhuma vira consulta vazia", () => {
  assert.equal(consultaDaSituacao(" ?! - "), "");
});
