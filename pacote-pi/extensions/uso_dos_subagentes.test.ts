import assert from "node:assert/strict";
import { test } from "node:test";
import usoDosSubagentes from "./uso_dos_subagentes.ts";

type Tratador = Parameters<Parameters<typeof usoDosSubagentes>[0]["events"]["on"]>[1];

const USAGE = { input: 1000, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 1010, cost: { total: 0.5 } };

function registrosDoUso(aviso: Parameters<Tratador>[0]): object[] {
  const registros: object[] = [];
  const tratadores: Record<string, Tratador> = {};
  usoDosSubagentes({
    events: {
      on(evento, tratador) {
        tratadores[evento] = tratador;
      },
    },
    appendUsage: (registro) => registros.push(registro),
  });
  tratadores["subagents:usage"]?.(aviso);
  return registros;
}

test("cada resposta de modelo do subagente vira um registro de uso com o modelo e o tipo dele", () => {
  assert.deepEqual(registrosDoUso({ type: "Explore", model: "openai-codex/gpt-6-luna", usage: USAGE }), [
    { kind: "subagent", provider: "openai-codex", model: "gpt-6-luna", usage: USAGE, note: "Explore" },
  ]);
});

test("o nome do modelo pode ter barra", () => {
  assert.deepEqual(registrosDoUso({ type: "Explore", model: "openrouter/qwen/qwen3", usage: USAGE }), [
    { kind: "subagent", provider: "openrouter", model: "qwen/qwen3", usage: USAGE, note: "Explore" },
  ]);
});

test("sem modelo no aviso, o uso é registrado como desconhecido, e não perdido", () => {
  assert.deepEqual(registrosDoUso({ type: "Explore", usage: USAGE }), [
    { kind: "subagent", provider: "desconhecido", model: "desconhecido", usage: USAGE, note: "Explore" },
  ]);
});
