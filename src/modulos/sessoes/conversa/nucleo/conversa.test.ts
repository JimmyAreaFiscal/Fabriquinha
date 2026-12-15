import assert from "node:assert/strict";
import { test } from "node:test";
import { passosDaConversa } from "./conversa.ts";

const entrada = (message: object) => ({ type: "message", message });
const chamada = (id: string, name: string, args?: unknown) => ({ type: "toolCall", id, name, arguments: args });
const resultadoDe = (toolCallId: string, isError: boolean) =>
  entrada({ role: "toolResult", toolCallId, isError, content: [{ type: "text", text: "saída que não aparece" }] });

test("CA-1: as chamadas saem na ordem, bash funcionou e edit falhou", () => {
  const passos = passosDaConversa([
    entrada({ role: "assistant", content: [chamada("a", "bash", { command: "ls" }), chamada("b", "edit", { p: 1 })] }),
    resultadoDe("a", false),
    resultadoDe("b", true),
  ]);

  assert.deepEqual(passos, [
    { tipo: "chamada", nome: "bash", argumentos: '{"command":"ls"}', resultado: "funcionou" },
    { tipo: "chamada", nome: "edit", argumentos: '{"p":1}', resultado: "falhou" },
  ]);
});

test("CA-2: a saída da chamada não aparece em nenhum passo", () => {
  const saida = Array.from({ length: 5000 }, (_, i) => `linha ${String(i)}`).join("\n");
  const passos = passosDaConversa([
    entrada({ role: "assistant", content: [chamada("a", "bash", { command: "seq" })] }),
    entrada({ role: "toolResult", toolCallId: "a", isError: false, content: [{ type: "text", text: saida }] }),
  ]);

  assert.doesNotMatch(JSON.stringify(passos), /linha 0/);
  assert.equal(passos.length, 1);
});

test("CA-3: argumentos de 500 caracteres ficam com os 200 primeiros e …", () => {
  const [passo] = passosDaConversa([
    entrada({ role: "assistant", content: [chamada("a", "write", { texto: "x".repeat(500) })] }),
  ]);

  assert.equal(passo?.tipo === "chamada" && passo.argumentos.length, 201);
  assert.ok(passo?.tipo === "chamada" && passo.argumentos.endsWith("x…"));
});

test("chamada sem argumentos aparece com {} e sem resultado", () => {
  assert.deepEqual(passosDaConversa([entrada({ role: "assistant", content: [chamada("a", "read")] })]), [
    { tipo: "chamada", nome: "read", argumentos: "{}", resultado: "sem resultado" },
  ]);
});

test("CA-4 e CA-8: o texto do agente fica entre as chamadas, o raciocínio e outros papéis ficam de fora", () => {
  const passos = passosDaConversa([
    entrada({ role: "user", content: "faça isto" }),
    entrada({
      role: "assistant",
      content: [
        chamada("a", "bash"),
        { type: "thinking", thinking: "segredo do modelo" },
        { type: "text", text: "vou editar" },
        chamada("b", "edit"),
      ],
    }),
    resultadoDe("a", false),
    resultadoDe("b", false),
    entrada({ role: "bashExecution", content: "x" }),
    null,
    { type: "session" },
  ]);

  assert.deepEqual(
    passos.map((p) => (p.tipo === "chamada" ? p.nome : p.texto)),
    ["faça isto", "bash", "vou editar", "edit"],
  );
  assert.doesNotMatch(JSON.stringify(passos), /segredo/);
  assert.equal(passos[0]?.tipo === "mensagem" && passos[0].autor, "usuario");
  assert.equal(passos[2]?.tipo === "mensagem" && passos[2].autor, "agente");
});
