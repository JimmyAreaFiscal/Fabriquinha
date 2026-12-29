import assert from "node:assert/strict";
import { test } from "node:test";
import { CORTE_DA_LEMBRANCA, CORTE_DO_FATO_REPETIDO, maisSemelhantes, MODELO_INDISPONIVEL } from "./semelhanca.ts";

const situacao = Float32Array.of(2, 0);
const comCosseno = (nome: string, nota: number) => ({
  nome,
  vetor: Float32Array.of(nota, Math.sqrt(1 - nota ** 2)),
});
const nomes = (escolhidos: { nome: string }[]) => escolhidos.map(({ nome }) => nome);

test("CA-2 e CA-3: só passa o candidato com cosseno de 0,34 para cima", () => {
  const candidatos = [comCosseno("abaixo", 0.33), comCosseno("no corte", 0.3401), comCosseno("sem relação", 0)];
  assert.deepEqual(nomes(maisSemelhantes(situacao, candidatos, CORTE_DA_LEMBRANCA, 5)), ["no corte"]);
});

test("o fato só é repetido com cosseno de 0,70 para cima", () => {
  const candidatos = [comCosseno("abaixo", 0.69), comCosseno("no corte", 0.7001)];
  assert.deepEqual(nomes(maisSemelhantes(situacao, candidatos, CORTE_DO_FATO_REPETIDO, Infinity)), ["no corte"]);
});

test("CA-4: devolve até o limite, do mais para o menos semelhante, sem depender do tamanho do vetor", () => {
  const candidatos = [0.4, 0.9, 0.5, 1, 0.6, 0.8, 0.7].map((nota) => comCosseno(String(nota), nota));
  assert.deepEqual(nomes(maisSemelhantes(situacao, candidatos, CORTE_DA_LEMBRANCA, 5)), [
    "1",
    "0.9",
    "0.8",
    "0.7",
    "0.6",
  ]);
});

test("o vetor nulo não se parece com nada", () => {
  assert.deepEqual(maisSemelhantes(situacao, [{ vetor: Float32Array.of(0, 0) }], CORTE_DA_LEMBRANCA, 5), []);
});

test("o modelo indisponível recusa vetorizar", async () => {
  await assert.rejects(MODELO_INDISPONIVEL.vetorizar("situacao", ["x"]), /não tem modelo de semelhança/);
});
