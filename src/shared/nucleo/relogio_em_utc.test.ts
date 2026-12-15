/** A janela da consolidação com o servidor em UTC: o fuso é fixado antes de qualquer data. */
process.env.TZ = "UTC";

import assert from "node:assert/strict";
import { test } from "node:test";
import { estaNaJanelaDaConsolidacao } from "./relogio.ts";

test("estaNaJanelaDaConsolidacao: vale de 21h00 a 23h59 em Brasília, e não do fuso do servidor", () => {
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-02T00:00:00.000Z"), true);
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-02T00:30:00.000Z"), true);
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-02T02:59:59.000Z"), true);
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-02T03:00:00.000Z"), false);
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-02T23:59:00.000Z"), false);
  assert.equal(estaNaJanelaDaConsolidacao("2026-10-01T23:59:00.000Z"), false);
});
