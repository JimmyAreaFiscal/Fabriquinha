/**
 * A consolidação da memória na batida do agendador: roda a cada batida mesmo com o despacho pausado, e a falha dela vai
 * ao registro de erros sem impedir o ciclo da batida.
 */
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { Configuracao, salvarConfiguracao } from "../../despacho/publico.ts";
import { ligarAgendadorDoDespacho } from "./agendador_do_despacho.ts";

function ligarComBatidaDeUmMinuto(t: TestContext, agendadorAtivo: boolean, consolidarMemoria: () => void) {
  const { banco } = abrirBancoTemporario();
  t.mock.timers.enable({ apis: ["setInterval"] });
  salvarConfiguracao(banco, Configuracao.parse({ agendadorAtivo, intervaloMin: 1 }));
  const erros: unknown[] = [];
  let ciclos = 0;
  const agendador = ligarAgendadorDoDespacho(
    banco,
    () => {
      ciclos += 1;
      return [];
    },
    relogioFixo("2026-10-02T00:30:00.000Z"),
    (erro) => erros.push(erro),
    true,
    () => Promise.resolve(),
    () => undefined,
    consolidarMemoria,
  );
  t.after(() => {
    agendador.parar();
    banco.close();
  });
  return { erros, ciclos: () => ciclos };
}

test("a batida aciona a consolidação com o despacho pausado, sem rodar o ciclo", (t) => {
  let consolidacoes = 0;
  const agendador = ligarComBatidaDeUmMinuto(t, false, () => {
    consolidacoes += 1;
  });
  t.mock.timers.tick(60_000);
  assert.equal(consolidacoes, 1);
  assert.equal(agendador.ciclos(), 0);
  assert.deepEqual(agendador.erros, []);
});

test("a falha da consolidação vai ao registro de erros e o ciclo da batida roda", (t) => {
  const agendador = ligarComBatidaDeUmMinuto(t, true, () => {
    throw new Error("banco indisponível");
  });
  t.mock.timers.tick(60_000);
  assert.deepEqual(
    agendador.erros.map((erro) => (erro as Error).message),
    ["banco indisponível"],
  );
  assert.equal(agendador.ciclos(), 1);
});
