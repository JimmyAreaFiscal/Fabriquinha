import assert from "node:assert/strict";
import { test } from "node:test";
import {
  renderizadorDaExecucaoDeTestes,
  renderizadorDaExplicacaoDeFitness,
  renderizadorDaMatrizFitness,
  renderizadorDaProdutividade,
  renderizadorDoRelatorioSonar,
  renderizadorDosArquivosAlterados,
} from "./execucao.ts";

const comando = (codigoSaida: number | null, extra: { estourou?: boolean } = {}) => ({
  comando: "npm test",
  codigoSaida,
  estourou: extra.estourou ?? false,
  duracaoMs: 65_000,
  log: "teste.log",
});

test("a execução de testes aprova só com todos os comandos em código 0", () => {
  const aprovada = renderizadorDaExecucaoDeTestes({ comandos: [comando(0)] });
  assert.match(aprovada, /<span class="pill pill-ok">passou<\/span>/);
  assert.match(aprovada, /1 min 5 s/);
  const reprovada = renderizadorDaExecucaoDeTestes({
    comandos: [comando(0), comando(1), comando(null, { estourou: true })],
  });
  assert.match(reprovada, /<span class="pill pill-falha">falhou<\/span>/);
  assert.match(reprovada, /<span class="pill pill-falha">estourou o tempo<\/span>/);
  assert.match(reprovada, /1 de 3 comandos com código 0/);
  assert.match(reprovada, /<td>—<\/td>/);
});

test("a matriz fitness mostra nome, descrição e o resultado de cada linha", () => {
  const html = renderizadorDaMatrizFitness({
    linhas: [{ nome: "fronteiras", descricao: "limita **imports**", ...comando(0) }],
  });
  assert.match(html, /<th>Fitness<\/th><th>Descrição<\/th><th>Comando<\/th>/);
  assert.match(html, /<strong>fronteiras<\/strong>/);
  assert.match(html, /<strong>imports<\/strong>/);
  assert.match(html, /pill-ok">passou/);
});

test("a explicação da fitness lista uma explicação por nome", () => {
  const html = renderizadorDaExplicacaoDeFitness({ explicacoes: [{ nome: "fronteiras", explicacao: "protege" }] });
  assert.match(html, /1 fitness explicada/);
  assert.match(html, /<strong>fronteiras<\/strong><\/td><td><span class="md">protege/);
});

test("os arquivos alterados marcam o que não foi previsto e listam o que ficou sem tocar", () => {
  const sha = "a".repeat(40);
  const html = renderizadorDosArquivosAlterados({
    base: sha,
    head: "b".repeat(40),
    arquivos: [
      { caminho: "src/a.ts", status: "M", adicionadas: 3, removidas: 1, previsto: "src/**" },
      { caminho: "img.png", status: "A", adicionadas: null, removidas: null, previsto: null },
    ],
    previstosNaoTocados: ["docs/**"],
  });
  assert.match(html, /aaaaaaa\.\.bbbbbbb/);
  assert.match(html, /\+3<\/span>/);
  assert.match(html, /1 não previsto/);
  assert.match(html, /<td>—<\/td><td>—<\/td><td><span class="pill pill-aguarda">não previsto<\/span>/);
  assert.match(html, /adicionado/);
  assert.match(html, /Previstos e não tocados[\s\S]*docs\/\*\*/);
  const semPendencias = renderizadorDosArquivosAlterados({
    base: sha,
    head: sha,
    arquivos: [],
    previstosNaoTocados: [],
  });
  assert.doesNotMatch(semPendencias, /Previstos e não tocados|não previsto/);
});

test("o relatório do Sonar reprova com issues abertas e mostra a linha", () => {
  const dados = {
    chave_sonarqube: "proj",
    ceTaskId: "T1",
    arquivosAnalisados: ["src/a.ts"],
    issues: [{ arquivo: "src/a.ts", linha: 7, regra: "ts:S1", severidade: "MAJOR", mensagem: "ruim" }],
  };
  const html = renderizadorDoRelatorioSonar(dados);
  assert.match(html, /<span class="pill pill-falha">reprovado<\/span>/);
  assert.match(html, /src\/a\.ts:7/);
  assert.match(renderizadorDoRelatorioSonar({ ...dados, issues: [] }), /pill-ok">aprovado/);
  const semLinha = { arquivo: "src/b.ts", regra: "ts:S2", severidade: "MINOR", mensagem: "x" };
  assert.match(renderizadorDoRelatorioSonar({ ...dados, issues: [semLinha] }), /<span class="mono">src\/b\.ts<\/span>/);
});

test("a produtividade mostra o consumo por ticket e o total, e cai no genérico se o formato for outro", () => {
  const consumo = {
    execucoes: 2,
    tokensEntrada: 1500,
    tokensSaida: 20,
    tokensCacheLeitura: 0,
    tokensCacheEscrita: 5,
    custo: 1.5,
    custoIncompleto: false,
  };
  const html = renderizadorDaProdutividade({
    tickets: [{ ticket: "I-1.T1", etapa: "implementar", ...consumo, custoIncompleto: true }],
    total: consumo,
  });
  assert.match(html, /<th>Ticket<\/th><th>Etapa<\/th>/);
  assert.match(html, /≥ US\$ 1,50[\s\S]*\(incompleto\)/);
  assert.match(html, /<strong>Total<\/strong>/);
  assert.match(html, /1,5 mil/);
  assert.match(renderizadorDaProdutividade({ qualquer: 1 }), /<dt>qualquer<\/dt>/);
  assert.match(renderizadorDaProdutividade({ tickets: [], total: null }), /<dt>total<\/dt>/);
  assert.match(renderizadorDaProdutividade({ tickets: 1, total: {} }), /<dt>tickets<\/dt>/);
});
