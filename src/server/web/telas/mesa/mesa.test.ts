import assert from "node:assert/strict";
import { test } from "node:test";
import type { Constelacao } from "./constelacao.ts";
import {
  eventosRecentes,
  paginaDaMesa,
  resumoDaMesa,
  rotuloDaPausa,
  rotuloDaTelaCheia,
  rotuloEmDuasLinhas,
} from "./mesa.ts";

const AGORA = Date.parse("2026-12-14T12:00:00.000Z");

const constelacao = (resto: Partial<Constelacao> = {}): Constelacao => ({
  colunas: [
    { rotulo: "Registro", gate: false },
    { rotulo: "Aprovação da <demanda>", gate: true },
  ],
  planetas: [],
  etapasTrabalhando: [],
  entregues: [],
  comAgente: 0,
  aguardamVoce: 0,
  emOrbita: 0,
  entreguesNoMes: 0,
  previsaoDeTudoNoGate: { situacao: "nada_em_andamento" },
  ...resto,
});

test("o rótulo da coluna quebra em duas linhas na palavra mais perto do meio; uma palavra fica numa linha só", () => {
  assert.deepEqual(rotuloEmDuasLinhas("Registro"), ["Registro"]);
  assert.deepEqual(rotuloEmDuasLinhas("Aprovação do planejamento"), ["Aprovação do", "planejamento"]);
  assert.deepEqual(rotuloEmDuasLinhas("Encerramento da demanda"), ["Encerramento", "da demanda"]);
  assert.deepEqual(rotuloEmDuasLinhas("Ajustes do PR"), ["Ajustes", "do PR"]);
});

test("a página tem o título, o resumo, o botão de pausa, o céu com o eixo das colunas, a barra do zoom, o painel e a linha Agora", () => {
  const html = paginaDaMesa(constelacao(), false, AGORA);
  assert.match(html, /<h1>Mesa de Trabalho<\/h1>/);
  assert.match(html, /<button type="button" class="btn" data-pausar aria-pressed="false">Pausar<\/button>/);
  assert.match(
    html,
    /<svg viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Constelação das demandas em andamento" data-svg>/,
  );
  const fundo = [...html.matchAll(/<g class="ceu-fundo"[^>]*>(.*?)<\/g>/g)][0]?.[1] ?? "";
  assert.equal(fundo.match(/<path/g)?.length, 260);
  assert.match(
    fundo,
    /<path d="M[\d.-]+ [\d.-]+h\.01" stroke-width="(2|1\.2)" style="animation-duration:\d\.\ds;animation-delay:[\d.]+s"><\/path>/,
  );
  assert.ok((fundo.match(/<path class="estrela-de-fora"/g)?.length ?? 0) > 150);
  for (const degrade of ["mesa-halo", "mesa-halo-aguarda", "mesa-sombra"])
    assert.match(html, new RegExp(`<radialGradient id="${degrade}"`));
  assert.match(html, /<text class="eixo-rotulo" y="552"><tspan x="60" dy="0">Registro<\/tspan><\/text>/);
  assert.match(
    html,
    /<text class="eixo-rotulo eixo-gate" y="552"><tspan x="1000" dy="0">Aprovação da<\/tspan><tspan x="1000" dy="1.25em">&#60;demanda&#62;<\/tspan><\/text>/,
  );
  assert.match(html, />Entregues<\/text>/);
  for (const camada of ["linhas", "orbitas", "pontos", "polos", "planetas"])
    assert.match(html, new RegExp(`data-camada="${camada}"`));
  assert.match(html, /<p class="mesa-vazia muted" data-vazia>Nenhuma demanda em andamento\.<\/p>/);
  assert.match(html, /<ul data-eventos aria-live="polite"><li class="muted">Acompanhando o fluxo<\/li><\/ul>/);
  assert.match(html, /<div class="mesa-ceu" data-ceu>\s*<div class="mesa-palco" data-palco>/);
  assert.match(
    html,
    /<aside class="mesa-vidro mesa-painel" data-painel aria-label="Detalhes da demanda" inert><\/aside>/,
  );
  assert.match(html, /<button type="button" class="btn btn-icone" data-afastar aria-label="Afastar">−<\/button>/);
  assert.match(html, /<output data-nivel-do-zoom aria-live="polite">100%<\/output>/);
  assert.match(html, /<button type="button" class="btn btn-icone" data-aproximar aria-label="Aproximar">\+<\/button>/);
  assert.match(html, /<button type="button" class="btn" data-ver-tudo>Ver tudo<\/button>/);
  assert.match(html, /<button type="button" class="btn" data-tela-cheia>Tela cheia<\/button>/);
  const resumo = resumoDaMesa(constelacao(), AGORA);
  assert.ok(html.includes(`<p class="mesa-resumo" data-resumo>${resumo}</p>`));
  assert.ok(html.includes(`<span class="mesa-resumo" data-resumo-da-tela-cheia>${resumo}</span>`));
});

test("com planetas, o aviso de céu vazio fica escondido; pausada, o botão oferece retomar", () => {
  const comPlaneta = constelacao({
    planetas: [
      {
        demanda: "I-1",
        projeto: "loja",
        titulo: "Busca",
        indiceDaColuna: 0,
        rotuloDaColuna: "Registro",
        rotulosDasColunas: ["Registro"],
        colunaQueAguardaVoce: undefined,
        etapasEmExecucao: [],
        luasExecutadas: 1,
        luasPorFazer: 0,
        bloqueios: [],
        orbita: undefined,
        nivel: 0,
      },
    ],
  });
  const html = paginaDaMesa(comPlaneta, true, AGORA);
  assert.match(html, /data-vazia hidden>/);
  assert.match(html, /aria-pressed="true">Retomar<\/button>/);
  assert.equal(rotuloDaPausa(false), "Pausar");
  assert.deepEqual([rotuloDaTelaCheia(false), rotuloDaTelaCheia(true)], ["Tela cheia", "Sair da tela cheia"]);
});

test("o resumo diz quantos estão com agente, quantos aguardam você, quantas giram em volta de outra e quantas o mês entregou", () => {
  assert.equal(
    resumoDaMesa(constelacao({ comAgente: 3, aguardamVoce: 1, emOrbita: 2, entreguesNoMes: 1 }), AGORA),
    '<span><b class="resumo-agente">3</b> com agente</span><span><b class="resumo-aguarda">1</b> aguarda você</span><span><b>2</b> em órbita de outra</span><span><b class="resumo-entregue">1</b> entregue no mês</span>',
  );
  const plural = resumoDaMesa(constelacao({ aguardamVoce: 2, entreguesNoMes: 14 }), AGORA);
  assert.match(plural, /2<\/b> aguardam você/);
  assert.match(plural, /14<\/b> entregues no mês/);
});

test("o resumo começa por quando tudo chega aos seus gates; passada a hora prevista, diz agora", () => {
  const prevista = constelacao({
    previsaoDeTudoNoGate: { situacao: "prevista", chegaEm: "2026-12-16T21:03:00.000Z" },
  });
  assert.match(
    resumoDaMesa(prevista, AGORA),
    /^<span class="resumo-previsao" title="Quando a última demanda chega a um gate seu">Tudo no seu gate <b>em 2 d 9 h<\/b> · qua\. 16\/12, 18:03<\/span><span>/,
  );
  assert.match(resumoDaMesa(prevista, Date.parse("2026-12-17T00:00:00.000Z")), /Tudo no seu gate <b>agora<\/b>/);
  assert.match(
    resumoDaMesa(constelacao({ previsaoDeTudoNoGate: { situacao: "sem_previsao" } }), AGORA),
    /^<span class="resumo-previsao">Sem previsão de chegar ao seu gate<\/span>/,
  );
  assert.match(
    resumoDaMesa(constelacao({ previsaoDeTudoNoGate: { situacao: "tudo_no_gate" } }), AGORA),
    /^<span class="resumo-previsao">Tudo já está no seu gate<\/span>/,
  );
});

test("a linha Agora mostra os três acontecimentos mais novos, escapados e com o tom de cada um", () => {
  assert.equal(
    eventosRecentes([
      { texto: "I-1 aguarda você em <Gate>", tom: "aguarda" },
      { texto: "I-2 concluída", tom: "entregue" },
      { texto: "I-3 passou para Revisão", tom: "andou" },
      { texto: "I-4 entrou em Registro", tom: "andou" },
    ]),
    '<li class="evento evento-aguarda">I-1 aguarda você em &#60;Gate&#62;</li><li class="evento evento-entregue">I-2 concluída</li><li class="evento evento-andou">I-3 passou para Revisão</li>',
  );
});
