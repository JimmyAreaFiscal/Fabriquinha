import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeUso } from "../comando.ts";
import { cortarCampos } from "./campos.ts";

const demandas = {
  total: 2,
  projeto: null,
  itens: [
    { id: "I-1", titulo: "um", rodadas: [{ rodada: "R1", estado: "planejar" }] },
    { id: "I-2", titulo: "dois", rodadas: [], nota: 5 },
  ],
};

function recusa(valor: unknown, campos: string, mensagem: string): void {
  assert.throws(() => cortarCampos(valor, campos), new ErroDeUso(mensagem));
}

test("mantém só os campos pedidos, em cada item das listas, também as aninhadas", () => {
  assert.deepEqual(cortarCampos(demandas, "total,itens.id,itens.rodadas.estado"), {
    total: 2,
    itens: [
      { id: "I-1", rodadas: [{ estado: "planejar" }] },
      { id: "I-2", rodadas: [] },
    ],
  });
  assert.deepEqual(cortarCampos(demandas.itens, "nota"), [{}, { nota: 5 }]);
});

test("o campo pedido inteiro vence o pedido de um campo dele", () => {
  assert.deepEqual(cortarCampos(demandas, "itens.id,itens"), { itens: demandas.itens });
});

test("lista vazia e campo nulo voltam como vieram, sem ter o que conferir", () => {
  assert.deepEqual(cortarCampos([], "qualquer"), []);
  assert.deepEqual(cortarCampos({ itens: [] }, "itens.qualquer"), { itens: [] });
  assert.deepEqual(cortarCampos(demandas, "projeto.nome"), { projeto: null });
});

test("campo que não existe em nenhum item é recusado com os disponíveis naquele nível", () => {
  recusa(demandas, "inexistente", "não existe o campo inexistente; os disponíveis são: total, projeto, itens");
  recusa(demandas, "itens.cor", "não existe o campo itens.cor; os disponíveis são: id, titulo, rodadas, nota");
  recusa(demandas, "total,itens.id.x", "não existe o campo itens.id.x; os disponíveis são: nenhum");
  recusa(demandas, "toString", "não existe o campo toString; os disponíveis são: total, projeto, itens");
});
