import assert from "node:assert/strict";
import { test } from "node:test";
import { diaEHora, distanciaAteOInstante, duracaoComDias } from "./quando.ts";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;

test("o dia e a hora saem com o dia da semana, no fuso do navegador", () => {
  assert.equal(diaEHora("2026-12-16T21:03:00.000Z"), "qua. 16/12, 18:03");
});

test("a duração passa a contar dias a partir de 24 horas; abaixo disso, horas e minutos", () => {
  assert.equal(duracaoComDias(34 * MINUTO + 20_000), "34 min");
  assert.equal(duracaoComDias(5 * HORA + 20 * MINUTO), "5 h 20 min");
  assert.equal(duracaoComDias(24 * HORA), "1 d");
  assert.equal(duracaoComDias(56 * HORA + 10 * MINUTO), "2 d 8 h");
});

test("a distância até o instante diz em quanto tempo ou há quanto tempo; a menos de um minuto, agora", () => {
  const agora = Date.parse("2026-12-14T12:00:00.000Z");
  assert.equal(distanciaAteOInstante("2026-12-16T20:00:00.000Z", agora), "em 2 d 8 h");
  assert.equal(distanciaAteOInstante("2026-12-14T11:30:00.000Z", agora), "há 30 min");
  assert.equal(distanciaAteOInstante("2026-12-14T12:00:40.000Z", agora), "agora");
  assert.equal(distanciaAteOInstante("2026-12-14T11:59:30.000Z", agora), "agora");
});
