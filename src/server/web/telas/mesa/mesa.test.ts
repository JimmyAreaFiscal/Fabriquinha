import assert from "node:assert/strict";
import { test } from "node:test";
import type { Constelacao } from "./constelacao.ts";
import { eventosRecentes, paginaDaMesa, resumoDaMesa, rotuloDaPausa, rotuloEmDuasLinhas } from "./mesa.ts";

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
  entreguesNoMes: 0,
  ...resto,
});

test("o rótulo da coluna quebra em duas linhas na palavra mais perto do meio; uma palavra fica numa linha só", () => {
  assert.deepEqual(rotuloEmDuasLinhas("Registro"), ["Registro"]);
  assert.deepEqual(rotuloEmDuasLinhas("Aprovação do planejamento"), ["Aprovação do", "planejamento"]);
  assert.deepEqual(rotuloEmDuasLinhas("Encerramento da demanda"), ["Encerramento", "da demanda"]);
  assert.deepEqual(rotuloEmDuasLinhas("Ajustes do PR"), ["Ajustes", "do PR"]);
});

test("a página tem o título, o resumo, o botão de pausa, o céu com o eixo das colunas e a linha Agora", () => {
  const html = paginaDaMesa(constelacao(), false);
  assert.match(html, /<h1>Mesa de Trabalho<\/h1>/);
  assert.match(html, /<button type="button" class="btn" data-pausar aria-pressed="false">Pausar<\/button>/);
  assert.match(html, /<svg viewBox="0 0 1200 600" role="group" aria-label="Constelação das demandas em andamento">/);
  assert.equal([...html.matchAll(/<g class="ceu-fundo"[^>]*>(.*?)<\/g>/g)][0]?.[1]?.match(/<circle /g)?.length, 70);
  assert.match(html, /<text class="eixo-rotulo" y="552"><tspan x="60" dy="0">Registro<\/tspan><\/text>/);
  assert.match(
    html,
    /<text class="eixo-rotulo eixo-gate" y="552"><tspan x="1000" dy="0">Aprovação da<\/tspan><tspan x="1000" dy="1.25em">&#60;demanda&#62;<\/tspan><\/text>/,
  );
  assert.match(html, />Entregues<\/text>/);
  for (const camada of ["linhas", "pontos", "polos", "planetas"])
    assert.match(html, new RegExp(`data-camada="${camada}"`));
  assert.match(html, /<p class="mesa-vazia muted" data-vazia>Nenhuma demanda em andamento\.<\/p>/);
  assert.match(html, /<ul data-eventos aria-live="polite"><li class="muted">Acompanhando o fluxo<\/li><\/ul>/);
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
      },
    ],
  });
  const html = paginaDaMesa(comPlaneta, true);
  assert.match(html, /data-vazia hidden>/);
  assert.match(html, /aria-pressed="true">Retomar<\/button>/);
  assert.equal(rotuloDaPausa(false), "Pausar");
});

test("o resumo diz quantos estão com agente, quantos aguardam você e quantas o mês entregou, no singular e no plural", () => {
  assert.equal(
    resumoDaMesa(constelacao({ comAgente: 3, aguardamVoce: 1, entreguesNoMes: 1 })),
    '<span><b class="resumo-agente">3</b> com agente</span><span><b class="resumo-aguarda">1</b> aguarda você</span><span><b class="resumo-entregue">1</b> entregue no mês</span>',
  );
  const plural = resumoDaMesa(constelacao({ aguardamVoce: 2, entreguesNoMes: 14 }));
  assert.match(plural, /2<\/b> aguardam você/);
  assert.match(plural, /14<\/b> entregues no mês/);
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
