import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderizadorDaAnaliseDeSeguranca,
  renderizadorDoComportamento,
  renderizadorDoRelatorioDeComplexidade,
  renderizadorDoRelatorioDeImpactos,
  renderizadorDosTestesDeEstresse,
} from "./qualidade.ts";

test("a complexidade mostra antes e depois de cada fluxo e as variáveis", () => {
  const html = renderizadorDoRelatorioDeComplexidade({
    variaveis: [{ simbolo: "n", significado: "linhas" }],
    fluxos: [
      { nome: "Importar", gatilho: "upload", situacao: "novo", depois: { tempo: "O(n)", espaco: "O(1)" } },
      {
        nome: "Listar",
        gatilho: "tela",
        situacao: "alterado",
        antes: { tempo: "O(n^2)", espaco: "O(1)" },
        depois: { tempo: "O(n)", espaco: "O(1)" },
      },
    ],
  });
  assert.match(html, /2 fluxos/);
  assert.match(html, /<td>—<\/td><td>tempo <span class="mono">O\(n\)<\/span>/);
  assert.match(html, /O\(n\^2\)/);
  assert.match(html, /<span class="mono">n<\/span><\/td><td><span class="md">linhas/);
});

test("os impactos mostram o nível em pílula e as tabelas, mesmo vazias", () => {
  const html = renderizadorDoRelatorioDeImpactos({
    impacto: "alto",
    novasDependencias: [],
    novosAcoplamentos: [{ de: "a", para: "b", motivo: "precisa" }],
    riscos: [{ descricao: "quebra", mitigacao: "teste" }],
  });
  assert.match(html, /<span class="pill pill-falha">impacto alto<\/span>/);
  assert.match(html, /Nenhum item\./);
  assert.match(html, /<th>De<\/th><th>Para<\/th><th>Motivo<\/th>/);
  assert.match(html, /<th>Risco<\/th><th>Mitigação<\/th>/);
  assert.match(
    renderizadorDoRelatorioDeImpactos({ impacto: "baixo", novasDependencias: [], novosAcoplamentos: [], riscos: [] }),
    /pill-ok">impacto baixo/,
  );
});

test("o impacto médio fica em amarelo", () => {
  const html = renderizadorDoRelatorioDeImpactos({
    impacto: "medio",
    novasDependencias: [{ nome: "zod", motivo: "valida" }],
    novosAcoplamentos: [],
    riscos: [],
  });
  assert.match(html, /pill-aguarda">impacto medio/);
  assert.match(html, /<span class="mono">zod<\/span><\/td><td><span class="md">valida/);
});

test("os testes de estresse reprovam com cenário quebrado e explicam quando não se aplicam", () => {
  const cenario = (resultado: "passou" | "quebrou") => ({
    nome: "Carga",
    objetivo: "aguenta",
    comando: "node x.js",
    resultado,
    observado: "ok",
  });
  const html = renderizadorDosTestesDeEstresse({ aplicavel: true, cenarios: [cenario("passou"), cenario("quebrou")] });
  assert.match(html, /<span class="pill pill-falha">reprovado<\/span>/);
  assert.match(html, /<span class="pill pill-falha">quebrou<\/span>/);
  assert.match(html, /1 de 2 cenários passaram/);
  assert.match(
    renderizadorDosTestesDeEstresse({ aplicavel: true, cenarios: [cenario("passou")] }),
    /pill-ok">aprovado/,
  );
  const naoAplicavel = renderizadorDosTestesDeEstresse({ aplicavel: false, justificativa: "sem carga", cenarios: [] });
  assert.match(naoAplicavel, /não se aplica[\s\S]*sem carga/);
});

test("a análise de segurança reprova com achado alto ou crítico", () => {
  const dados = (severidade: string) => ({
    aplicavel: true,
    ameacas: [{ descricao: "entrada hostil", mitigacao: "validação" }],
    achados: [{ descricao: "falha", severidade, arquivo: "src/a.ts", recomendacao: "corrigir" }],
  });
  const reprovada = renderizadorDaAnaliseDeSeguranca(dados("critica"));
  assert.match(reprovada, /<span class="pill pill-falha">reprovado<\/span>/);
  assert.match(reprovada, /<span class="pill pill-falha">critica<\/span>/);
  assert.match(renderizadorDaAnaliseDeSeguranca(dados("media")), /pill-ok">aprovado[\s\S]*pill-aguarda">media/);
  assert.match(
    renderizadorDaAnaliseDeSeguranca({ aplicavel: false, justificativa: "nada", ameacas: [], achados: [] }),
    /não se aplica/,
  );
});

test("o achado sem arquivo mostra um traço", () => {
  const html = renderizadorDaAnaliseDeSeguranca({
    aplicavel: true,
    ameacas: [],
    achados: [{ descricao: "d", severidade: "baixa", recomendacao: "r" }],
  });
  assert.match(html, /pill-neutro">baixa<\/span><\/td><td><span class="md">d<\/span><\/td><td>—<\/td>/);
});

test("o comportamento mostra a descrição e os passos numerados", () => {
  const html = renderizadorDoComportamento({ descricao: "dá **erro**", comoReproduzir: ["Abra", "Clique"] });
  assert.match(html, /<strong>erro<\/strong>/);
  assert.match(
    html,
    /<ol class="dm-evidencia-lista"><li><span class="md">Abra<\/span><\/li><li><span class="md">Clique/,
  );
});
