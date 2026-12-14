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
  const planeta = corpo({ x: 0, y: 0, alvo: { x: 200, y: 100 } });
  avancarVezes([planeta], 400);
  assert.ok(Math.abs(planeta.x - 200) < 3, `x = ${String(planeta.x)}`);
  assert.ok(Math.abs(planeta.y - 100) < 3, `y = ${String(planeta.y)}`);
  assert.ok(Math.hypot(planeta.vx, planeta.vy) < 0.2);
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

test("dois corpos no mesmo lugar não se repelem ao infinito: seguem finitos", () => {
  const um = corpo({ x: 50, y: 50 });
  const outro = corpo({ x: 50, y: 50 });
  avancarFisica([um, outro], 0);
  assert.ok([um.x, um.y, outro.x, outro.y].every(Number.isFinite));
});
