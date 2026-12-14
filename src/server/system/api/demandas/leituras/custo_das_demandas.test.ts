import assert from "node:assert/strict";
import { test } from "node:test";
import type { PedidoDasMetricas, ResumoDaDemanda } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { conclusoesDasArquivadas, custosDasDemandas } from "./custo_das_demandas.ts";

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

test("demanda arquivada sem data de conclusão gravada nem ticket concluído fica fora da média", () => {
  const custos = custosDasDemandas(
    [{ id: "I-2", projeto: "loja" }],
    [pedido("I-1", "loja", "arquivada", null, "2026-06-01T00:00:00.000Z")],
    new Map([["I-1", 4]]),
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(custos.get("I-2"), { conhecido: 0 });
});

test("demanda arquivada entra na média pela data do último ticket concluído, não pela do arquivamento", () => {
  const instante = "2026-06-15T00:00:00.000Z";
  const pedidos = [
    pedido("I-1", "loja", "arquivada", null, "2026-06-14T00:00:00.000Z"),
    pedido("I-3", "loja", "arquivada", null, "2026-06-14T00:00:00.000Z"),
  ];
  const conclusoes = new Map([
    ["I-1", "2026-06-01T00:00:00.000Z"],
    ["I-3", "2025-05-01T00:00:00.000Z"],
  ]);
  const custos = custosDasDemandas(
    [{ id: "I-2", projeto: "loja" }],
    pedidos,
    new Map([
      ["I-1", 4],
      ["I-3", 100],
    ]),
    instante,
    conclusoes,
  );
  assert.deepEqual(custos.get("I-2"), { conhecido: 0, media_do_projeto: 4 });
});

test("conclusoesDasArquivadas traz o instante do último ticket concluído e ignora a demanda sem ele", () => {
  const ticket = (estado: string, estado_alterado_em: string) => ({ estado, estado_alterado_em });
  const resumo = (id: string, tickets: object[]) => ({ demanda: { id }, tickets }) as unknown as ResumoDaDemanda;
  const conclusoes = conclusoesDasArquivadas([
    resumo("I-1", [
      ticket("concluido", "2026-05-01T00:00:00.000Z"),
      ticket("concluido", "2026-06-01T00:00:00.000Z"),
      ticket("cancelado", "2026-07-01T00:00:00.000Z"),
    ]),
    resumo("I-2", [ticket("cancelado", "2026-06-01T00:00:00.000Z")]),
  ]);
  assert.deepEqual([...conclusoes], [["I-1", "2026-06-01T00:00:00.000Z"]]);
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
