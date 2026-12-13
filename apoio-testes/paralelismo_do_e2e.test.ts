import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularWorkersDoE2e } from "./paralelismo_do_e2e.ts";

test("com 4 CPUs disponíveis num host que mostra 16, o cálculo parte de 4 e não de 16", () => {
  const cpusDisponiveis = 4;
  assert.equal(calcularWorkersDoE2e(cpusDisponiveis), 2);
  assert.equal(calcularWorkersDoE2e(cpusDisponiveis, 1), 4);
});

test("com 1 CPU disponível o resultado é 1, qualquer que seja a fração", () => {
  assert.equal(calcularWorkersDoE2e(1), 1);
  assert.equal(calcularWorkersDoE2e(1, 0.25), 1);
  assert.equal(calcularWorkersDoE2e(1, 1), 1);
});
