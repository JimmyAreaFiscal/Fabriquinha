import assert from "node:assert/strict";
import { test } from "node:test";
import { avancarFisica, type Corpo } from "./fisica.ts";

const corpo = (resto: Partial<Corpo> = {}): Corpo => ({
  x: 0,
  y: 0,
  vx: 0,
  vy: 0,
  massa: 1,
  fase: 0,
  nasceuEm: 0,
  ...resto,
});

const avancarVezes = (corpos: Corpo[], vezes: number): void => {
  for (let passo = 0; passo < vezes; passo += 1) avancarFisica(corpos, passo * 40);
};

test("o corpo com alvo chega perto dele e para ali, só com a deriva leve", () => {
  const estrela = corpo({ x: 0, y: 0, alvo: { x: 200, y: 100 } });
  avancarVezes([estrela], 400);
  assert.ok(Math.abs(estrela.x - 200) < 3, `x = ${String(estrela.x)}`);
  assert.ok(Math.abs(estrela.y - 100) < 3, `y = ${String(estrela.y)}`);
  assert.ok(Math.hypot(estrela.vx, estrela.vy) < 0.2);
});

test("o rastro se prende ao pai pela mola e fica para trás, à esquerda dele", () => {
  const estrela = corpo({ x: 300, y: 200, alvo: { x: 300, y: 200 }, massa: 2 });
  const rastro = corpo({ x: 400, y: 260, pai: estrela });
  avancarVezes([estrela, rastro], 400);
  const distancia = Math.hypot(rastro.x - estrela.x, rastro.y - estrela.y);
  assert.ok(distancia > 15 && distancia < 40, `distância = ${String(distancia)}`);
  assert.ok(rastro.x < estrela.x);
});

test("o rastro em cima do pai não quebra a mola: sai de lá sem virar NaN", () => {
  const estrela = corpo({ x: 50, y: 50, alvo: { x: 50, y: 50 } });
  const rastro = corpo({ x: 50, y: 50, pai: estrela });
  avancarVezes([rastro, estrela], 30);
  assert.ok(Number.isFinite(rastro.x) && Number.isFinite(rastro.y));
  assert.notDeepEqual([rastro.x, rastro.y], [estrela.x, estrela.y]);
});

test("corpos próximos se repelem, e o de mais massa empurra mais; os distantes não se sentem", () => {
  const leve = corpo({ x: 100, y: 100 });
  const pesado = corpo({ x: 110, y: 100, massa: 3 });
  const longe = corpo({ x: 900, y: 900 });
  avancarFisica([leve, pesado, longe], 0);
  assert.ok(leve.vx < 0);
  assert.ok(pesado.vx > 0);
  assert.ok(Math.abs(leve.vx) > Math.abs(pesado.vx));
  assert.ok(Math.abs(longe.vx) < 0.05 && Math.abs(longe.vy) < 0.05);
});
