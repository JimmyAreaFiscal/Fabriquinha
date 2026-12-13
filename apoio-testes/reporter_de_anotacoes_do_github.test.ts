import assert from "node:assert/strict";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import reporterDeAnotacoesDoGithub from "./reporter_de_anotacoes_do_github.ts";

async function anotacoesDe(eventos: object[]): Promise<string[]> {
  const anotacoes: string[] = [];
  for await (const anotacao of reporterDeAnotacoesDoGithub(Readable.from(eventos) as never)) anotacoes.push(anotacao);
  return anotacoes;
}

const pasta = join("raiz", "do", "projeto");

test("a cobertura lista só os arquivos com linha, ramo ou função sem cobrir, mesmo sem teste reprovado", async () => {
  const coberto = { path: join(pasta, "a.ts"), lines: [{ line: 1, count: 1 }], branches: [], functions: [] };
  const furado = {
    path: join(pasta, "b.ts"),
    lines: [4, 5, 6, 9].map((line) => ({ line, count: 0 })),
    branches: [{ line: 5, count: 0 }],
    functions: [{ name: "f", line: 3, count: 0 }],
  };
  const anotacoes = await anotacoesDe([
    { type: "test:coverage", data: { summary: { workingDirectory: pasta, files: [coberto, furado] } } },
  ]);
  assert.equal(anotacoes.length, 1);
  const [anotacao = ""] = anotacoes;
  assert.match(anotacao, /^::error title=1 arquivos abaixo de 100%25 de cobertura::/);
  assert.ok(anotacao.includes("b.ts linhas: 4-6,9 ramos: 5 funções: f@3"));
  assert.ok(!anotacao.includes("a.ts"));
});

test("com tudo coberto e nenhum teste reprovado, não há anotação", async () => {
  const coberto = { path: join(pasta, "a.ts"), lines: [{ line: 1, count: 1 }], branches: [], functions: [] };
  const anotacoes = await anotacoesDe([
    { type: "test:pass", data: { name: "x", file: "x.test.ts", details: { duration_ms: 1 } } },
    { type: "test:coverage", data: { summary: { workingDirectory: pasta, files: [coberto] } } },
  ]);
  assert.deepEqual(anotacoes, []);
});

test("teste reprovado vira anotação com o erro", async () => {
  const anotacoes = await anotacoesDe([
    { type: "test:fail", data: { name: "x", file: "x.test.ts", details: { error: { message: "quebrou" } } } },
  ]);
  assert.ok(anotacoes.some((a) => a.includes("quebrou")));
});
