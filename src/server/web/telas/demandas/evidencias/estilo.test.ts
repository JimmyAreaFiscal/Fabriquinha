import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const estilo = readFileSync(new URL("../../../estilo.css", import.meta.url), "utf8");
const regra = (seletor: string): string =>
  new RegExp(`${seletor.replaceAll(".", "\\.")}\\s*\\{([^}]*)\\}`).exec(estilo)?.[1] ?? "";

test("a matriz de cobertura não quebra os cabeçalhos das rodadas e limita o enunciado a duas linhas", () => {
  assert.match(regra(".ev-matriz .ev-marca"), /white-space:\s*nowrap/);
  assert.match(regra(".ev-enunciado"), /-webkit-line-clamp:\s*2/);
  assert.match(regra(".ev-criterio-matriz"), /gap:/);
});

test("as abas herdam a fonte, os rótulos curtos não quebram e a árvore tem altura de linha única", () => {
  assert.match(regra(".ev-aba"), /font:\s*inherit/);
  assert.match(estilo, /\.dm-evidencia-curto,\s*\.ev-id\s*\{\s*white-space:\s*nowrap/);
  assert.match(estilo, /\.ev-arvore li,\s*\.ev-arvore summary,\s*\.ev-arvore \.mono\s*\{\s*line-height:\s*1\.5rem/);
});

test("a coluna da chave do genérico se ajusta ao conteúdo", () => {
  assert.match(regra(".dm-evidencia-objeto"), /grid-template-columns:\s*fit-content\(40%\)/);
});
