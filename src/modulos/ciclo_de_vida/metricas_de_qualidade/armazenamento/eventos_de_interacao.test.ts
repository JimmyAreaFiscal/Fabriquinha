import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import type { EventoDeAberturaDeArtefato, EventoDeFimDeArtefato } from "../nucleo/abertura_de_artefato.ts";
import type { EventoDeMensagemLivre, EventoDeRespostaAPergunta } from "../nucleo/interacao_do_auditor.ts";
import { registrarEventoDeInteracao, lerEventosDeArtefato, lerEventosDeInteracao } from "./eventos_de_interacao.ts";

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

const abertura = (sobre: Partial<EventoDeAberturaDeArtefato> = {}): EventoDeAberturaDeArtefato => ({
  tipo: "abertura_de_artefato",
  projeto: "loja",
  demanda: "I-1",
  instante: "2026-12-01T12:00:00.000Z",
  tipoDeArtefato: "desenho_solucao",
  rodada: "I-1.R1",
  anexo: "a".repeat(64),
  classe: "html",
  ...sobre,
});

const fim = (sobre: Partial<EventoDeFimDeArtefato> = {}): EventoDeFimDeArtefato => ({
  ...abertura(),
  tipo: "fim_de_artefato",
  instante: "2026-12-01T12:00:05.000Z",
  ...sobre,
});

const PERIODO = { de: "2026-12-01T00:00:00.000Z", ate: "2026-12-02T00:00:00.000Z" };

test("grava os dois tipos de evento e lê de volta do mais antigo ao mais novo", () => {
  const { banco } = abrirBancoTemporario();
  const maisNovo = mensagem();
  const maisAntigo = resposta({ recomendada: null, tipoDeResposta: "sem_recomendacao" });

  assert.equal(registrarEventoDeInteracao(banco, maisNovo), true);
  assert.equal(registrarEventoDeInteracao(banco, maisAntigo), true);

  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), [maisAntigo, maisNovo]);
});

test("a leitura filtra por período, com o fim exclusivo, e por projeto", () => {
  const { banco } = abrirBancoTemporario();
  const dentro = resposta();
  const outroProjeto = resposta({ projeto: "blog", demanda: "I-2" });
  registrarEventoDeInteracao(banco, dentro);
  registrarEventoDeInteracao(banco, outroProjeto);
  registrarEventoDeInteracao(banco, resposta({ instante: "2026-11-30T23:59:59.999Z" }));
  registrarEventoDeInteracao(banco, resposta({ instante: PERIODO.ate }));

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

  assert.equal(registrarEventoDeInteracao(banco, resposta()), false);
  assert.equal(noLog.mock.callCount(), 1);
});

test("a gravação de um evento inválido para a tabela não lança", (t) => {
  const { banco } = abrirBancoTemporario();
  t.mock.method(console, "error", () => undefined);

  assert.equal(registrarEventoDeInteracao(banco, mensagem({ projeto: "" })), false);
  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), []);
});

test("grava a abertura e o fim de artefato, e cada leitura devolve só os eventos do seu tipo", () => {
  const { banco } = abrirBancoTemporario();
  const dados: EventoDeFimDeArtefato = {
    tipo: "fim_de_artefato",
    projeto: "loja",
    demanda: "I-1",
    instante: "2026-12-01T12:00:05.000Z",
    tipoDeArtefato: "plano",
    ticket: "I-1.T1",
    classe: "dados",
  };
  const outroProjeto = abertura({ projeto: "blog", demanda: "I-2" });

  assert.equal(registrarEventoDeInteracao(banco, fim()), true);
  assert.equal(registrarEventoDeInteracao(banco, abertura()), true);
  assert.equal(registrarEventoDeInteracao(banco, dados), true);
  assert.equal(registrarEventoDeInteracao(banco, outroProjeto), true);
  registrarEventoDeInteracao(banco, mensagem());

  assert.deepEqual(lerEventosDeArtefato(banco, { ...PERIODO, projeto: "loja" }), [abertura(), fim(), dados]);
  assert.deepEqual(lerEventosDeArtefato(banco, PERIODO), [abertura(), outroProjeto, fim(), dados]);
  assert.deepEqual(lerEventosDeInteracao(banco, PERIODO), [mensagem()]);
});
