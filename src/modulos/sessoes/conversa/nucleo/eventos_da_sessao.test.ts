import assert from "node:assert/strict";
import { test } from "node:test";
import { daPergunta } from "./eventos_da_sessao.ts";

const pedido = { type: "extension_ui_request" as const, id: "d1", method: "select", title: "Qual ordem?" };

test("daPergunta transfere o índice da recomendação do chamado de ferramenta para o diálogo", () => {
  assert.deepEqual(
    daPergunta(pedido, [
      {
        question: "Qual ordem?",
        options: [{ label: "Primeira" }, { label: "Segunda", recommended: true }, { label: "Terceira" }],
      },
    ]),
    {
      pergunta: true,
      multiSelect: false,
      recommendedOption: 1,
      descricoes: [undefined, undefined, undefined],
      message: undefined,
    },
  );
});

test("daPergunta deixa ausente o índice quando nenhuma opção é recomendada", () => {
  assert.deepEqual(daPergunta(pedido, [{ question: "Qual ordem?", options: [{ label: "Primeira" }] }]), {
    pergunta: true,
    multiSelect: false,
    descricoes: [undefined],
    message: undefined,
  });
});
