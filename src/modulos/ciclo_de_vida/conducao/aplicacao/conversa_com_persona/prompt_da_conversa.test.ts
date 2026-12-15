import assert from "node:assert/strict";
import { test } from "node:test";
import type { Persona } from "../../../../sessoes/publico.ts";
import { montarPromptDaConversa } from "./prompt_da_conversa.ts";

const persona = { prompt_base: "Você é a Johnny Dev, desenvolvedora." } as Persona;
const memoriaDe30Linhas = Array.from({ length: 30 }, (_, i) => `- [E ${String(i + 1)}] regra ${String(i + 1)}`).join(
  "\n",
);

test("CA-2: o prompt traz o prompt_base, as 30 linhas do memoria.md e as instruções de lembrar, refletir e aprender", () => {
  const prompt = montarPromptDaConversa({
    persona,
    memoriaMd: memoriaDe30Linhas,
    pastaDaMemoria: "/execucao/memoria",
  });
  assert.ok(prompt.startsWith(persona.prompt_base));
  assert.ok(prompt.includes(`inteiro:\n\n${memoriaDe30Linhas}`));
  assert.match(prompt, /ouça o feedback dele e atualize a sua própria memória/);
  assert.match(prompt, /\/execucao\/memoria/);
  assert.match(prompt, /`fabriquinha memoria lembrar --situacao/);
  assert.match(prompt, /`fabriquinha memoria refletir --fato/);
  assert.match(prompt, /`fabriquinha memoria aprender --aprendizado/);
  assert.match(prompt, /no máximo 100 linhas/);
});
