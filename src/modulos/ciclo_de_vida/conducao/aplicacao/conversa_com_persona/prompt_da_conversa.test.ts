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
  assert.match(prompt, /no máximo 2\.000 caracteres, do título até a próxima seção[^\n]*100 linhas/);
  assert.match(prompt, /só as três seções `## Erros a evitar`[^\n]*sem repetir/);
  assert.match(prompt, /compile os itens parecidos/);
  assert.match(prompt, /`--substitui <ids>`[^\n]*`--distinto-de <ids>`[^\n]*`--justificativa`/);
  assert.match(prompt, /Não registre como fato o que já está no `memoria\.md`, nem que uma regra continua valendo/);
  assert.match(prompt, /primeiro `aprender`[^\n]*três seções[^\n]*depois de gravar como fatos os itens removidos/);
});
