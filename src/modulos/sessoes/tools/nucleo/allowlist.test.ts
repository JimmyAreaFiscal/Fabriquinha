import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { exigirNomesDeFerramentasPreenchidos } from "./allowlist.ts";

test("CA-3: a allowlist com um nome vazio é recusada com erro de regra", () => {
  assert.throws(() => {
    exigirNomesDeFerramentasPreenchidos(["read", ""]);
  }, ErroDeRegra);
  assert.throws(() => {
    exigirNomesDeFerramentasPreenchidos(["  "]);
  }, ErroDeRegra);
});

test("a allowlist de hoje e a vazia passam", () => {
  exigirNomesDeFerramentasPreenchidos(["read", "bash", "edit", "write", "perguntar", "Agent"]);
  exigirNomesDeFerramentasPreenchidos([]);
});
