import assert from "node:assert/strict";
import { test } from "node:test";
import { TradutorDoClaude } from "./eventos_do_claude.ts";

const USO = {
  input_tokens: 10,
  output_tokens: 5,
  cache_read_input_tokens: 2,
  cache_creation_input_tokens: 1,
};

const assistente = (id: string, content: unknown[], usage?: object) => ({
  type: "assistant",
  message: { id, model: "claude-sonnet-4-5", content, ...(usage && { usage }) },
});

test("o turno de texto: agent_start, a mensagem em escrita por deltas, o fim com o Uso e o agent_settled", () => {
  const tradutor = new TradutorDoClaude();
  assert.deepEqual(tradutor.traduzir({ type: "stream_event", event: { type: "message_start" } }), [
    { type: "agent_start" },
    { type: "message_start", message: { role: "assistant" } },
  ]);
  assert.deepEqual(
    tradutor.traduzir({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "text_delta", text: "ol" } },
    }),
    [{ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "ol" } }],
  );
  assert.deepEqual(
    tradutor.traduzir({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "thinking_delta", thinking: "hm" } },
    }),
    [{ type: "message_update", assistantMessageEvent: { type: "thinking_delta", delta: "hm" } }],
  );
  assert.deepEqual(tradutor.traduzir(assistente("m1", [{ type: "text", text: "olá" }], USO)), []);
  assert.deepEqual(tradutor.traduzir({ type: "result", subtype: "success", is_error: false }), [
    {
      type: "message_end",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "olá" }],
        provider: "anthropic",
        model: "claude-sonnet-4-5",
        usage: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 },
        stopReason: "stop",
      },
    },
    { type: "agent_settled" },
  ]);
});

test("stream_event que a Fabriquinha não lê, ou fora da forma, vira sinal_de_vida", () => {
  const tradutor = new TradutorDoClaude();
  const sinal = [{ type: "sinal_de_vida" }];
  assert.deepEqual(tradutor.traduzir({ type: "stream_event", event: { type: "content_block_start" } }), sinal);
  assert.deepEqual(
    tradutor.traduzir({
      type: "stream_event",
      event: { type: "content_block_delta", delta: { type: "input_json_delta" } },
    }),
    sinal,
  );
  assert.deepEqual(tradutor.traduzir({ type: "stream_event", event: { type: "content_block_delta" } }), sinal);
  assert.deepEqual(tradutor.traduzir({ type: "stream_event", event: null }), sinal);
  assert.deepEqual(tradutor.traduzir({ type: "system", subtype: "init" }), sinal);
});

test("a chamada de ferramenta: o início sai ao chegar, o resultado fecha a mensagem e vira toolResult", () => {
  const tradutor = new TradutorDoClaude();
  const comecou = tradutor.traduzir(
    assistente("m1", [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "ls" } }], USO),
  );
  assert.deepEqual(comecou, [
    { type: "agent_start" },
    { type: "tool_execution_start", toolCallId: "t1", toolName: "Bash", args: { command: "ls" } },
  ]);
  assert.deepEqual(tradutor.traduzir(assistente("m1", [{ type: "text", text: "feito" }])), []);
  const depois = tradutor.traduzir({
    type: "user",
    message: {
      role: "user",
      content: [
        { type: "tool_result", tool_use_id: "t1", content: "a\nb" },
        {
          type: "tool_result",
          tool_use_id: "t2",
          content: [{ type: "text", text: "x" }, { type: "image" }],
          is_error: true,
        },
        { type: "tool_result", tool_use_id: "t3" },
        { type: "text", text: "solto" },
      ],
    },
  });
  assert.deepEqual(depois[0], {
    type: "message_end",
    message: {
      role: "assistant",
      content: [
        { type: "toolCall", id: "t1", name: "Bash", arguments: { command: "ls" } },
        { type: "text", text: "feito" },
      ],
      provider: "anthropic",
      model: "claude-sonnet-4-5",
      usage: { input: 10, output: 5, cacheRead: 2, cacheWrite: 1 },
      stopReason: "toolUse",
    },
  });
  assert.deepEqual(depois.slice(1), [
    { type: "tool_execution_end", toolCallId: "t1" },
    {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "t1",
        toolName: "Bash",
        content: [{ type: "text", text: "a\nb" }],
        isError: false,
      },
    },
    { type: "tool_execution_end", toolCallId: "t2" },
    {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "t2",
        toolName: undefined,
        content: [{ type: "text", text: "x" }],
        isError: true,
      },
    },
    { type: "tool_execution_end", toolCallId: "t3" },
    {
      type: "message_end",
      message: {
        role: "toolResult",
        toolCallId: "t3",
        toolName: undefined,
        content: [{ type: "text", text: "" }],
        isError: false,
      },
    },
  ]);
});

test("outra mensagem do agente fecha a anterior; a ferramenta sem argumentos objeto, a mensagem sem Uso e o usuário sem blocos passam", () => {
  const tradutor = new TradutorDoClaude();
  tradutor.traduzir(assistente("m1", [{ type: "tool_use", id: "t1", name: "Read", input: "solto" }]));
  const eventos = tradutor.traduzir({
    type: "assistant",
    message: { id: "m2", content: [{ type: "text", text: "b" }] },
  });
  assert.equal(eventos.length, 1);
  assert.partialDeepStrictEqual(eventos[0], {
    type: "message_end",
    message: { usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, stopReason: "toolUse" },
  });
  assert.deepEqual(tradutor.traduzir({ type: "assistant", message: null }).length, 1);
  assert.deepEqual(tradutor.traduzir({ type: "user", message: { role: "user", content: "texto" } }).length, 1);
  assert.deepEqual(tradutor.traduzir({ type: "user", message: null }), []);
});

test("o ferramenta com argumentos que não são objeto sai com args vazio", () => {
  const tradutor = new TradutorDoClaude();
  assert.deepEqual(
    tradutor.traduzir(assistente("m1", [{ type: "tool_use", id: "t1", name: "Read", input: "solto" }])),
    [{ type: "agent_start" }, { type: "tool_execution_start", toolCallId: "t1", toolName: "Read", args: {} }],
  );
});

test("o result com erro fecha a execução com stopReason error e o motivo; sem result, o subtype", () => {
  const tradutor = new TradutorDoClaude();
  assert.deepEqual(tradutor.traduzir({ type: "result", is_error: true, result: "sem crédito", subtype: "success" }), [
    {
      type: "message_end",
      message: { role: "assistant", content: [], stopReason: "error", errorMessage: "sem crédito" },
    },
    { type: "agent_settled" },
  ]);
  assert.deepEqual(tradutor.traduzir({ type: "result", is_error: true, subtype: "error_max_turns" }), [
    {
      type: "message_end",
      message: { role: "assistant", content: [], stopReason: "error", errorMessage: "error_max_turns" },
    },
    { type: "agent_settled" },
  ]);
});

test("o result depois do abort encerra como aborted, só uma vez, e o turno seguinte começa de novo", () => {
  const tradutor = new TradutorDoClaude();
  tradutor.traduzir({ type: "stream_event", event: { type: "message_start" } });
  tradutor.abortar();
  assert.deepEqual(tradutor.traduzir({ type: "result", is_error: true, result: "interrompido" }), [
    { type: "message_end", message: { role: "assistant", content: [], stopReason: "aborted" } },
    { type: "agent_settled" },
  ]);
  assert.deepEqual(tradutor.traduzir({ type: "result", is_error: false }), [{ type: "agent_settled" }]);
  assert.deepEqual(tradutor.traduzir({ type: "stream_event", event: { type: "message_start" } })[0], {
    type: "agent_start",
  });
});
