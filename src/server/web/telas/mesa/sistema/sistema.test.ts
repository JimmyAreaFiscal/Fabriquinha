import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlanetaDaDemanda } from "../constelacao.ts";
import {
  orbitaDaLua,
  raioDaOrbitaDaLua,
  raioDoNivel,
  sistemasDosPlanetas,
  velocidadeDaOrbitaDoNivel,
} from "./sistema.ts";

const planeta = (demanda: string, resto: Partial<PlanetaDaDemanda> = {}): PlanetaDaDemanda => ({
  demanda,
  projeto: "loja",
  titulo: "Busca",
  indiceDaColuna: 0,
  rotuloDaColuna: "Registro",
  rotulosDasColunas: ["Registro"],
  colunaQueAguardaVoce: undefined,
  etapasEmExecucao: [],
  luasExecutadas: 0,
  luasPorFazer: 0,
  bloqueios: [],
  orbita: undefined,
  nivel: 0,
  ...resto,
});

test("o planeta encolhe a cada nível de dependência até o mínimo, e os níveis de dentro giram mais depressa", () => {
  assert.deepEqual([0, 1, 2, 3, 7].map(raioDoNivel), [8, 5, 3.5, 3, 3]);
  assert.deepEqual([1, 2, 3, 7].map(velocidadeDaOrbitaDoNivel), [0.00035, 0.0011, 0.0018, 0.0018]);
});

test("as luas enchem as órbitas de dentro para fora: 6 na primeira, 10 na segunda, 14 na terceira", () => {
  assert.deepEqual(orbitaDaLua(0), { orbita: 0, lugar: 0, lugaresNaOrbita: 6 });
  assert.deepEqual(orbitaDaLua(5), { orbita: 0, lugar: 5, lugaresNaOrbita: 6 });
  assert.deepEqual(orbitaDaLua(6), { orbita: 1, lugar: 0, lugaresNaOrbita: 10 });
  assert.deepEqual(orbitaDaLua(16), { orbita: 2, lugar: 0, lugaresNaOrbita: 14 });
  assert.deepEqual([0, 1, 2].map(raioDaOrbitaDaLua), [18, 28, 38]);
});

test("o planeta sozinho mede o próprio raio; com luas, a órbita da lua mais de fora, achatada na altura", () => {
  const sistemas = sistemasDosPlanetas([planeta("I-1"), planeta("I-2", { luasExecutadas: 5, luasPorFazer: 2 })]);
  assert.deepEqual(sistemas.get("I-1"), {
    nivel: 0,
    raio: 8,
    satelites: [],
    mostraLuas: false,
    raioComLuas: 8,
    raioDaOrbitaDosSatelites: 0,
    extensao: 8,
    metadeDaAltura: 8,
  });
  assert.deepEqual(sistemas.get("I-2"), {
    nivel: 0,
    raio: 8,
    satelites: [],
    mostraLuas: true,
    raioComLuas: 28,
    raioDaOrbitaDosSatelites: 0,
    extensao: 28,
    metadeDaAltura: 28 * 0.6,
  });
});

test("os dependentes giram por fora das luas, sem mostrar as deles; o sistema cresce com a cadeia inteira", () => {
  const sistemas = sistemasDosPlanetas([
    planeta("I-1", { luasExecutadas: 3 }),
    planeta("I-2", { orbita: "I-1", nivel: 1, luasPorFazer: 4 }),
    planeta("I-3", { orbita: "I-2", nivel: 2 }),
    planeta("I-4", { orbita: "I-1", nivel: 1 }),
  ]);
  assert.deepEqual(sistemas.get("I-3"), {
    nivel: 2,
    raio: 3.5,
    satelites: [],
    mostraLuas: false,
    raioComLuas: 3.5,
    raioDaOrbitaDosSatelites: 0,
    extensao: 3.5,
    metadeDaAltura: 3.5,
  });
  assert.deepEqual(sistemas.get("I-2"), {
    nivel: 1,
    raio: 5,
    satelites: ["I-3"],
    mostraLuas: false,
    raioComLuas: 5,
    raioDaOrbitaDosSatelites: 5 + 4 + 3.5,
    extensao: 16,
    metadeDaAltura: 12.5 * 0.6 + 3.5,
  });
  assert.deepEqual(sistemas.get("I-1"), {
    nivel: 0,
    raio: 8,
    satelites: ["I-2", "I-4"],
    mostraLuas: true,
    raioComLuas: 18,
    raioDaOrbitaDosSatelites: 18 + 10 + 16,
    extensao: 60,
    metadeDaAltura: 44 * 0.6 + 16,
  });
});

test("o planeta livre cheio de luas e com um dependente pequeno tem a altura das luas", () => {
  const sistemas = sistemasDosPlanetas([
    planeta("I-1", { luasExecutadas: 30 }),
    planeta("I-2", { orbita: "I-1", nivel: 3 }),
  ]);
  assert.equal(sistemas.get("I-1")?.raioComLuas, 38);
  assert.equal(sistemas.get("I-1")?.raioDaOrbitaDosSatelites, 51);
  assert.equal(sistemas.get("I-1")?.metadeDaAltura, 51 * 0.6 + 3);
});
