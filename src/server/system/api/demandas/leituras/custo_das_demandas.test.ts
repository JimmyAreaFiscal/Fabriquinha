import assert from "node:assert/strict";
import { test } from "node:test";
import type { PedidoDasMetricas } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { custosDasDemandas } from "./custo_das_demandas.ts";

const pedido = (
  id: string,
  projeto: string,
  estado: string,
  concluidaEm: string | null,
  estadoAlteradoEm = "2026-06-01T00:00:00.000Z",
): PedidoDasMetricas => ({
  id,
  projeto,
  titulo: id,
  estado,
  estadoAlteradoEm,
  criadaEm: null,
  concluidaEm,
});

test("o custo conhecido por demanda e a média concluída ficam separados por projeto", () => {
  const custos = custosDasDemandas(
    [
      { id: "I-1", projeto: "loja" },
      { id: "I-2", projeto: "loja" },
      { id: "I-3", projeto: "site" },
    ],
    [
      pedido("I-1", "loja", "concluida", "2026-06-01T00:00:00.000Z"),
      pedido("I-2", "loja", "concluida", "2026-05-01T00:00:00.000Z"),
      pedido("I-3", "site", "concluida", "2026-04-01T00:00:00.000Z"),
    ],
    new Map([
      ["I-1", 2],
      ["I-2", 4],
      ["I-3", 10],
    ]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(
    [...custos],
    [
      ["I-1", { conhecido: 2, media_do_projeto: 3 }],
      ["I-2", { conhecido: 4, media_do_projeto: 3 }],
      ["I-3", { conhecido: 10, media_do_projeto: 10 }],
    ],
  );
});

test("a janela considera os últimos doze meses e exclui canceladas e concluídas antigas", () => {
  const custos = custosDasDemandas(
    [{ id: "I-4", projeto: "loja" }],
    [
      pedido("I-1", "loja", "concluida", "2025-06-15T00:00:00.000Z"),
      pedido("I-2", "loja", "concluida", "2025-05-15T00:00:00.000Z"),
      pedido("I-3", "loja", "cancelada", "2026-06-01T00:00:00.000Z"),
    ],
    new Map([
      ["I-1", 2],
      ["I-2", 100],
      ["I-3", 50],
    ]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-4"), { conhecido: 0, media_do_projeto: 2 });
});

test("sem histórico concluído no período, o custo conhecido é zero e a média fica ausente", () => {
  const custos = custosDasDemandas(
    [{ id: "I-1", projeto: "loja" }],
    [pedido("I-2", "loja", "concluida", "2025-05-14T00:00:00.000Z")],
    new Map(),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-1"), { conhecido: 0 });
});

test("demanda concluída sem custo conhecido contribui com zero para a média", () => {
  const custos = custosDasDemandas(
    [{ id: "I-2", projeto: "loja" }],
    [pedido("I-1", "loja", "concluida", "2026-06-01T00:00:00.000Z")],
    new Map(),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-2"), { conhecido: 0, media_do_projeto: 0 });
});

test("demanda concluída sem data de conclusão gravada usa a última mudança de estado", () => {
  const custos = custosDasDemandas(
    [{ id: "I-3", projeto: "loja" }],
    [
      pedido("I-1", "loja", "concluida", null, "2026-06-01T00:00:00.000Z"),
      pedido("I-2", "loja", "concluida", null, "2025-05-01T00:00:00.000Z"),
    ],
    new Map([
      ["I-1", 2],
      ["I-2", 100],
    ]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-3"), { conhecido: 0, media_do_projeto: 2 });
});

test("demanda arquivada sem data de conclusão gravada fica fora da média: a última mudança é o arquivamento", () => {
  const custos = custosDasDemandas(
    [{ id: "I-2", projeto: "loja" }],
    [pedido("I-1", "loja", "arquivada", null, "2026-06-01T00:00:00.000Z")],
    new Map([["I-1", 4]]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-2"), { conhecido: 0 });
});

test("demanda arquivada depois de concluir contribui para a média", () => {
  const custos = custosDasDemandas(
    [{ id: "I-2", projeto: "loja" }],
    [pedido("I-1", "loja", "arquivada", "2026-06-01T00:00:00.000Z")],
    new Map([["I-1", 4]]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-2"), { conhecido: 0, media_do_projeto: 4 });
});
