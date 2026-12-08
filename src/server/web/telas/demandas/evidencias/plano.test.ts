import assert from "node:assert/strict";
import { test } from "node:test";
import { despachoDaEvidencia } from "./despacho.ts";
import { renderizadorDoPlano } from "./plano.ts";

const rodada = (
  id: number,
  extra: { depende?: number[]; e2e?: boolean; criterios?: string[]; arquivos?: string[] } = {},
) => ({
  demanda_id: "I-1",
  rodada_id: id,
  titulo: `Rodada ${String(id)}`,
  e2e: extra.e2e ?? false,
  criterios: extra.criterios ?? [],
  arquivos_previstos: extra.arquivos ?? [],
  depende: (extra.depende ?? []).map((alvo) => ({ demanda_id: "I-1", rodada_id: alvo })),
});

const ticket = (id: number, rodadaId: number, extra: { depende?: number[]; arquivos?: string[] } = {}) => ({
  demanda_id: "I-1",
  ticket_id: id,
  rodada_id: rodadaId,
  titulo: `Ticket ${String(id)}`,
  descricao: `Faz o **${String(id)}**`,
  arquivos_previstos: extra.arquivos ?? [],
  depende: (extra.depende ?? []).map((alvo) => ({ demanda_id: "I-1", ticket_id: alvo })),
});

const contexto = {
  criterios: [
    { id: "CA-1", dado: "um plano", quando: "abre", entao: "mostra" },
    { id: "CA-2", dado: "outro", quando: "clica", entao: "troca" },
    { id: "CA-3", dado: "x", quando: "y", entao: "z" },
  ],
};

const plano = {
  demanda_id: "I-1",
  criterios: ["CA-1", "CA-2", "CA-3", "CA-9"],
  arquivos_previstos: ["src/web/**", "src/a/b/c/um.ts", "src/a/b/c/dois.ts", "src/a/d.ts", "README.md"],
  rodadas: [
    rodada(3, { depende: [1], e2e: true, criterios: ["CA-9"] }),
    rodada(2, { depende: [1], criterios: ["CA-2"], arquivos: ["src/web/**", "src/a/b/c/um.ts"] }),
    rodada(1, { criterios: ["CA-1", "CA-2"] }),
  ],
  tickets: [
    ticket(2, 1, { depende: [1], arquivos: ["src/a/d.ts"] }),
    ticket(1, 1),
    ticket(3, 2, { arquivos: ["src/web/**"] }),
    ticket(4, 3),
  ],
};

test("o plano mostra as rodadas na ordem de execução, com E2E, dependências e tickets", () => {
  const html = renderizadorDoPlano(plano, contexto);
  const ordem = [...html.matchAll(/<span class="ev-id mono">(R\d)<\/span><strong>/g)].map((m) => m[1]);
  assert.deepEqual(ordem, ["R1", "R2", "R3"]);
  assert.equal(html.match(/>E2E</g)?.length, 1);
  assert.match(
    html,
    /Rodada 3<\/strong><span class="pill pill-aguarda">E2E<\/span><span class="pill pill-neutro">depende de R1</,
  );
  assert.equal(html.match(/depende de R1</g)?.length, 2);
  assert.match(
    html,
    /<li class="ev-ticket"><div class="ev-cabeca"><span class="ev-id mono">T1<\/span>[\s\S]*T2<\/span><strong>Ticket 2<\/strong><span class="pill pill-neutro">depende de T1</,
  );
  assert.match(html, /<strong>2<\/strong>/);
});

test("o plano mostra o enunciado do critério e avisa quando a demanda não o tem", () => {
  const html = renderizadorDoPlano(plano, contexto);
  assert.match(html, /CA-1<\/span><span class="md">Dado um plano, quando abre, então mostra<\/span>/);
  assert.match(html, /CA-9<\/span><span class="muted">critério ausente na demanda<\/span>/);
});

test("a aba Arquivos é uma árvore por pasta com contagem, pasta de filho único fundida e glob como folha", () => {
  const html = renderizadorDoPlano(plano, contexto);
  assert.match(html, /data-aba="arquivos" aria-selected="false">Arquivos \(5\)</);
  const painel = html.split('data-painel="arquivos" hidden>')[1] ?? "";
  assert.match(painel, /<span class="mono">src\/<\/span><span class="ev-contagem">4<\/span>/);
  assert.match(painel, /<span class="mono">a\/<\/span><span class="ev-contagem">3<\/span>/);
  assert.match(painel, /<span class="mono">b\/c\/<\/span><span class="ev-contagem">2<\/span>/);
  assert.match(
    painel,
    /<span class="mono">web\/<\/span><span class="ev-contagem">1<\/span>[\s\S]*<span class="mono">\*\*<\/span>/,
  );
  assert.match(painel, /<span class="mono">README\.md<\/span>/);
});

test("a rodada e o ticket abrem a árvore dos seus arquivos previstos, só quando os têm", () => {
  const html = renderizadorDoPlano(plano, contexto);
  assert.match(html, /<summary>Arquivos previstos <span class="ev-contagem">2<\/span><\/summary>/);
  assert.match(html, /<summary>Arquivos previstos <span class="ev-contagem">1<\/span><\/summary>/);
  assert.equal(html.match(/<details class="ev-arquivos">/g)?.length, 3);
});

test("a cobertura tem uma coluna por rodada, ● onde o critério está e destaca o que não tem rodada", () => {
  const html = renderizadorDoPlano({ ...plano, criterios: ["CA-1", "CA-2", "CA-3"] }, contexto);
  const matriz = html.split('data-painel="cobertura" hidden>')[1]?.split("</section>")[0] ?? "";
  assert.match(
    matriz,
    /<th>Critério<\/th><th class="ev-marca">R1<\/th><th class="ev-marca">R2<\/th><th class="ev-marca">R3<\/th>/,
  );
  assert.match(
    matriz,
    /CA-1[\s\S]*?<td class="ev-marca">●<\/td><td class="ev-marca"><\/td><td class="ev-marca"><\/td><td><\/td>/,
  );
  assert.match(matriz, /CA-2[\s\S]*?●[\s\S]*?●[\s\S]*?<span class="pill pill-neutro">2 rodadas<\/span>/);
  assert.match(
    matriz,
    /<tr class="ev-sem-rodada"><th scope="row"><div class="ev-criterio-matriz"><span class="ev-id mono">CA-3<\/span>[\s\S]*?<span class="pill pill-falha">sem rodada<\/span>/,
  );
  assert.match(html, /<div class="ev-resumo">[\s\S]*<span class="pill pill-falha">CA-3 sem rodada<\/span>/);
});

test("na matriz o enunciado vai separado do código e com o texto completo no title", () => {
  const html = renderizadorDoPlano({ ...plano, criterios: ["CA-1", "CA-9"] }, contexto);
  const matriz = html.split('data-painel="cobertura" hidden>')[1]?.split("</section>")[0] ?? "";
  assert.match(
    matriz,
    /<span class="ev-id mono">CA-1<\/span><span class="ev-enunciado md" title="Dado um plano, quando abre, então mostra">/,
  );
  assert.match(matriz, /<span class="ev-id mono">CA-9<\/span><span class="muted">critério ausente na demanda<\/span>/);
});

test("o resumo conta rodadas, tickets, arquivos e critérios", () => {
  const html = renderizadorDoPlano(plano, contexto);
  assert.match(html, /<span class="ev-resumo-item">3 rodadas<\/span>/);
  assert.match(
    html,
    /4 tickets<\/span><span class="ev-resumo-item">5 arquivos<\/span><span class="ev-resumo-item">4 critérios/,
  );
});

test("um plano sem arquivos e com ciclo ainda mostra tudo", () => {
  const vazio = {
    demanda_id: "I-1",
    criterios: [],
    arquivos_previstos: [],
    rodadas: [rodada(2, { depende: [1] }), rodada(1, { depende: [2] })],
    tickets: [],
  };
  const html = renderizadorDoPlano(vazio, { criterios: [] });
  assert.deepEqual(
    [...html.matchAll(/<span class="ev-id mono">(R\d)<\/span><strong>/g)].map((m) => m[1]),
    ["R1", "R2"],
  );
  assert.match(html, /Nenhum arquivo previsto\./);
  assert.match(html, /<span class="ev-resumo-item">2 rodadas<\/span>/);
});

test("o plano que o schema aceita sem os campos de valor padrão ainda é mostrado", () => {
  const semPadroes = {
    demanda_id: "I-1",
    criterios: ["CA-1"],
    rodadas: [{ demanda_id: "I-1", rodada_id: 1, titulo: "Rodada 1", e2e: false }],
    tickets: [{ demanda_id: "I-1", ticket_id: 1, rodada_id: 1, titulo: "Ticket 1", descricao: "d" }],
  };
  const html = renderizadorDoPlano(semPadroes, { criterios: [] });
  assert.match(html, /<span class="ev-resumo-item">0 arquivos<\/span>/);
  assert.match(html, /Nenhum arquivo previsto\./);
  assert.match(html, /<span class="ev-id mono">T1<\/span>/);
});

test("o despacho usa o renderizador do plano quando os dados conferem", () => {
  assert.match(despachoDaEvidencia("plano", plano, true, contexto), /class="ev-plano"/);
  assert.doesNotMatch(despachoDaEvidencia("plano", { antigo: true }, false, contexto), /ev-plano/);
});
