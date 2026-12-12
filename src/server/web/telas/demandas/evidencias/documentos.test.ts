import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderizadorDaAulaDeCodigo,
  renderizadorDaMensagemDoPr,
  renderizadorDoDesenhoDeSolucao,
  renderizadorDoPrAberto,
  renderizadorDoPrototipo,
  renderizadorDoVideoDeDemonstracao,
} from "./documentos.ts";

test("o desenho da solução mostra o resumo, os arquivos com a ação e o fora de escopo", () => {
  const dados = {
    resumo: "troca o **pre**",
    arquivosPrevistos: [{ caminho: "src/a.ts", acao: "criar", motivo: "novo" }],
    foraDeEscopo: ["migrar dados"],
  };
  const html = renderizadorDoDesenhoDeSolucao(dados);
  assert.match(html, /1 arquivo previsto/);
  assert.match(html, /<strong>pre<\/strong>/);
  assert.match(html, /<span class="mono">src\/a\.ts<\/span><\/td><td><span class="pill pill-neutro">criar/);
  assert.match(html, /Fora de escopo[\s\S]*migrar dados/);
  assert.doesNotMatch(renderizadorDoDesenhoDeSolucao({ ...dados, foraDeEscopo: [] }), /Fora de escopo/);
});

const prAberto = {
  hospedagem: "github",
  id: "42",
  url: "https://git.exemplo/pr/42",
  branch: "feat",
  base: "main",
  head: "a".repeat(40),
  corpoCompleto: "# Título\n\n- item",
  condensado: true,
};

test("o PR aberto liga o endereço, mostra o corpo em markdown e marca o condensado", () => {
  const html = renderizadorDoPrAberto(prAberto);
  assert.match(html, /<a class="link" href="https:\/\/git\.exemplo\/pr\/42" target="_blank" rel="noopener">/);
  assert.match(html, /feat → main/);
  assert.match(html, /commit aaaaaaa/);
  assert.match(html, /<h1>Título<\/h1>/);
  assert.match(html, /corpo condensado/);
  assert.doesNotMatch(renderizadorDoPrAberto({ ...prAberto, condensado: false }), /corpo condensado/);
});

test("o PR aberto não liga endereço que não é http", () => {
  const html = renderizadorDoPrAberto({ ...prAberto, url: "javascript:alert(1)" });
  assert.doesNotMatch(html, /<a /);
  assert.match(html, /<span class="mono">javascript:alert\(1\)<\/span>/);
});

test("a mensagem do PR mostra só as seções com conteúdo", () => {
  const base = {
    titulo: "Troca o pre",
    oQueMudou: "muda",
    decisoesNaoObvias: [],
    naoFeito: ["docs"],
    naoPrevistos: [{ caminho: "x.ts", motivo: "precisou" }],
    comoRevisar: ["abra a caixa"],
    naoVerificado: [],
  };
  const completa = renderizadorDaMensagemDoPr({ ...base, reversao: "reverter o commit" });
  assert.match(completa, /<strong>Troca o pre<\/strong>/);
  assert.match(completa, /<ol class="dm-evidencia-lista"><li>/);
  assert.match(completa, /Não feito[\s\S]*docs/);
  assert.match(completa, /Arquivos não previstos[\s\S]*x\.ts[\s\S]*precisou/);
  assert.match(completa, /Reversão[\s\S]*reverter o commit/);
  assert.doesNotMatch(completa, /Decisões não óbvias|Não verificado/);
  const enxuta = renderizadorDaMensagemDoPr({ ...base, naoPrevistos: [], naoFeito: [] });
  assert.doesNotMatch(enxuta, /Reversão|Arquivos não previstos|Não feito/);
});

test("o protótipo mostra o como executar só quando existe", () => {
  assert.match(
    renderizadorDoPrototipo({ descricao: "tela", comoExecutar: "npm start" }),
    /Como executar[\s\S]*npm start/,
  );
  assert.doesNotMatch(renderizadorDoPrototipo({ descricao: "tela" }), /Como executar/);
});

test("a aula do código lista cada trecho com a faixa de linhas e a alternativa descartada", () => {
  const html = renderizadorDaAulaDeCodigo({
    trechos: [
      { arquivo: "src/a.ts", inicio: 3, fim: 9, oQueFaz: "faz", porQue: "porque", decisaoDoDesenho: "decide" },
      {
        arquivo: "src/b.ts",
        inicio: 1,
        fim: 2,
        oQueFaz: "f",
        porQue: "p",
        decisaoDoDesenho: "d",
        alternativaDescartada: "outra",
      },
    ],
  });
  assert.match(html, /2 trechos/);
  assert.match(html, /<span class="mono">src\/a\.ts:3-9<\/span>/);
  assert.match(html, /<td>—<\/td>/);
  assert.match(html, /<span class="md">outra<\/span>/);
});

test("o vídeo de demonstração mostra o roteiro", () => {
  assert.match(renderizadorDoVideoDeDemonstracao({ roteiro: "1. abre\n2. clica" }), /Roteiro[\s\S]*<ol>/);
});
