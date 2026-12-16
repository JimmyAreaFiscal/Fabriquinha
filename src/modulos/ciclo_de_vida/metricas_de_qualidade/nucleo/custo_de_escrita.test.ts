import assert from "node:assert/strict";
import { test } from "node:test";
import { custoDeEscreverTokens, tokensEstimadosDoTexto } from "./custo_de_escrita.ts";

test("os tokens do texto são estimados pelo tamanho dele, arredondados para cima", () => {
  assert.equal(tokensEstimadosDoTexto(0), 0);
  assert.equal(tokensEstimadosDoTexto(4), 1);
  assert.equal(tokensEstimadosDoTexto(5), 2);
  assert.equal(tokensEstimadosDoTexto(4000), 1000);
});

test("o custo de escrever é a quantidade de tokens pelo preço de saída do modelo por milhão", () => {
  assert.equal(custoDeEscreverTokens(1_000_000, 10), 10);
  assert.equal(custoDeEscreverTokens(1500, 20), 0.03);
  assert.equal(custoDeEscreverTokens(0, 20), 0);
});
