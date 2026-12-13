import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { em, ticket } from "../../../../../../apoio-testes/cenarios/cenario_do_inicio.ts";
import {
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../../banco_da_fabriquinha.ts";
import { pendenciasDasDemandas } from "./pendencias.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const agora = relogioFixo("2026-01-02T00:00:00.000Z").agora();

function demandaComTicketFalho(banco: DatabaseSync, id: string, minuto: number, estado = "encerrar_demanda"): void {
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda(id, estado, {
      tickets: [ticket(id, 1, "encerrar_demanda", "falhou", { estado_alterado_em: em(minuto) })],
    }),
  );
}

function dependencia(banco: DatabaseSync, dependente: string, predecessora: string): void {
  banco
    .prepare("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES (?, ?)")
    .run(dependente, predecessora);
}

function destravaPorDemanda(banco: DatabaseSync): [string, number][] {
  const cicloDeVida = montarCicloDeVidaDoBanco(banco);
  return pendenciasDasDemandas(
    cicloDeVida,
    montarDemandasDoBanco(banco),
    cicloDeVida.andamentos({ soNaoTerminadas: true }),
    [],
    () => undefined,
    agora,
  ).map((p) => [p.demanda, p.destrava]);
}

function bancoDeDemandas(): DatabaseSync {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  return banco;
}

test("destrava conta as dependentes diretas e indiretas não terminadas e vem antes da pendência mais antiga", () => {
  const banco = bancoDeDemandas();
  demandaComTicketFalho(banco, "I-1", 1);
  demandaComTicketFalho(banco, "I-2", 2);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-3", "entender_e_desenhar"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-4", "entender_e_desenhar"));
  dependencia(banco, "I-3", "I-2");
  dependencia(banco, "I-4", "I-3");
  assert.deepEqual(destravaPorDemanda(banco), [
    ["I-2", 2],
    ["I-1", 0],
  ]);
});

test("destrava não conta as dependentes concluídas nem canceladas", () => {
  const banco = bancoDeDemandas();
  demandaComTicketFalho(banco, "I-1", 1);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-2", "concluida"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-3", "cancelada"));
  dependencia(banco, "I-2", "I-1");
  dependencia(banco, "I-3", "I-1");
  assert.deepEqual(destravaPorDemanda(banco), [["I-1", 0]]);
});

test("no empate de destrava, a espera mais antiga vem primeiro e a mesma demanda leva o mesmo número", () => {
  const banco = bancoDeDemandas();
  demandaComTicketFalho(banco, "I-1", 5);
  demandaComTicketFalho(banco, "I-2", 3);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-3", "entender_e_desenhar"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-4", "entender_e_desenhar"));
  dependencia(banco, "I-3", "I-1");
  dependencia(banco, "I-4", "I-2");
  assert.deepEqual(destravaPorDemanda(banco), [
    ["I-2", 1],
    ["I-1", 1],
  ]);
});
