import assert from "node:assert/strict";
import { test } from "node:test";
import type { FiltroDeSessoes, PedidoDasMetricasDeUso, ResumoDaSessao, UsoPorDono } from "../../../sessoes/publico.ts";
import {
  donoDoTicket,
  donosDosTickets,
  listarSessoesDosTickets,
  metricasDosTickets,
  ticketDoDono,
} from "./sessoes_dos_tickets.ts";

const TICKET = { demanda_id: "I-1", ticket_id: 12 };

test("o ticket vira o dono da sessão, no grupo da demanda, e volta o mesmo", () => {
  assert.deepEqual(donoDoTicket(TICKET), { tipo: "ticket", id: "I-1.T12", grupo: "I-1" });
  assert.deepEqual(ticketDoDono(donoDoTicket(TICKET)), TICKET);
});

test("o dono de outro tipo não é ticket, e o do tipo ticket sem ticket no id é recusado", () => {
  assert.equal(ticketDoDono({ tipo: "persona", id: "4" }), undefined);
  assert.throws(() => ticketDoDono({ tipo: "ticket", id: "I-1" }), /o dono I-1 da sessão não é um ticket/);
});

test("os donos das demandas são os tickets delas; sem demandas, os de qualquer uma", () => {
  assert.deepEqual(donosDosTickets(["I-1"]), { tipo: "ticket", grupos: ["I-1"] });
  assert.deepEqual(donosDosTickets(), { tipo: "ticket" });
});

test("a lista das sessões dos tickets pede só as deles e troca o dono pela demanda e o ticket", () => {
  const pedidos: (FiltroDeSessoes | undefined)[] = [];
  const sessao = { id: "s1", modo: "autonomo" as const, conversa_referencia: "c", execucoes: [] };
  const sessoes = {
    listar: (filtro?: FiltroDeSessoes): ResumoDaSessao[] => {
      pedidos.push(filtro);
      return [{ ...sessao, dono: donoDoTicket(TICKET) }];
    },
  };
  assert.deepEqual(listarSessoesDosTickets(sessoes, { demandas: ["I-1"], abertas: true }), [{ ...sessao, ...TICKET }]);
  listarSessoesDosTickets(sessoes);
  assert.deepEqual(pedidos, [
    { abertas: true, donos: { tipo: "ticket", grupos: ["I-1"] } },
    { donos: { tipo: "ticket" } },
  ]);
});

test("o Uso dos tickets vem por demanda e ticket, e o declarado, pela demanda", () => {
  const execucao = { id: "e1", sessao: "s1", inicio: "2026-01-01", falha: false, persona_id: null, duracaoMs: 5 };
  const declarado = { ferramenta: "claude-code", sessao: "externa", uso: {} as never };
  const usoPorExecucao: UsoPorDono["usoPorExecucao"] = new Map();
  const pedidos: PedidoDasMetricasDeUso[] = [];
  const sessoes = {
    metricas: (pedido: PedidoDasMetricasDeUso): UsoPorDono => {
      pedidos.push(pedido);
      return {
        execucoes: [{ ...execucao, dono: donoDoTicket(TICKET) }],
        usoPorExecucao,
        declarados: [{ ...declarado, grupo: "I-1" }],
      };
    },
  };
  assert.deepEqual(metricasDosTickets(sessoes, { demandas: ["I-1"], periodo: {} }), {
    execucoes: [{ ...execucao, ...TICKET }],
    usoPorExecucao,
    declarados: [{ ...declarado, demanda_id: "I-1" }],
  });
  assert.deepEqual(pedidos, [{ tipo: "ticket", grupos: ["I-1"], periodo: {} }]);
});
