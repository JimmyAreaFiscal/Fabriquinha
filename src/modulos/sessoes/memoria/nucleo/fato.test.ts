/**
 * O fato da memória: o schema recusa texto vazio e a comparação usa o fato e a conclusão.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { NovoFato, textoComparavelDoFato } from "./fato.ts";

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

test("o texto comparável é o fato seguido da conclusão", () => {
  assert.equal(textoComparavelDoFato(fato), "a migração quebrou rode a migração num banco copiado");
});
