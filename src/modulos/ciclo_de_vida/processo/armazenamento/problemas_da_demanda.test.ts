import assert from "node:assert/strict";
import { test } from "node:test";
import { bancoDeProblemasPosEncerramento, doMes, em } from "../../../../../apoio-testes/banco/banco_de_metricas.ts";
import { problemasEmLote } from "./problemas_da_demanda.ts";

test("os problemas das demandas em lote, e o período pelo instante do registro", () => {
  const banco = bancoDeProblemasPosEncerramento();
  assert.deepEqual(problemasEmLote(banco, { demandas: ["I-8"] }), [
    {
      demanda_id: "I-8",
      numero: 1,
      origem: "auditor",
      passo: "manual",
      descricao: "falhou",
      registrado_em: em("2026-12"),
      ticket_id: 1,
    },
  ]);
  const demandas = ["I-1", "I-2", "I-8", "I-11"];
  assert.deepEqual(
    problemasEmLote(banco, { demandas }).map((problema) => problema.demanda_id),
    ["I-1", "I-2", "I-8", "I-11"],
  );
  assert.deepEqual(
    problemasEmLote(banco, { demandas, periodo: doMes("2026-12") }).map((problema) => problema.demanda_id),
    ["I-1", "I-2", "I-8"],
  );
  assert.deepEqual(problemasEmLote(banco, { demandas: ["I-3"] }), []);
  assert.deepEqual(problemasEmLote(banco, { demandas: [] }), []);
});
