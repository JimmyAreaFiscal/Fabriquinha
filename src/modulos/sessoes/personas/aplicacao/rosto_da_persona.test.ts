/**
 * O rosto da persona: o SVG é o mesmo para a mesma semente, difere entre sementes e tem fundo claro de cor própria.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { sortearSementeDoRosto, svgDoRostoDaPersona } from "./rosto_da_persona.ts";

const corDoFundo = (svg: string): string =>
  String(/<rect width="980" height="980" fill="#([0-9a-f]{6})"/.exec(svg)?.[1]);

test("o SVG da mesma semente é sempre o mesmo, e sementes diferentes dão rostos diferentes", () => {
  const svg = svgDoRostoDaPersona("semente-a");
  assert.match(svg, /^<svg /);
  assert.equal(svgDoRostoDaPersona("semente-a"), svg);
  assert.notEqual(svgDoRostoDaPersona("semente-b"), svg);
});

test("o fundo é uma cor clara da paleta, escolhida pela semente", () => {
  const cores = ["Johnny Dev", "Ruth Tech Lead", "Amanda QA", "Montesquieu Revisor", "a", "b", "c", "d"].map(
    (semente) => corDoFundo(svgDoRostoDaPersona(semente)),
  );
  for (const cor of cores) {
    const [vermelho, verde, azul] = [0, 2, 4].map((posicao) => Number.parseInt(cor.slice(posicao, posicao + 2), 16));
    assert.ok(Math.min(Number(vermelho), Number(verde), Number(azul)) >= 0xb0, `fundo claro: ${cor}`);
  }
  assert.ok(new Set(cores).size > 1, "a semente escolhe a cor");
});

test("a semente sorteada tem 32 hexadecimais e não se repete", () => {
  const sementes = [sortearSementeDoRosto(), sortearSementeDoRosto()];
  assert.ok(sementes.every((semente) => /^[0-9a-f]{32}$/.test(semente)));
  assert.notEqual(sementes[0], sementes[1]);
});
