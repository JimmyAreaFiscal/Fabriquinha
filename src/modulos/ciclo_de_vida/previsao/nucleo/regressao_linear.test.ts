/** O modelo de duração por Etapa: a regressão do projeto, a de todos os projetos, a média da janela e a histórica. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { type AmostraDeEtapa, type Tamanho, treinarModelos } from "./regressao_linear.ts";

const AGORA_MS = Date.parse("2026-12-13T12:00:00.000Z");
const DIA_MS = 24 * 3_600_000;
const MINUTO_MS = 60_000;

const tamanho = (arquivos: number, resto: Partial<Tamanho> = {}): Tamanho => ({
  arquivos,
  rodadas: 1,
  criterios: 1,
  ticketsDaRodada: 1,
  ...resto,
});
const proporcional = (n: number): Tamanho => ({ arquivos: n, rodadas: n, criterios: n, ticketsDaRodada: n });

const amostra = (
  projeto: string,
  minutos: number,
  tamanhoDoTicket: Tamanho,
  diasAtras = 1,
  etapa: AmostraDeEtapa["etapa"] = "planejar",
): AmostraDeEtapa => ({
  etapa,
  projeto,
  duracaoMs: minutos * MINUTO_MS,
  concluidaEmMs: AGORA_MS - diasAtras * DIA_MS,
  tamanho: tamanhoDoTicket,
});

const prever = (
  amostras: AmostraDeEtapa[],
  projeto: string,
  tamanhoPedido: Tamanho,
  etapa: AmostraDeEtapa["etapa"] = "planejar",
) => treinarModelos(amostras, AGORA_MS).get(etapa)?.(projeto, tamanhoPedido);

test("com amostras suficientes do projeto, a regressão acompanha o tamanho", () => {
  const amostras = [10, 20, 30, 40].map((minutos) => amostra("loja", minutos, tamanho(minutos / 10)));
  const previsto = prever(amostras, "loja", tamanho(5));
  assert.ok(previsto !== undefined && Math.abs(previsto - 50 * MINUTO_MS) < 10, `previu ${String(previsto)}`);
});

test("variáveis proporcionais entre si não quebram o ajuste, e a demanda maior leva mais tempo", () => {
  const amostras = [1, 2, 3, 4].map((n) => amostra("loja", 15 * n, proporcional(n)));
  const pequena = prever(amostras, "loja", proporcional(2));
  const grande = prever(amostras, "loja", proporcional(4));
  assert.ok(pequena !== undefined && grande !== undefined && grande > pequena);
  assert.ok(Math.abs(grande - 60 * MINUTO_MS) < 100);
});

test("com poucas amostras do projeto, treina com todos os projetos e o projeto sem amostra usa a média geral dele", () => {
  const amostras = [
    ...[10, 20].map((minutos) => amostra("loja", minutos, tamanho(minutos / 10))),
    ...[30, 40].map((minutos) => amostra("site", minutos, tamanho(minutos / 10))),
  ];
  const daLoja = prever(amostras, "loja", tamanho(2));
  const doProjetoSemHistorico = prever(amostras, "novo", tamanho(2));
  assert.ok(daLoja !== undefined && doProjetoSemHistorico !== undefined);
  assert.ok(daLoja > 0 && doProjetoSemHistorico > 0);
  assert.ok(Number.isFinite(daLoja) && Number.isFinite(doProjetoSemHistorico));
});

test("o projeto com amostras suficientes não é puxado pelos outros projetos", () => {
  const amostras = [
    ...[10, 20, 30].map((minutos) => amostra("loja", minutos, tamanho(minutos / 10))),
    ...[100, 200].map((minutos) => amostra("site", minutos, tamanho(minutos / 10))),
  ];
  const previsto = prever(amostras, "loja", tamanho(4));
  assert.ok(previsto !== undefined && Math.abs(previsto - 40 * MINUTO_MS) < 10);
});

test("com menos amostras que o mínimo no total, a previsão é a média da janela", () => {
  const amostras = [amostra("loja", 10, tamanho(1)), amostra("site", 30, tamanho(9))];
  assert.equal(prever(amostras, "loja", tamanho(50)), 20 * MINUTO_MS);
});

test("sem amostra nos últimos 90 dias, usa a média histórica da Etapa", () => {
  const amostras = [amostra("loja", 10, tamanho(1), 200), amostra("loja", 50, tamanho(1), 100)];
  assert.equal(prever(amostras, "loja", tamanho(1)), 30 * MINUTO_MS);
});

test("a amostra mais velha que a janela não entra no treino, e a Etapa sem amostra não tem modelo", () => {
  const recentes = [10, 20, 30].map((minutos) => amostra("loja", minutos, tamanho(minutos / 10)));
  const comAntiga = [...recentes, amostra("loja", 1_000, tamanho(1), 91)];
  assert.equal(prever(comAntiga, "loja", tamanho(2)), prever(recentes, "loja", tamanho(2)));
  assert.equal(prever(recentes, "loja", tamanho(2), "implementar"), undefined);
});

test("tamanhos todos iguais dão a média, e a previsão nunca fica negativa", () => {
  const iguais = [10, 20, 30].map((minutos) => amostra("loja", minutos, tamanho(1)));
  assert.equal(prever(iguais, "loja", tamanho(7)), 20 * MINUTO_MS);
  const decrescente = [30, 20, 10].map((minutos, i) => amostra("loja", minutos, tamanho(i + 1)));
  assert.equal(prever(decrescente, "loja", tamanho(100)), 0);
});
