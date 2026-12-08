import assert from "node:assert/strict";
import { test } from "node:test";
import { renderizadorGenerico } from "./generico.ts";
import { despachoDaEvidencia } from "./despacho.ts";

test("o genérico apresenta objetos, tabelas e listas sem serializar JSON", () => {
  const html = renderizadorGenerico({
    titulo: "**Plano** <script>",
    arquivos: [
      { caminho: "src/a.ts", acao: "criar" },
      { caminho: "src/b.ts", acao: "editar" },
    ],
    itens: ["um", { aninhado: true }],
    divergentes: [{ primeiro: 1 }, { segundo: 2 }],
  });
  assert.match(
    html,
    /<dt>titulo<\/dt><dd><span class="dm-evidencia-texto md"><strong>Plano<\/strong> &lt;script&gt;<\/span><\/dd>/,
  );
  assert.match(html, /<th>caminho<\/th><th>acao<\/th>/);
  assert.match(html, /<td><span class="dm-evidencia-texto md">src\/a\.ts<\/span><\/td>/);
  assert.match(html, /<ul class="dm-evidencia-lista">/);
  assert.doesNotMatch(html, /\{"|"caminho"/);
  assert.match(
    renderizadorGenerico({ vazio: [], nulo: null }),
    /Nenhum item\.[\s\S]*<span class="dm-evidencia-valor">—<\/span>/,
  );
});

test("o despacho usa a visualização genérica quando não há renderizador ou o formato falha", () => {
  assert.match(despachoDaEvidencia("tipo_novo", { ativo: true }, true, { criterios: [] }), /<dt>ativo<\/dt>/);
  assert.match(despachoDaEvidencia("plano", { antigo: true }, false, { criterios: [] }), /<dt>antigo<\/dt>/);
  assert.equal(
    despachoDaEvidencia("plano", {}, true, { criterios: [] }, { plano: () => "plano formatado" }),
    "plano formatado",
  );
});
