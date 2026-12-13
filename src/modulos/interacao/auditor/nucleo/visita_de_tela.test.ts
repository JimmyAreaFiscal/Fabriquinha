import assert from "node:assert/strict";
import { test } from "node:test";
import { type PaginaVisitavel, problemaNaVisitaDeTela } from "./visita_de_tela.ts";

const problema = (pagina: PaginaVisitavel, projeto?: string, demanda?: string): string | undefined =>
  problemaNaVisitaDeTela({ pagina, projeto, demanda });

test("a página global sem projeto, a de projeto com projeto e a de demanda com demanda valem", () => {
  assert.equal(problema("metricas"), undefined);
  assert.equal(problema("heatmap", "loja"), undefined);
  assert.equal(problema("demanda", "loja", "I-1"), undefined);
  assert.equal(problema("projeto"), undefined);
  assert.equal(problema("visualizador", "loja", "I-1"), undefined);
});

test("a página global com projeto ou demanda é recusada", () => {
  assert.match(String(problema("inicio", "loja")), /global/);
  assert.match(String(problema("configuracao", undefined, "I-1")), /global/);
});

test("as páginas de skills e de personas são globais e valem sem projeto", () => {
  for (const pagina of ["skills", "personas", "persona"] as const) {
    assert.equal(problema(pagina), undefined);
    assert.match(String(problema(pagina, "loja")), /global/);
  }
});

test("a página de demanda sem demanda e a de projeto sem projeto são recusadas", () => {
  assert.match(String(problema("demanda", "loja")), /precisa da demanda/);
  assert.match(String(problema("sdlc")), /precisa do projeto/);
  assert.match(String(problema("demandas", undefined, "I-1")), /precisa do projeto/);
});
