import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { classificarRespostaAPergunta, percentualDaParteNoTotal, type TipoDeResposta } from "./interacao_do_auditor.ts";

const OPCOES = ["A", "B", "C"];

const classificar = (escolhidas: string[], recomendada: string | null = "B"): TipoDeResposta =>
  classificarRespostaAPergunta({ opcoes: OPCOES, recomendada, escolhidas });

test("escolher a opção recomendada é `recomendada`", () => {
  assert.equal(classificar(["B"]), "recomendada");
});

test("escolher outra opção é `outra`", () => {
  assert.equal(classificar(["A"]), "outra");
});

test("digitar um texto fora das opções (Other) é `texto_livre`", () => {
  assert.equal(classificar(["quero outra coisa"]), "texto_livre");
});

test("sem recomendada, qualquer resposta é `sem_recomendacao`", () => {
  assert.equal(classificar(["A"], null), "sem_recomendacao");
  assert.equal(classificar(["texto"], null), "sem_recomendacao");
});

test("na múltipla escolha só a recomendada sozinha é `recomendada`", () => {
  assert.equal(classificar(["B", "B"]), "outra");
  assert.equal(classificar(["B", "A"]), "outra");
  assert.equal(classificar(["A", "C"]), "outra");
  assert.equal(classificar(["B", "texto"]), "texto_livre");
});

test("sem escolha a classificação é recusada com orientação", () => {
  assert.throws(() => classificar([]), ErroDeRegra);
});

test("o percentual da parte no total não existe quando não há total", () => {
  assert.equal(percentualDaParteNoTotal(1, 4), 25);
  assert.equal(percentualDaParteNoTotal(0, 4), 0);
  assert.equal(percentualDaParteNoTotal(0, 0), null);
});
