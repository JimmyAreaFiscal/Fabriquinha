/**
 * A entrada bruta da memória: o texto vem sem as bordas em branco, e a fonte e o texto vazio são recusados.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { NovaEntradaDaMemoria } from "./entrada.ts";

const T = "2026-10-01T12:00:00.000Z";
const entrada = { persona_id: 1, fonte: "aprendizado", texto: "rode a fitness", demanda_id: "I-1", em: T };

test("a entrada vale com o mínimo, o texto sem as bordas e os endereços de origem opcionais", () => {
  assert.deepEqual(NovaEntradaDaMemoria.parse({ ...entrada, texto: "  rode a fitness\n" }), entrada);
  const completa = { ...entrada, rodada_id: 2, ticket_id: 3, execucao_id: "E-1" };
  assert.deepEqual(NovaEntradaDaMemoria.parse(completa), completa);
});

test("a fonte fora das três, o texto vazio e a persona inválida são recusados", () => {
  for (const invalida of [{ fonte: "feedback" }, { texto: "  " }, { persona_id: 0 }, { demanda_id: "" }]) {
    assert.throws(() => NovaEntradaDaMemoria.parse({ ...entrada, ...invalida }));
  }
});
