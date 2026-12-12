import assert from "node:assert/strict";
import { test } from "node:test";
import { renderizadorDaComprovacaoDeCriterios, renderizadorDosCriteriosDeAceite } from "./criterios.ts";

test("os critérios de aceite viram uma tabela com Dado, Quando e Então", () => {
  const html = renderizadorDosCriteriosDeAceite({
    criterios: [{ id: "CA-1", dado: "um **plano**", quando: "abre", entao: "mostra <b>" }],
  });
  assert.match(html, /<th>Critério<\/th><th>Dado<\/th><th>Quando<\/th><th>Então<\/th>/);
  assert.match(html, /<span class="ev-id mono">CA-1<\/span>/);
  assert.match(html, /<strong>plano<\/strong>/);
  assert.match(html, /mostra &lt;b&gt;/);
  assert.doesNotMatch(html, /\{"|"id"/);
});

test("a comprovação mostra o resultado de cada critério em pílula verde ou vermelha", () => {
  const criterios = [
    { id: "CA-1", atendido: true, comoVerificado: "abri a tela", arquivos: ["ca-1.png"] },
    { id: "CA-2", atendido: false, comoVerificado: "não apareceu", arquivos: ["ca-2.webm", "ca-2.png"] },
  ];
  const html = renderizadorDaComprovacaoDeCriterios({ criterios });
  assert.match(html, /<span class="pill pill-falha">reprovado<\/span>/);
  assert.match(html, /1 de 2 atendidos/);
  assert.match(html, /<span class="pill pill-ok">atendido<\/span>/);
  assert.match(html, /<span class="pill pill-falha">não atendido<\/span>/);
  assert.match(html, /ca-2\.webm<\/span><br><span class="mono">ca-2\.png/);
  assert.match(renderizadorDaComprovacaoDeCriterios({ criterios: [criterios[0]] }), /pill-ok">aprovado/);
});
