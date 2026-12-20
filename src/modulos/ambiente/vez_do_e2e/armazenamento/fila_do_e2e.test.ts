import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { entrarNaFilaOuRenovar, type OcupanteDaVez, sairDaFila } from "./fila_do_e2e.ts";

const T1 = "2026-01-01T00:00:00.000Z";
const T2 = "2026-01-01T00:01:00.000Z";
const T3 = "2026-01-01T00:03:00.000Z";
const SEM_EXPIRAR = "2025-01-01T00:00:00.000Z";

const primeiro: OcupanteDaVez = { ocupante: "I-1.T1", origem: "verificacao" };
const segundo: OcupanteDaVez = { ocupante: "I-2.T1", origem: "agente" };

function bancoMigrado(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
}

test("quem chegou primeiro está à frente da fila, e renovar não muda a ordem", () => {
  const banco = bancoMigrado();
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", primeiro, T1, SEM_EXPIRAR), primeiro);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", segundo, T1, SEM_EXPIRAR), primeiro);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", primeiro, T2, SEM_EXPIRAR), primeiro);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", segundo, T2, SEM_EXPIRAR), primeiro);
});

test("cada projeto tem a sua fila", () => {
  const banco = bancoMigrado();
  entrarNaFilaOuRenovar(banco, "loja", primeiro, T1, SEM_EXPIRAR);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "outra", segundo, T1, SEM_EXPIRAR), segundo);
});

test("quem não renova desde o limite é descartado e a vez passa ao próximo da fila", () => {
  const banco = bancoMigrado();
  entrarNaFilaOuRenovar(banco, "loja", primeiro, T1, SEM_EXPIRAR);
  entrarNaFilaOuRenovar(banco, "loja", segundo, T2, SEM_EXPIRAR);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", segundo, T3, T2), segundo);
});

test("sair da fila passa a vez ao próximo e sair de novo não faz nada", () => {
  const banco = bancoMigrado();
  entrarNaFilaOuRenovar(banco, "loja", primeiro, T1, SEM_EXPIRAR);
  entrarNaFilaOuRenovar(banco, "loja", segundo, T1, SEM_EXPIRAR);
  sairDaFila(banco, "loja", primeiro);
  sairDaFila(banco, "loja", primeiro);
  assert.deepEqual(entrarNaFilaOuRenovar(banco, "loja", segundo, T2, SEM_EXPIRAR), segundo);
});
