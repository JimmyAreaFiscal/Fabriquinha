/** O estado do Processo no banco: a origem das ações do Auditor e as leituras em lote, sem o agregado. */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { bancoDaDemanda, bancoDoPeriodo, doMes, em } from "../../../../../apoio-testes/banco/banco_de_metricas.ts";
import {
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import type { AgregadoDemanda } from "../nucleo/agregado/agregado_demanda.ts";
import type { Decisao } from "../nucleo/gate.ts";
import { registrarDemanda } from "../nucleo/transicoes/transicoes_demanda.ts";
import { apagarDesenvolvimentoDasDemandas, carregarDemanda, comDemanda } from "./agregado_da_demanda.ts";
import { decisoesEmLote, tentativasReprovadasEmLote } from "./estado_do_processo.ts";

const VIA = { ferramenta: "claude-code", sessao: "S1" };

const demandaGravada = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco);
  cadastrarProjetoLoja(banco);
  const autor = { tipo: "externo" as const, ferramenta: "claude", sessao: "s" };
  const pedido = { id: "I-1", projeto: "loja", titulo: "t", tipo: "funcionalidade", descricao: "d" };
  gravarAgregadoPronto(banco, registrarDemanda(pedido, autor, { agora: em("2026-01") }));
  return banco;
};

const aprovacao = (decisao_id: number, por: Decisao["por"]): Decisao => ({
  demanda_id: "I-1",
  ticket_id: 1,
  decisao_id,
  gate: "gate_demanda",
  resultado: "aprovado",
  por,
  em: em("2026-01"),
});

test("a origem da Decisão e as ações externas voltam do banco; sem origem, o Auditor volta sem `via`", () => {
  const banco = demandaGravada();
  assert.equal("acoes_externas" in carregarDemanda(banco, "I-1"), false);
  const decisoes = [aprovacao(1, { tipo: "auditor", via: VIA }), aprovacao(2, { tipo: "auditor" })];
  const acoes_externas: AgregadoDemanda["acoes_externas"] = [
    { demanda_id: "I-1", numero: 1, acao: "reabrir", ticket_id: 1, ...VIA, em: em("2026-01") },
    { demanda_id: "I-1", numero: 2, acao: "cancelar", ...VIA, em: em("2026-02") },
  ];
  comDemanda(banco, "I-1", (ag) => ({ ...ag, decisoes, acoes_externas }));
  const lida = carregarDemanda(banco, "I-1");
  assert.deepEqual(lida.decisoes, decisoes);
  assert.deepEqual(lida.acoes_externas, acoes_externas);

  apagarDesenvolvimentoDasDemandas(banco, ["I-1"]);
  assert.deepEqual(banco.prepare("SELECT * FROM acao_externa_demanda").all(), []);
});

test("as Decisões das demandas em lote, com o resultado, a nota e o instante, e o período pelo instante", () => {
  const banco = bancoDoPeriodo();
  assert.deepEqual(decisoesEmLote(banco, { demandas: ["I-1"] }), [
    { demanda_id: "I-1", ticket_id: 1, resultado: "reprovado", nota: null, em: em("2026-02") },
    { demanda_id: "I-1", ticket_id: 2, resultado: "aprovado", nota: 4, em: em("2026-02") },
    { demanda_id: "I-1", ticket_id: 2, resultado: "aprovado", nota: 5, em: em("2026-02") },
  ]);
  assert.equal(decisoesEmLote(banco, { demandas: ["I-1"], periodo: doMes("2026-02") }).length, 3);
  assert.deepEqual(decisoesEmLote(banco, { demandas: ["I-1"], periodo: doMes("2026-03") }), []);
  assert.deepEqual(decisoesEmLote(banco, { demandas: ["I-3"] }), []);
});

test("as Tentativas reprovadas das demandas em lote, só com o ticket, e o período pelo início", () => {
  const banco = bancoDaDemanda();
  banco.exec(`INSERT INTO tentativa (demanda_id, ticket_id, numero, inicio, fim, resultado_tipo)
    VALUES ('I-1', 4, 1, '2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z', 'sucesso')`);
  assert.deepEqual(tentativasReprovadasEmLote(banco, { demandas: ["I-1"] }), [
    { demanda_id: "I-1", ticket_id: 2, inicio: "2026-01-01T00:00:00.000Z" },
  ]);
  assert.deepEqual(tentativasReprovadasEmLote(banco, { demandas: ["I-1"], periodo: doMes("2026-02") }), []);
  assert.deepEqual(tentativasReprovadasEmLote(banco, { demandas: [] }), []);
});
