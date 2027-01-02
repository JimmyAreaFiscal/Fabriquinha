/**
 * A montagem do Ciclo de Vida: o "Executar agora" com a liberação de Demandas, a montagem sem a gestão de Ambientes, a
 * subida, que mata os processos da instância anterior pelas Sessões antes de falhar os tickets sem processo, e a faxina
 * das demandas terminais, que a subida e a batida do agendador rodam.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { registrarDependencia } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { cicloDeVidaDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { comSessoesDoTicket, motorDoBanco, donoDoTicket } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import { recuperarAposReinicio } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { demandasDoCicloDeVida, montarCicloDeVidaDoBanco } from "../../../../server/system/banco_da_fabriquinha.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { modulosDoCicloDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { montarRepositorio } from "../../../repositorio/publico.ts";
import { montarSessoesDeAgente, type SessoesDeAgente } from "../../../sessoes/publico.ts";
import { AUDITOR, Endereco } from "../../etapas/publico.ts";
import { Configuracao, salvarConfiguracao } from "../../despacho/publico.ts";
import { ligarAgendadorDoDespacho } from "./agendador_do_despacho.ts";
import { montarCicloDeVida } from "./ciclo_de_vida.ts";

test("o Executar agora só aceita o planejar do pedido cujas predecessoras concluíram", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "gate_planejamento"));
  gravarAgregadoPronto(banco, agregadoNoEstado("I-2", "planejar"));
  banco.prepare("UPDATE demanda SET enviada = 0 WHERE id = 'I-2'").run();
  registrarDependencia(banco, "I-2", "I-1");
  banco.prepare("UPDATE demanda SET enviada = 1 WHERE id = 'I-2'").run();
  assert.deepEqual(demandasDoCicloDeVida(banco).predecessorasPendentes(["I-2"]), new Map([["I-2", ["I-1"]]]));
  assert.deepEqual(cicloDeVidaDeTeste(banco).executarAgora({ demanda_id: "I-2", ticket_id: 2 }), {
    tipo: "dependencia_pendente",
    aguarda: [Endereco.daDemanda("I-1")],
  });
  banco.close();
});

test("o Executar agora do encerramento à espera do merge humano devolve a conferência do PR final, que rejeita com o erro", async () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const agregado = agregadoNoEstado("I-1", "encerrar_demanda");
  gravarAgregadoPronto(banco, {
    ...agregado,
    encerramento: {
      demanda_id: "I-1",
      branch: "fabriquinha/I-1",
      base: "main",
      sha_verificado: "abc",
      aguardando_merge_humano: true,
      limpeza_pendente: [],
    },
  });
  const conferencia = cicloDeVidaDeTeste(banco).executarAgora({ demanda_id: "I-1", ticket_id: 5 });
  assert.ok(conferencia instanceof Promise);
  await assert.rejects(conferencia, /o projeto loja não tem configuração do SDLC/);
  banco.close();
});

test("sem a gestão de Ambientes, a montagem recusa interromper a execução aberta da demanda cancelada", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "planejar"));
  const ref = { demanda_id: "I-1", ticket_id: 1 };
  comSessoesDoTicket(banco, ref, (x) => ({
    ...x,
    sessoes: [{ id: "s1", dono: donoDoTicket(ref), modo: "autonomo", conversa_referencia: "c" }],
    execucoes: [{ id: "e-s1", trabalho_id: "s1", inicio: "2026-01-01T00:00:00.000Z", falha: false }],
  }));
  const cascata = montarCicloDeVidaDoBanco(banco).cancelar("I-1", [], AUDITOR);
  assert.deepEqual(cascata.canceladas, ["I-1"]);
  assert.throws(() => {
    cascata.interromperExecucoes();
  }, /não tem a gestão de Ambientes/);
  banco.close();
});

test("a subida mata os processos da instância anterior pelas Sessões e devolve as Sessões montadas", async (t) => {
  const { banco } = abrirBancoTemporario();
  const matarOsProcessos = t.mock.method(motorDoBanco(banco), "matarProcessosDaInstanciaAnterior", () =>
    Promise.resolve(),
  );
  const sessoes = await recuperarAposReinicio(banco);
  assert.deepEqual(matarOsProcessos.mock.calls[0]?.arguments, [banco]);
  assert.deepEqual(sessoes.listar(), []);
  banco.close();
});

test("os estados vêm na ordem pedida, sem as demandas que não têm processo", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "planejar"));
  gravarAgregadoPronto(banco, agregadoNoEstado("I-2", "gate_planejamento"));
  const estados = montarCicloDeVidaDoBanco(banco).estados(["I-2", "I-9", "I-1"]);
  assert.deepEqual(
    [...estados].map(([id, { estado }]) => [id, estado]),
    [
      ["I-2", "gate_planejamento"],
      ["I-1", "planejar"],
    ],
  );
  banco.close();
});

function saidaDaDemandaConcluida(banco: DatabaseSync, raiz: string): string {
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "concluida"));
  const ref = { demanda_id: "I-1", ticket_id: 1 };
  comSessoesDoTicket(banco, ref, (x) => ({
    ...x,
    sessoes: [{ id: "s1", dono: donoDoTicket(ref), modo: "autonomo", conversa_referencia: "c" }],
    execucoes: [
      {
        id: "e1",
        trabalho_id: "s1",
        inicio: "2026-01-01T00:00:00.000Z",
        fim: "2026-01-01T00:00:00.000Z",
        falha: false,
      },
    ],
  }));
  const saida = join(raiz, "execucoes", "E-e1", "saida");
  mkdirSync(saida, { recursive: true });
  writeFileSync(join(saida, "lib.rlib"), "1234");
  return saida;
}

async function subirComALog(
  banco: DatabaseSync,
  erros: unknown[],
  antesDeServir: (sessoes: SessoesDeAgente) => void = () => undefined,
) {
  const { ambientes } = modulosDoCicloDeTeste(banco);
  return montarCicloDeVida({
    banco,
    demandas: demandasDoCicloDeVida,
    repositorio: montarRepositorio({ banco }),
    ambientes,
    registrarErro: (erro) => erros.push(erro),
    subirSessoes: async (subida) => {
      const sessoes = await montarSessoesDeAgente({ banco, ambientes, subida });
      antesDeServir(sessoes);
      return sessoes;
    },
  });
}

test("a batida do agendador roda a faxina das demandas terminais junto do ciclo", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const { banco, raiz } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const erros: unknown[] = [];
  const ciclo = await subirComALog(banco, erros);
  await setImmediate();
  const saida = saidaDaDemandaConcluida(banco, raiz);
  salvarConfiguracao(banco, Configuracao.parse({ agendadorAtivo: true, intervaloMin: 1 }));
  t.mock.timers.tick(60_000);
  await ciclo.parar();
  assert.equal(existsSync(saida), false);
  assert.deepEqual(erros, ["faxina das demandas terminais: 1 demandas limpas (I-1), 4 bytes liberados"]);
  banco.close();
});

test("a falha da leitura da faxina vai ao log do serviço sem derrubar a subida", async (t) => {
  const { banco, raiz } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const saida = saidaDaDemandaConcluida(banco, raiz);
  const erros: unknown[] = [];
  const ciclo = await subirComALog(banco, erros, (sessoes) => {
    t.mock.method(sessoes, "listar", () => {
      throw new Error("leitura indisponível");
    });
  });
  await ciclo.parar();
  assert.deepEqual(
    erros.map((erro) => (erro as Error).message),
    ["leitura indisponível"],
  );
  assert.equal(existsSync(saida), true);
  banco.close();
});

test("a previsão dos gates sai do Ciclo de Vida e vale até passarem dez minutos", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "planejar"));
  const cicloDeVida = montarCicloDeVidaDoBanco(banco);
  const previsao = cicloDeVida.previsaoDosGates();
  assert.deepEqual(previsao.demandas, [
    { demanda: "I-1", semPrevisao: "ainda não há histórico de alguma etapa do caminho" },
  ]);
  assert.equal(cicloDeVida.previsaoDosGates(), previsao);
  banco.close();
});

test("o agendador recalcula a previsão a cada dez minutos, registra o erro do cálculo e para junto com ele", (t) => {
  const { banco } = abrirBancoTemporario();
  t.mock.timers.enable({ apis: ["setInterval"] });
  const erros: unknown[] = [];
  let calculos = 0;
  const agendador = ligarAgendadorDoDespacho(
    banco,
    () => [],
    relogioFixo("2026-01-01T00:00:00.000Z"),
    (erro) => erros.push(erro),
    true,
    () => Promise.resolve(),
    () => {
      calculos += 1;
      if (calculos === 2) throw new Error("falhou o cálculo");
    },
    () => undefined,
  );
  t.mock.timers.tick(9 * 60_000);
  assert.equal(calculos, 0);
  t.mock.timers.tick(60_000);
  assert.equal(calculos, 1);
  t.mock.timers.tick(10 * 60_000);
  assert.equal(calculos, 2);
  assert.deepEqual(
    erros.map((erro) => (erro as Error).message),
    ["falhou o cálculo"],
  );
  agendador.parar();
  t.mock.timers.tick(20 * 60_000);
  assert.equal(calculos, 2);
  banco.close();
});
