/** A simulação da fila: o limite de paralelismo, a trilha de tickets em sequência e o restante com piso em zero. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type PassoNaFila, restanteDoTicket, simularFila } from "./simulacao_da_fila.ts";

const MINUTO_MS = 60_000;
const pronto = (minutos: number): PassoNaFila => ({ duracaoMs: minutos * MINUTO_MS, emExecucao: false });
const rodando = (minutos: number): PassoNaFila => ({ duracaoMs: minutos * MINUTO_MS, emExecucao: true });
const esperaDeGente = (minutos: number): PassoNaFila => ({
  duracaoMs: minutos * MINUTO_MS,
  emExecucao: false,
  esperaDeGente: true,
});

test("com o limite 1, três tickets prontos de 30 min terminam em 30, 60 e 90 min", () => {
  const trilhas = [[pronto(30)], [pronto(30)], [pronto(30)]];
  assert.deepEqual(simularFila(trilhas, 1), [30 * MINUTO_MS, 60 * MINUTO_MS, 90 * MINUTO_MS]);
});

test("com vaga para todos, os tickets andam juntos", () => {
  assert.deepEqual(simularFila([[pronto(30)], [pronto(20)]], Number.POSITIVE_INFINITY), [
    30 * MINUTO_MS,
    20 * MINUTO_MS,
  ]);
});

test("a trilha anda um ticket por vez e a vaga liberada vai para o próximo da fila", () => {
  const trilhas = [[pronto(10), pronto(10)], [pronto(15)]];
  assert.deepEqual(simularFila(trilhas, 1), [20 * MINUTO_MS, 35 * MINUTO_MS]);
  assert.deepEqual(simularFila(trilhas, 2), [20 * MINUTO_MS, 15 * MINUTO_MS]);
});

test("o ticket em execução ocupa a vaga desde o começo, com o restante dele", () => {
  const trilhas = [[pronto(30)], [rodando(5)]];
  assert.deepEqual(simularFila(trilhas, 1), [35 * MINUTO_MS, 5 * MINUTO_MS]);
});

test("a espera de gente num gate não ocupa vaga e não entra na fila", () => {
  const trilhas = [[pronto(10), esperaDeGente(60), pronto(10)], [pronto(10)], [pronto(10)]];
  assert.deepEqual(simularFila(trilhas, 1), [80 * MINUTO_MS, 20 * MINUTO_MS, 30 * MINUTO_MS]);
});

test("o limite zero ainda deixa um ticket andar, e o ticket sem duração termina na hora", () => {
  assert.deepEqual(simularFila([[pronto(0)], [pronto(4)]], 0), [0, 4 * MINUTO_MS]);
});

test("o restante do ticket em execução nunca fica abaixo de zero", () => {
  assert.equal(restanteDoTicket(30 * MINUTO_MS, 10 * MINUTO_MS), 20 * MINUTO_MS);
  assert.equal(restanteDoTicket(30 * MINUTO_MS, 50 * MINUTO_MS), 0);
});

test("a trilha que espera outra só entra na fila quando ela termina, mesmo com vaga sobrando", () => {
  const trilhas = [[pronto(30)], [pronto(10)]];
  assert.deepEqual(simularFila(trilhas, 2, new Map([[1, [0]]])), [30 * MINUTO_MS, 40 * MINUTO_MS]);
});

test("a trilha que espera duas outras entra quando a última termina, e a cadeia de esperas se encadeia", () => {
  const trilhas = [[pronto(10)], [pronto(25)], [pronto(5)], [pronto(5)]];
  const esperas = new Map([
    [2, [0, 1]],
    [3, [2]],
  ]);
  assert.deepEqual(simularFila(trilhas, 4, esperas), [10 * MINUTO_MS, 25 * MINUTO_MS, 30 * MINUTO_MS, 35 * MINUTO_MS]);
});

test("a trilha que espera outra não tira a vaga de quem já está na fila antes dela", () => {
  const trilhas = [[pronto(10)], [pronto(10), pronto(10)], [pronto(10)]];
  assert.deepEqual(simularFila(trilhas, 1, new Map([[2, [0]]])), [10 * MINUTO_MS, 30 * MINUTO_MS, 40 * MINUTO_MS]);
});
