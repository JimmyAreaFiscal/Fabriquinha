import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import type { EventoDeMensagemLivre, EventoDeRespostaAPergunta } from "../nucleo/interacao_do_auditor.ts";
import { gravarEventoDeInteracao, lerEventosDeInteracao } from "./eventos_de_interacao.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const resposta = (sobre: Partial<EventoDeRespostaAPergunta> = {}): EventoDeRespostaAPergunta => ({
  tipo: "resposta_a_pergunta",
  sessao: "s1",
  etapa: "planejar",
  projeto: "loja",
  demanda: "I-1",
  instante: "2026-12-01T10:00:00.000Z",
  pergunta: "Qual caminho?",
  recomendada: "B",
  tipoDeResposta: "recomendada",
  ...sobre,
});

const mensagem = (sobre: Partial<EventoDeMensagemLivre> = {}): EventoDeMensagemLivre => ({
  tipo: "mensagem_livre",
  sessao: "s1",
  etapa: "planejar",
  projeto: "loja",
  demanda: "I-1",
  instante: "2026-12-01T11:00:00.000Z",
  ...sobre,
});

const PERIODO = { de: "2026-12-01T00:00:00.000Z", ate: "2026-12-02T00:00:00.000Z" };

test("grava os dois tipos de evento e lê de volta do mais antigo ao mais novo", () => {
  const { banco } = abrirBancoTemporario();
  const maisNovo = mensagem();
  const maisAntigo = resposta({ recomendada: null, tipoDeResposta: "sem_recomendacao" });

  assert.equal(gravarEventoDeInteracao(banco, maisNovo), true);
  assert.equal(gravarEventoDeInteracao(banco, maisAntigo), true);

  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), [maisAntigo, maisNovo]);
});

test("a leitura filtra por período, com o fim exclusivo, e por projeto", () => {
  const { banco } = abrirBancoTemporario();
  const dentro = resposta();
  const outroProjeto = resposta({ projeto: "blog", demanda: "I-2" });
  gravarEventoDeInteracao(banco, dentro);
  gravarEventoDeInteracao(banco, outroProjeto);
  gravarEventoDeInteracao(banco, resposta({ instante: "2026-11-30T23:59:59.999Z" }));
  gravarEventoDeInteracao(banco, resposta({ instante: PERIODO.ate }));

  assert.deepEqual(lerEventosDeInteracao(banco, { ...PERIODO, projeto: "loja" }), [dentro]);
  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), [dentro, outroProjeto]);
  assert.deepEqual(lerEventosDeInteracao(banco, { ...PERIODO, projeto: "inexistente" }), []);
});

test("sem evento a leitura devolve lista vazia", () => {
  const { banco } = abrirBancoTemporario();
  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), []);
});

test("a gravação nunca lança: com a tabela indisponível devolve false e registra no log do serviço", (t) => {
  const { banco } = abrirBancoTemporario();
  banco.exec("DROP TABLE eventos_de_interacao");
  const noLog = t.mock.method(console, "error", () => undefined);

  assert.equal(gravarEventoDeInteracao(banco, resposta()), false);
  assert.equal(noLog.mock.callCount(), 1);
});

test("a gravação de um evento inválido para a tabela não lança", (t) => {
  const { banco } = abrirBancoTemporario();
  t.mock.method(console, "error", () => undefined);

  assert.equal(gravarEventoDeInteracao(banco, mensagem({ projeto: "" })), false);
  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), []);
});
