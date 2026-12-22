import assert from "node:assert/strict";
import { test } from "node:test";
import {
  bancoDeProblemasPosEncerramento,
  doMes,
  origemDe,
} from "../../../../../../apoio-testes/banco/banco_de_metricas.ts";
import type { Recorte } from "../../nucleo/metrica.ts";
import { MetricaDeProblemasPosEncerramento } from "./metrica_de_problemas_pos_encerramento.ts";

const SEM_PROBLEMAS = {
  problemas: 0,
  demandas: 0,
  demandasEncerradas: 0,
  taxa: null,
  causas: { check_final: 0, integracao: 0, limpeza: 0, manual: 0 },
};

const calcular = (banco = bancoDeProblemasPosEncerramento(), recorte: Recorte = doMes("2026-12")) =>
  new MetricaDeProblemasPosEncerramento().calcular(origemDe(banco), recorte);

test("CA-1, CA-2 e CA-4: 3 problemas em 3 demandas, 30% das 10 encerradas e a quebra por passo", () => {
  assert.deepEqual(calcular(), {
    problemas: 3,
    demandas: 3,
    demandasEncerradas: 10,
    taxa: 30,
    causas: { check_final: 2, integracao: 0, limpeza: 0, manual: 1 },
  });
});

test("CA-3: o filtro de projeto conta só os problemas e as encerradas do projeto", () => {
  assert.deepEqual(calcular(undefined, { ...doMes("2026-12"), projeto: "aira-backend" }), {
    problemas: 2,
    demandas: 2,
    demandasEncerradas: 7,
    taxa: 29,
    causas: { check_final: 2, integracao: 0, limpeza: 0, manual: 0 },
  });
});

test("CA-5: o período sem problema vale 0, e sem encerramento a taxa é nula", () => {
  assert.deepEqual(calcular(undefined, doMes("2026-10")), SEM_PROBLEMAS);
});

test("o ticket de encerramento com `criado_em` entra no período em que foi criado, não no da última mudança de estado", () => {
  const banco = bancoDeProblemasPosEncerramento();
  banco.exec(
    "UPDATE ticket_demanda SET criado_em = '2026-12-02T12:00:00.000Z' WHERE demanda_id = 'I-11' AND ticket_id = 2",
  );
  assert.equal(calcular(banco).demandasEncerradas, 11);
  assert.equal(calcular(banco, doMes("2026-11")).demandasEncerradas, 0);
});

test("a demanda com dois problemas no período conta uma vez nas demandas, e o problema fora do período não conta", () => {
  const banco = bancoDeProblemasPosEncerramento();
  banco.exec(`INSERT INTO problema_demanda (demanda_id, numero, origem, passo, descricao, registrado_em, ticket_id)
    VALUES ('I-1', 2, 'fabriquinha', 'limpeza', 'sobrou', '2026-12-20T12:00:00.000Z', 1)`);
  assert.deepEqual(calcular(banco), {
    problemas: 4,
    demandas: 3,
    demandasEncerradas: 10,
    taxa: 30,
    causas: { check_final: 2, integracao: 0, limpeza: 1, manual: 1 },
  });
  assert.deepEqual(calcular(banco, doMes("2026-11")), {
    problemas: 1,
    demandas: 1,
    demandasEncerradas: 1,
    taxa: 100,
    causas: { check_final: 0, integracao: 1, limpeza: 0, manual: 0 },
  });
});
