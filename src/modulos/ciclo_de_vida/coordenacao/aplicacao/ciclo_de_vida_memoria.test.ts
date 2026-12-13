/**
 * A montagem do Ciclo de Vida liga a memória das personas à condução: a reprovação decidida pelo Auditor chega como
 * entrada pendente na persona que fez o trabalho reprovado.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { cenarioDePlanejamento } from "../../../../../apoio-testes/cenarios/cenario_de_planejamento.ts";
import { cicloDeVidaDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { listarEntradasDaPersona } from "../../../sessoes/publico.ts";

test("a reprovação do gate do planejamento decidida pelo ciclo grava a entrada na persona do planejar", async () => {
  const { banco } = cenarioDePlanejamento({
    estado: "gate_planejamento",
    estadoDoTicket: "em_execucao",
    comPlano: true,
  });
  banco.exec(`INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia)
    VALUES ('s-1', 'I-1', 1, 'autonomo', 'c')`);
  banco.exec(`INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, persona_id)
    VALUES ('e-1', 's-1', '2026-01-01T00:00:00.000Z', 0, 1)`);

  await cicloDeVidaDeTeste(banco).decidir({
    gate: "gate_planejamento",
    demanda: "I-1",
    entrada: { resultado: "reprovado", motivo: "falta o caso de erro" },
  });

  assert.deepEqual(
    listarEntradasDaPersona(banco, 1).map(({ fonte, texto, demanda_id }) => [fonte, texto, demanda_id]),
    [["reprovacao_gate", "falta o caso de erro", "I-1"]],
  );
});
