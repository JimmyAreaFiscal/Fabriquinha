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
  assert.match(html, /<td><span class="dm-evidencia-texto dm-evidencia-curto md">src\/a\.ts<\/span><\/td>/);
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
  assert.match(despachoDaEvidencia("plano", { antigo: true }, undefined, { criterios: [] }), /<dt>antigo<\/dt>/);
  assert.equal(
    despachoDaEvidencia("plano", {}, true, { criterios: [] }, { plano: () => "plano formatado" }),
    "plano formatado",
  );
});

test("o genérico não quebra rótulos curtos como CA-1, mas deixa quebrar texto longo", () => {
  const html = renderizadorGenerico({ criterio: "CA-1", frase: "um texto com espaços", caminho: "a".repeat(40) });
  assert.match(html, /<span class="dm-evidencia-texto dm-evidencia-curto md">CA-1<\/span>/);
  assert.match(html, /<span class="dm-evidencia-texto md">um texto com espaços<\/span>/);
  assert.match(html, /<span class="dm-evidencia-texto md">a{40}<\/span>/);
});

test("o despacho usa o renderizador próprio dos tipos de execução e qualidade", () => {
  const consumo = {
    execucoes: 0,
    tokensEntrada: 0,
    tokensSaida: 0,
    tokensCacheLeitura: 0,
    tokensCacheEscrita: 0,
    custo: 0,
  };
  const dadosPorTipo: Record<string, unknown> = {
    criterios_aceite: { criterios: [] },
    comprovacao_criterios: { criterios: [] },
    arquivos_alterados: { base: "a", head: "b", arquivos: [], previstosNaoTocados: [] },
    execucao_testes: { comandos: [] },
    matriz_fitness: { linhas: [] },
    explicacao_fitness: { explicacoes: [] },
    relatorio_sonar: { chave_sonarqube: "p", ceTaskId: "t", arquivosAnalisados: [], issues: [] },
    relatorio_complexidade: { variaveis: [], fluxos: [] },
    relatorio_impactos_arquitetura: { impacto: "baixo", novasDependencias: [], novosAcoplamentos: [], riscos: [] },
    testes_estresse: { aplicavel: false, cenarios: [] },
    analise_seguranca: { aplicavel: false, ameacas: [], achados: [] },
    relatorio_produtividade: { tickets: [], total: { ...consumo, custoIncompleto: false } },
    comportamento: { descricao: "d", comoReproduzir: [] },
  };
  for (const [tipo, dados] of Object.entries(dadosPorTipo)) {
    const html = despachoDaEvidencia(tipo, dados, true, { criterios: [] });
    assert.doesNotMatch(html, /dm-evidencia-generica/, tipo);
  }
});
