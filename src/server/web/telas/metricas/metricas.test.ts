import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TipoMetrica, EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { MetricasDasDemandas, MetricasDoMes, MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import {
  cardsDoMes,
  contarMeses,
  type DadosDasMetricas,
  dica,
  type EstadoDasMetricas,
  evolucao,
  fraseDoMes,
  media,
  mesDe,
  paginaDeMetricas,
  focoNoPeriodo,
  periodoPadrao,
  proximaOrdem,
  resumo,
  rotuloMes,
  somarMeses,
  tabelaDaEvolucao,
  variacao,
} from "./metricas.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

/** O texto visível do HTML, sem tags e com os espaços juntados. */
const texto = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

type MetricasDaDemandaNoPeriodo = MetricasDasDemandas["demandas"][number];
type Nivel = MetricasDoMes["niveis"][number]["nivel"];
type Soma = Omit<MetricasDoMes["total"], "modelos">;

const consumo = (custo: number, entrada = 0, saida = 0, cacheLeitura = 0, cacheEscrita = 0, execucoes = 0): Soma => ({
  execucoes,
  falhas: 0,
  duracaoMs: 0,
  tokens: { entrada, saida, cacheLeitura, cacheEscrita, total: entrada + saida + cacheLeitura + cacheEscrita },
  custo: { conhecido: custo, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
  textoDoCusto: `US$ ${custo.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
});

const DEFINICOES: Record<TipoMetrica, { tipo: TipoMetrica; rotulo: string; fonte: string }> = {
  uso: { tipo: "uso", rotulo: "Uso", fonte: "Uso" },
  aprovacoes_e_reprovacoes: {
    tipo: "aprovacoes_e_reprovacoes",
    rotulo: "Reprovações no Gate",
    fonte: "Gate da demanda",
  },
  conformidade_com_o_plano: {
    tipo: "conformidade_com_o_plano",
    rotulo: "Conformidade do PR com o plano",
    fonte: "Plano × arquivos alterados",
  },
  alteracoes_posteriores: {
    tipo: "alteracoes_posteriores",
    rotulo: "Alterações posteriores no código",
    fonte: "Commits humanos posteriores na base",
  },
  exigencias_de_alteracao: {
    tipo: "exigencias_de_alteracao",
    rotulo: "Exigências de alteração",
    fonte: "Decisões de reprovação e Tentativas",
  },
  bugs_nos_arquivos_revisados: {
    tipo: "bugs_nos_arquivos_revisados",
    rotulo: "Bugs nos arquivos revisados",
    fonte: "Commits humanos posteriores na base",
  },
  nota_humana: { tipo: "nota_humana", rotulo: "Nota humana", fonte: "Gate do PR" },
};

/** As Métricas de cada Etapa, na ordem do fluxo da demanda. */
const METRICAS_DAS_ETAPAS: Record<EtapaTicket, TipoMetrica[]> = {
  entender_e_desenhar: ["uso", "aprovacoes_e_reprovacoes"],
  planejar: ["uso", "conformidade_com_o_plano"],
  implementar: ["uso", "alteracoes_posteriores"],
  revisar_rodada: ["uso", "exigencias_de_alteracao", "bugs_nos_arquivos_revisados"],
  encerrar_rodada: ["uso", "nota_humana"],
  ajustar_resultado: ["uso"],
  revisar_demanda: ["uso", "exigencias_de_alteracao", "bugs_nos_arquivos_revisados"],
  encerrar_demanda: ["uso"],
  resolver_conflito: ["uso"],
};

/** O valor de cada Métrica quando a Etapa não tem nada a mostrar. */
const USO_VAZIO = { ...consumo(0), modelos: [], custoExterno: { conhecido: 0, trabalhosSemCusto: 0, sessoes: 0 } };
const VALORES_VAZIOS: Record<TipoMetrica, unknown> = {
  uso: USO_VAZIO,
  aprovacoes_e_reprovacoes: { aprovacoes: 0, reprovacoes: 0 },
  conformidade_com_o_plano: { percentual: null, comuns: 0, uniao: 0, rodadas: [] },
  alteracoes_posteriores: { adicionadas: 0, alteradasPorHumanos: 0 },
  exigencias_de_alteracao: { reprovacoes: 0 },
  bugs_nos_arquivos_revisados: { alteradasPorHumanos: 0 },
  nota_humana: { soma: 0, quantidade: 0, media: null },
};

/** O Uso de uma Etapa com o custo, as execuções e os tokens de entrada dados; o resto é zero. */
const uso = (custo: number, execucoes = 0, entrada = 0, resto: Record<string, unknown> = {}) => ({
  ...USO_VAZIO,
  ...consumo(custo, entrada, 0, 0, 0, execucoes),
  ...resto,
});

type ValoresDasEtapas = Partial<Record<EtapaTicket, Partial<Record<TipoMetrica, unknown>>>>;

/** As nove Etapas, cada uma com as Métricas que o catálogo declara para ela, com os `valores` dados e zero no resto. */
const etapas = (valores: ValoresDasEtapas = {}): MetricasDoMes["etapas"] =>
  (Object.keys(METRICAS_DAS_ETAPAS) as EtapaTicket[]).map((etapa) => ({
    etapa,
    metricas: METRICAS_DAS_ETAPAS[etapa].map((tipo) => ({
      definicao: DEFINICOES[tipo],
      valor: valores[etapa]?.[tipo] ?? VALORES_VAZIOS[tipo],
    })),
  })) as MetricasDoMes["etapas"];

/** Um mês com custo, contagens e nota; a implementação concentra o custo e os tokens, como o total do mês. */
function mes(
  m: string,
  custo: number,
  n = 0,
  nota: number | null = null,
  outros: Partial<MetricasDoMes> = {},
): MetricasDoMes {
  return {
    mes: m,
    projeto: null,
    etapas: etapas({
      implementar: {
        uso: uso(custo, n, 1000 * custo, { duracaoMs: n * 60_000 }),
        alteracoes_posteriores: { adicionadas: 100, alteradasPorHumanos: n },
      },
      encerrar_rodada: {
        nota_humana: { soma: nota === null ? 0 : 2 * nota, quantidade: nota === null ? 0 : 2, media: nota },
      },
    }),
    total: { ...consumo(custo, 1000 * custo), modelos: [] },
    niveis: [],
    demandas: { registradas: n + 1, concluidas: n },
    tickets: { criados: n + 2, concluidos: n },
    prs: { abertos: n + 1, mergeados: n },
    ...outros,
  };
}

const MESES = [mes("2026-08", 10, 1, 4), mes("2026-09", 20, 3, null), mes("2026-10", 60, 2, 5)];

const ESTADO: EstadoDasMetricas = {
  projeto: "",
  de: "2026-08",
  ate: "2026-10",
  foco: "2026-10",
  metrica: "custo",
  ordem: ["custo", -1],
  tabela: false,
  detalhes: true,
  aba: "etapa",
};

/** O conteúdo da aba aberta nos detalhes do mês. */
const painel = (dados: DadosDasMetricas, e: EstadoDasMetricas): string =>
  /<div class="painel-do-recorte"[^>]*>([\s\S]*)<\/div><\/section>/.exec(paginaDeMetricas(dados, e))?.[1] ?? "";

const demanda = (
  d: Partial<MetricasDaDemandaNoPeriodo> & Pick<MetricasDaDemandaNoPeriodo, "demanda">,
): MetricasDaDemandaNoPeriodo => ({
  projeto: "loja",
  titulo: `Demanda ${d.demanda}`,
  estado: "em_execucao",
  ...consumo(1, 0, 0, 0, 0, 1),
  duracaoMs: 60_000,
  reprovacoes: 0,
  conformidade: null,
  nota: null,
  ...d,
});

const DADOS: DadosDasMetricas = {
  projetos: ["loja", "site <x>"],
  meses: MESES,
  demandas: [],
  interacao: { etapas: [], gates: [], artefatos: [], telas: [] },
  personas: [],
  totalDasDemandas: { ...consumo(0), conformidade: null, nota: null },
  atual: "2026-10",
};

process.env.TZ = "America/Sao_Paulo";

test("meses: somar, contar, o do instante, o rótulo e o período padrão", () => {
  assert.equal(somarMeses("2026-10", -11), "2025-11");
  assert.equal(somarMeses("2026-12", 1), "2027-01");
  assert.equal(contarMeses("2025-11", "2026-10"), 12);
  assert.equal(mesDe(Date.parse("2026-01-31T23:59:00-03:00")), "2026-01");
  assert.equal(rotuloMes("2026-03"), "mar/26");
  assert.deepEqual(periodoPadrao("2026-10"), { de: "2025-11", ate: "2026-10", foco: "2026-10" });
  assert.equal(focoNoPeriodo({ de: "2025-11", ate: "2026-10", foco: "2026-07" }), "2026-07");
  assert.equal(focoNoPeriodo({ de: "2025-11", ate: "2026-04", foco: "2026-07" }), "2026-04");
  assert.equal(focoNoPeriodo({ de: "2026-08", ate: "2026-10", foco: "2026-07" }), "2026-10");
});

test("números: média sem os vazios e a variação contra a média", () => {
  assert.equal(media([4, null, 5]), 4.5);
  assert.equal(media([null]), null);
  assert.match(variacao(150, 100), /▲ 50%/);
  assert.match(variacao(50, 100), /▼ 50%/);
  assert.match(variacao(100, 100), /= 0%/);
  assert.deepEqual([variacao(null, 1), variacao(1, null), variacao(1, 0)], ["", "", ""]);
});

test("resumo: o mês em foco contra a média dos anteriores do período", () => {
  assert.equal(
    resumo({ de: "2025-11", foco: "2026-10" }),
    "out/26 comparado com a média dos 11 meses anteriores (nov/25 a set/26)",
  );
  assert.equal(resumo({ de: "2026-09", foco: "2026-10" }), "out/26 comparado com o mês anterior (set/26)");
  assert.equal(
    texto(resumo({ de: "2026-10", foco: "2026-10" })),
    "out/26 é o primeiro mês do período: sem média para comparar",
  );
});

test("filtros: projetos escapados, meses dos últimos 36 sem os que passam de 24 e a volta ao período padrão", () => {
  const html = paginaDeMetricas(DADOS, ESTADO);
  assert.match(html, /<h1>Métricas<\/h1><span class="resumo">out\/26 comparado com a média dos 2 meses anteriores/);
  assert.match(
    html,
    /<option value="">Todos os projetos<\/option><option value="loja">loja<\/option><option value="site &#60;x&#62;">/,
  );
  const de = /aria-label="De" data-filtro="de">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? "";
  assert.equal((de.match(/<option/g) ?? []).length, 36);
  assert.match(de, /value="2023-11" disabled>nov\/23/);
  assert.match(de, /value="2024-11">nov\/24/);
  assert.match(de, /value="2026-08" selected>ago\/26/);
  const ate = /aria-label="Até" data-filtro="ate">([\s\S]*?)<\/select>/.exec(html)?.[1] ?? "";
  assert.match(ate, /value="2026-07" disabled>/);
  assert.match(ate, /value="2026-10" selected>/);
  assert.match(html, /<button type="button" class="btn btn-fantasma" data-padrao>últimos 12 meses<\/button>/);
  const padrao = paginaDeMetricas({ ...DADOS, meses: [mes("2026-10", 1)] }, { ...ESTADO, de: "2025-11" });
  assert.doesNotMatch(padrao, /data-padrao/);
  assert.match(paginaDeMetricas({ ...DADOS, projetos: [] }, { ...ESTADO, projeto: "loja" }), /<option value="">Todos/);
});

test("cards: os quatro do topo e os outros indicadores, com valor, média dos anteriores e variação; mês sem nota mostra —", () => {
  const topo = (dados: DadosDasMetricas, e: EstadoDasMetricas) =>
    texto(/<div class="kpis">[\s\S]*?<\/button><\/div>/.exec(paginaDeMetricas(dados, e))?.[0] ?? "");
  const outros = (dados: DadosDasMetricas, e: EstadoDasMetricas) =>
    texto(
      /<div class="kpis kpis-outros">[\s\S]*?<\/button><\/div>/.exec(painel(dados, { ...e, aba: "outros" }))?.[0] ?? "",
    );
  assert.equal(
    topo(DADOS, ESTADO),
    "Custo US$ 60,00 média US$ 15,00 ▲ 300% Demandas concluídas 2 de 3 registradas média 2 = 0% " +
      "PRs mergeados 2 de 3 abertos média 2 = 0% Nota humana 5,0 de 5 · 2 notas média 4,0 ▲ 25%",
  );
  assert.equal(
    outros(DADOS, ESTADO),
    "Tokens 60,0 mil média 15,0 mil ▲ 300% Tickets concluídos 2 de 4 criados média 2 = 0% " +
      "Alterações posteriores (linhas) 2 de 100 adicionadas média 2 = 0%",
  );
  assert.match(
    painel(DADOS, { ...ESTADO, aba: "outros" }),
    /<p>out\/26 · clique num indicador para vê-lo no gráfico por mês<\/p>/,
  );
  assert.match(
    topo(DADOS, { ...ESTADO, foco: "2026-09" }),
    /^Custo US\$ 20,00 média US\$ 10,00 ▲ 100%.*Nota humana — de 5 · 0 notas média 4,0$/,
  );
  assert.match(topo(DADOS, { ...ESTADO, foco: "2026-08" }), /^Custo US\$ 10,00 sem meses anteriores Demandas/);
  const semNotas = { ...DADOS, meses: [mes("2026-09", 1), mes("2026-10", 1, 1, 3)] };
  assert.match(topo(semNotas, { ...ESTADO, de: "2026-09" }), /Nota humana 3,0 de 5 · 2 notas média —$/);
  assert.match(paginaDeMetricas(DADOS, { ...ESTADO, metrica: "nota" }), /data-metrica="nota" aria-pressed="true"/);
  const meia = { ...DADOS, meses: [mes("2026-08", 1, 1), mes("2026-09", 1, 2), mes("2026-10", 1, 2)] };
  assert.match(topo(meia, ESTADO), /Demandas concluídas 2 de 3 registradas média 1,5 ▲ 33%/);
  const milhares = {
    ...DADOS,
    meses: [
      mes("2026-10", 1, 24_929, null, {
        etapas: etapas({
          implementar: { alteracoes_posteriores: { adicionadas: 289_424, alteradasPorHumanos: 24_929 } },
        }),
      }),
    ],
  };
  const doMes = { ...ESTADO, de: "2026-10" };
  assert.match(topo(milhares, doMes), /24\.929 de 24\.930 registradas .* 24\.929 de 24\.930 abertos/);
  assert.match(outros(milhares, doMes), /24\.929 de 24\.931 criados .* 24\.929 de 289\.424 adicionadas/);
});

test("evolução: colunas no tom de cada mês, um só eixo com a grade, a linha da média, o valor do foco e o eixo de cada métrica", () => {
  const grafico = evolucao(MESES, ESTADO);
  assert.equal((grafico.match(/class="coluna-do-mes"/g) ?? []).length, 3);
  assert.match(grafico, /<div class="colunas-dos-meses" role="group" aria-label="Mês em foco">/);
  assert.deepEqual(
    [...grafico.matchAll(/class="barra-do-mes ([a-z-]+)" style="height:([\d.]+%)"/g)].map((m) => [m[1], m[2]]),
    [
      ["barra-da-media", "16.7%"],
      ["barra-da-media", "33.3%"],
      ["barra-do-foco", "100.0%"],
    ],
  );
  assert.match(
    grafico,
    /data-mes="2026-10" aria-pressed="true" aria-label="out\/26: US\$ 60,00">.*<span class="valor-da-coluna" style="bottom:100.0%">US\$ 60,00<\/span>/,
  );
  assert.match(grafico, /data-mes="2026-08" aria-pressed="false" aria-label="ago\/26: US\$ 10,00">/);
  assert.equal((grafico.match(/valor-da-coluna/g) ?? []).length, 1);
  assert.deepEqual(
    [...grafico.matchAll(/<span class="grade-do-eixo" style="bottom:([\d.]+%)"><span>([^<]+)</g)].map((m) => [
      m[1],
      m[2],
    ]),
    [
      ["0.0%", "$0"],
      ["33.3%", "$20"],
      ["66.7%", "$40"],
      ["100.0%", "$60"],
    ],
  );
  assert.match(grafico, /<span class="linha-da-media" style="bottom:25.0%"><span>média US\$ 15,00<\/span>/);
  assert.match(grafico, /<span>ago\/26<\/span><span>set\/26<\/span><span class="foco">out\/26<\/span>/);
  assert.match(evolucao(MESES, { ...ESTADO, foco: "2026-09" }), /class="barra-do-mes barra-posterior"/);
  assert.doesNotMatch(evolucao(MESES, { ...ESTADO, foco: "2026-08" }), /linha-da-media/);
  const nota = evolucao(MESES, { ...ESTADO, metrica: "nota", foco: "2026-09" });
  assert.match(nota, /<span>5<\/span>/);
  assert.equal((nota.match(/class="barra-do-mes/g) ?? []).length, 2);
  assert.match(nota, /aria-label="set\/26: —">/);
  assert.doesNotMatch(nota, /valor-da-coluna/);
  assert.match(evolucao(MESES, { ...ESTADO, metrica: "demandas" }), /<span>3<\/span>/);
  const zerado = evolucao([mes("2026-10", 0)], { ...ESTADO, metrica: "tokens", de: "2026-10" });
  assert.match(zerado, /<span>1<\/span>/);
  assert.doesNotMatch(zerado, /class="barra-do-mes/);
  assert.match(zerado, /<span class="valor-da-coluna" style="bottom:0.0%">0<\/span>/);
  assert.match(evolucao([mes("2026-10", 0)], { ...ESTADO, de: "2026-10" }), /<span>\$0,5<\/span>/);
});

test("evolução: o título e a legenda acompanham o card escolhido, e a média sai da legenda sem meses anteriores", () => {
  const html = paginaDeMetricas(DADOS, { ...ESTADO, metrica: "prs" });
  assert.match(
    html,
    /<section class="evolucao superficie" aria-label="Evolução por mês"><div class="cabeca-da-evolucao"><h2>PRs mergeados por mês<\/h2>/,
  );
  assert.equal(
    texto(/<div class="legenda-do-grafico">[\s\S]*?<\/div>/.exec(html)?.[0] ?? ""),
    "out/26 meses da média média",
  );
  const primeiro = paginaDeMetricas(DADOS, { ...ESTADO, foco: "2026-08" });
  assert.equal(texto(/<div class="legenda-do-grafico">[\s\S]*?<\/div>/.exec(primeiro)?.[0] ?? ""), "ago/26");
});

test("dica: o valor, o par e, no foco, a média dos anteriores; mês fora do período é defeito", () => {
  assert.deepEqual(dica(MESES, ESTADO, "2026-10"), {
    titulo: "out/26 · em foco",
    linhas: [
      ["var(--acento)", "US$ 60,00", "custo"],
      ["var(--mudo)", "US$ 15,00", "média dos anteriores"],
    ],
  });
  assert.deepEqual(dica(MESES, { ...ESTADO, metrica: "nota" }, "2026-09"), {
    titulo: "set/26 · clique para focar",
    linhas: [
      ["var(--acento)", "—", "nota humana"],
      ["var(--mudo)", "0", "notas dadas"],
    ],
  });
  assert.equal(dica(MESES, { ...ESTADO, foco: "2026-08" }, "2026-08").linhas.length, 1);
  assert.throws(() => dica(MESES, ESTADO, "2020-01"), /2020-01 está fora do período/);
});

test("ver tabela: os números do gráfico mês a mês, com o par quando há", () => {
  assert.equal(
    texto(tabelaDaEvolucao(MESES, { ...ESTADO, metrica: "prs" })),
    "Mês PRs mergeados abertos ago/26 1 2 set/26 3 4 out/26 · em foco 2 3",
  );
  assert.match(
    texto(tabelaDaEvolucao(MESES, { ...ESTADO, metrica: "demandas" })),
    /^Mês Demandas concluídas registradas ago\/26 1 2/,
  );
  assert.match(
    texto(tabelaDaEvolucao(MESES, { ...ESTADO, metrica: "tickets" })),
    /^Mês Tickets concluídos criados ago\/26 1 3/,
  );
  assert.match(texto(tabelaDaEvolucao(MESES, { ...ESTADO, metrica: "nota" })), /set\/26 — 0 out\/26/);
  assert.match(
    texto(tabelaDaEvolucao(MESES, { ...ESTADO, metrica: "alteracoes" })),
    /^Mês Alterações posteriores \(linhas\) linhas adicionadas ago\/26 1 100/,
  );
  assert.equal(
    texto(tabelaDaEvolucao(MESES, ESTADO)),
    "Mês Custo ago/26 US$ 10,00 set/26 US$ 20,00 out/26 · em foco US$ 60,00",
  );
  const pagina = paginaDeMetricas(DADOS, { ...ESTADO, tabela: true });
  assert.match(pagina, /data-tabela>ver gráfico<\/button><\/div>\s*<div data-evolucao><div class="rola">/);
  assert.doesNotMatch(pagina, /class="legenda-do-grafico">/);
  assert.match(
    paginaDeMetricas(DADOS, ESTADO),
    /data-tabela>ver tabela<\/button><\/div>\s*<div data-evolucao><div class="grafico-mensal">/,
  );
});

/** As seções de Etapa da página, com o texto de cada uma. */
const secoesDaPagina = (html: string) =>
  [...html.matchAll(/<section class="etapa-metricas superficie" aria-label="([^"]+)">([\s\S]*?)<\/section>/g)].map(
    (m) => ({ titulo: m[1] ?? "", html: m[2] ?? "", texto: texto(m[2] ?? "") }),
  );

test("por etapa: uma seção para cada uma das nove Etapas, com o título, o modo e as Métricas que o catálogo declara", () => {
  const secoes = secoesDaPagina(paginaDeMetricas(DADOS, ESTADO));
  const rotulos = (html: string) => [...html.matchAll(/<span class="rotulo">([^<]*)<\/span>/g)].map((m) => m[1]);
  const revisao = ["Exigências de alteração", "Bugs nos arquivos revisados", "Uso"];
  assert.deepEqual(
    secoes.map((s) => [s.titulo, rotulos(s.html)]),
    [
      ["Entender e desenhar", ["Reprovações no Gate", "Uso"]],
      ["Planejar", ["Conformidade do PR com o plano", "Uso"]],
      ["Implementar", ["Alterações posteriores no código", "Uso"]],
      ["Revisar rodada", revisao],
      ["Encerrar rodada", ["Nota humana", "Uso"]],
      ["Revisar demanda", revisao],
      ["Encerrar demanda", ["Uso"]],
      ["Resolver conflito", ["Uso"]],
      ["Ajustar Resultado", ["Uso"]],
    ],
  );
  assert.deepEqual(
    secoes.map((s) => /<span class="sub">([^<]*)<\/span>/.exec(s.html)?.[1]),
    [
      "Não Gerenciado · por Demanda",
      "Gerenciado · por Demanda",
      "Gerenciado · por Rodada",
      "Gerenciado · por Rodada",
      "Gerenciado · por Rodada",
      "Gerenciado · por Demanda",
      "Fabriquinha · por Demanda",
      "Gerenciado · por Demanda",
      "Gerenciado (interativo) · por Rodada",
    ],
  );
  assert.equal((secoes[6]?.html.match(/Só Uso: o catálogo não declara outra Métrica\./g) ?? []).length, 1);
  assert.match(secoes[1]?.texto ?? "", /Plano × arquivos alterados/);
  assert.match(secoes[4]?.texto ?? "", /Gate do PR/);
  const html = paginaDeMetricas(DADOS, ESTADO);
  assert.match(
    html,
    /<div class="descricao-do-recorte"><p>out\/26 · as Métricas de Sucesso de cada Etapa e o Uso, contra a média dos meses anteriores<\/p><div class="legenda-do-grafico legenda-dos-tokens">/,
  );
});

test("por etapa: o valor de cada Métrica de Sucesso contra a média dos meses anteriores, e — onde não há o que medir", () => {
  const anterior: ValoresDasEtapas = {
    entender_e_desenhar: { aprovacoes_e_reprovacoes: { aprovacoes: 1, reprovacoes: 1 } },
    planejar: { conformidade_com_o_plano: { percentual: 71, comuns: 1, uniao: 1, rodadas: [] } },
    implementar: { alteracoes_posteriores: { adicionadas: 1000, alteradasPorHumanos: 600 } },
    revisar_rodada: {
      exigencias_de_alteracao: { reprovacoes: 3 },
      bugs_nos_arquivos_revisados: { alteradasPorHumanos: 4 },
    },
    encerrar_rodada: { nota_humana: { soma: 8, quantidade: 2, media: 4 } },
  };
  const atual: ValoresDasEtapas = {
    entender_e_desenhar: { aprovacoes_e_reprovacoes: { aprovacoes: 5, reprovacoes: 2 } },
    planejar: {
      conformidade_com_o_plano: {
        percentual: 78,
        comuns: 7,
        uniao: 9,
        rodadas: Array.from({ length: 9 }, () => ({}) as never),
      },
    },
    implementar: { alteracoes_posteriores: { adicionadas: 13_904, alteradasPorHumanos: 312 } },
    revisar_rodada: {
      exigencias_de_alteracao: { reprovacoes: 1 },
      bugs_nos_arquivos_revisados: { alteradasPorHumanos: 0 },
    },
    encerrar_rodada: { nota_humana: { soma: 9, quantidade: 2, media: 4.5 } },
  };
  const pagina = (m: ValoresDasEtapas, anteriores: ValoresDasEtapas[] = [anterior]) =>
    secoesDaPagina(
      paginaDeMetricas(
        {
          ...DADOS,
          meses: [
            ...anteriores.map((v, i) => mes(`2026-0${String(i + 1)}`, 0, 0, null, { etapas: etapas(v) })),
            mes("2026-10", 0, 0, null, { etapas: etapas(m) }),
          ],
        },
        { ...ESTADO, de: "2026-01" },
      ),
    );
  const secoes = pagina(atual);
  assert.match(
    secoes[0]?.texto ?? "",
    /^Entender e desenhar .* Reprovações no Gate 2 de 7 Gates · 5 aprovações média 1 ▲ 100% Gate da demanda/,
  );
  assert.match(
    secoes[1]?.texto ?? "",
    /Conformidade do PR com o plano 0,78 Jaccard médio · 9 PRs média 0,71 ▲ 10% Plano × arquivos alterados/,
  );
  assert.match(
    secoes[2]?.texto ?? "",
    /Alterações posteriores no código 312 de 13\.904 linhas adicionadas média 600 ▼ 48% Commits humanos posteriores na base/,
  );
  assert.match(
    secoes[3]?.texto ?? "",
    /Exigências de alteração 1 reprovação média 3 ▼ 67% .* Bugs nos arquivos revisados 0 linhas alteradas por humanos média 4 ▼ 100%/,
  );
  assert.match(secoes[4]?.texto ?? "", /Nota humana 4,5 de 5 · 2 notas média 4,0 ▲ 13% Gate do PR/);
  const vazio = pagina({}, []);
  assert.match(vazio[4]?.texto ?? "", /Nota humana — de 5 · 0 notas sem meses anteriores/);
  assert.match(vazio[1]?.texto ?? "", /Conformidade do PR com o plano — Jaccard médio · 0 PRs sem meses anteriores/);
  assert.match(pagina({}, [{}])[4]?.texto ?? "", /Nota humana — de 5 · 0 notas média —/);
  assert.match(pagina(atual, [{}, anterior])[4]?.texto ?? "", /Nota humana 4,5 de 5 · 2 notas média 4,0 ▲ 13%/);
  assert.match(
    pagina({}, [{}])[0]?.texto ?? "",
    /Reprovações no Gate 0 de 0 Gates · 0 aprovações média 0 Gate da demanda/,
  );
});

test("por etapa: o Uso de cada Etapa com o custo, a média, a fonte e os modelos na escala do maior deles", () => {
  const modelo = (nome: string, custo: number | null, entrada: number, cache = 0) => ({
    modelo: nome,
    tokens_entrada: entrada,
    tokens_saida: 0,
    tokens_cache_leitura: cache,
    tokens_cache_escrita: 0,
    custo,
    chamadas: 0,
  });
  const externo = { conhecido: 0, trabalhosSemCusto: 0, sessoes: 5 };
  const anterior = mes("2026-09", 0, 0, null, {
    etapas: etapas({
      implementar: { uso: uso(10, 2) },
      planejar: { uso: uso(4, 1) },
      entender_e_desenhar: { uso: uso(2) },
    }),
  });
  const atual = mes("2026-10", 0, 0, null, {
    etapas: etapas({
      entender_e_desenhar: {
        uso: uso(4.2, 0, 9_800_000, {
          textoDoCusto: "≥ US$ 4,20 (2 sessões sem custo)",
          custo: { conhecido: 4.2, trabalhosSemCusto: 2, trabalhosComCustoEstimado: 0 },
          custoExterno: externo,
          modelos: [modelo("claude-bridge/claude-opus-5-5", 4.2, 100, 6_000_000), modelo("local", null, 50)],
        }),
      },
      implementar: {
        uso: uso(15, 3, 0, {
          falhas: 1,
          duracaoMs: 3 * 60_000 + 30_000,
          modelos: [
            modelo("openai-codex/gpt-6.1-sol", 0, 1_000_000),
            modelo("claude-bridge/claude-sonnet-5-5", 15, 2_000_000),
          ],
        }),
      },
      encerrar_demanda: { uso: uso(0, 3, 0, { duracaoMs: 126_000 }) },
    }),
  });
  const secoes = secoesDaPagina(paginaDeMetricas({ ...DADOS, meses: [anterior, atual] }, { ...ESTADO, de: "2026-09" }));
  const [entender, planejar, implementar] = [secoes[0], secoes[1], secoes[2]];
  assert.match(
    entender?.html ?? "",
    /<span class="kpi-valor">≥ US\$ 4,20 <small class="sem-custo">\(2 sessões sem custo\)<\/small><\/span>/,
  );
  assert.match(
    entender?.texto ?? "",
    /Uso ≥ US\$ 4,20 \(2 sessões sem custo\) média US\$ 2,00 ▲ 110% 9,8 M tokens · 5 sessões declaradas pelo produtor /,
  );
  assert.match(
    implementar?.texto ?? "",
    /Uso US\$ 15,00 média US\$ 10,00 ▲ 50% 0 tokens · 3 execuções · 1 falha · 1 min 10 s por execução /,
  );
  assert.match(
    planejar?.texto ?? "",
    /Uso US\$ 0,00 média US\$ 4,00 ▼ 100% 0 tokens · 0 execuções · 0 falhas Nenhum modelo usado em out\/26\./,
  );
  assert.match(secoes[6]?.texto ?? "", /0 tokens · 3 execuções · 0 falhas · 42 s por execução/);
  assert.match(
    implementar?.texto ?? "",
    /claude-sonnet-5-5 claude-bridge 2,0 M US\$ 15,00 gpt-6\.1-sol openai-codex 1,0 M US\$ 0,00/,
  );
  assert.match(entender?.texto ?? "", /claude-opus-5-5 claude-bridge 6,0 M US\$ 4,20 local 50 sem custo/);
  assert.match(entender?.html ?? "", /<div class="trilha" style="width:100.0%">/);
  assert.match(implementar?.html ?? "", /<div class="trilha" style="width:33.3%">/);
  assert.match(implementar?.html ?? "", /<div class="trilha" style="width:16.7%">/);
  assert.match(secoes[7]?.texto ?? "", /Uso US\$ 0,00 média US\$ 0,00 0 tokens/);
});

test("por nível: cada nível do agrupamento com a soma do mês, e o aviso quando há sessão sem custo", () => {
  const nivel = (n: Nivel, grupos: number, textoDoCusto: string) => ({
    nivel: n,
    grupos,
    total: { ...consumo(0, 100, 20, 30, 40, 5), textoDoCusto },
  });
  const textoComSessaoSemCusto = "≥ US$ 2,00 (1 sessão sem custo)";
  const niveis = [
    nivel("execucao", 5, "US$ 2,00"),
    nivel("sessao", 3, textoComSessaoSemCusto),
    nivel("ticket", 3, textoComSessaoSemCusto),
    nivel("rodada", 2, textoComSessaoSemCusto),
    nivel("demanda", 1, textoComSessaoSemCusto),
    nivel("projeto", 1, textoComSessaoSemCusto),
  ];
  const doNivel = { ...ESTADO, de: "2026-10", aba: "nivel" as const };
  const secao = painel(
    {
      ...DADOS,
      meses: [
        mes("2026-10", 2, 1, null, {
          niveis,
          total: {
            ...consumo(2),
            custo: { conhecido: 2, trabalhosSemCusto: 2, trabalhosComCustoEstimado: 0 },
            modelos: [],
          },
        }),
      ],
    },
    doNivel,
  );
  assert.equal(
    texto(secao),
    "out/26 · execução → sessão → ticket → rodada → demanda → projeto: a soma de cada nível é o total do mês " +
      "Nível Grupos Execuções Tokens Custo Execução 5 5 190 US$ 2,00 " +
      `Sessão 3 5 190 ${textoComSessaoSemCusto} Ticket 3 5 190 ${textoComSessaoSemCusto} Rodada 2 5 190 ${textoComSessaoSemCusto} ` +
      `Demanda 1 5 190 ${textoComSessaoSemCusto} Projeto 1 5 190 ${textoComSessaoSemCusto} ` +
      "≥: 2 sessões sem custo informado; o custo delas fica fora da soma.",
  );
  const completo = painel({ ...DADOS, meses: [mes("2026-10", 2, 1, null, { niveis })] }, doNivel);
  assert.doesNotMatch(texto(completo), /≥:/);
  const uma = {
    ...consumo(2),
    custo: { conhecido: 2, trabalhosSemCusto: 1, trabalhosComCustoEstimado: 0 },
    modelos: [],
  };
  assert.match(
    texto(painel({ ...DADOS, meses: [mes("2026-10", 2, 1, null, { niveis, total: uma })] }, doNivel)),
    /≥: 1 sessão sem custo informado;/,
  );
});

test("por modelo: custo e tokens por tipo, do mais caro ao mais barato, custo desconhecido à parte e sem segmento vazio", () => {
  const uso = (modelo: string, provedor: string, custo: number | null, entrada = 0, saida = 0, cl = 0, ce = 0) => ({
    modelo: `${provedor}/${modelo}`,
    tokens_entrada: entrada,
    tokens_saida: saida,
    tokens_cache_leitura: cl,
    tokens_cache_escrita: ce,
    custo,
    chamadas: 0,
  });
  const modelos = [
    uso("qwen <3>", "llamacpp", 0, 100),
    uso("claude-opus-5-5", "anthropic", 9, 2_000_000, 400_000, 6_000_000, 300_000),
    uso("claude-haiku", "anthropic", 0, 200),
    uso("local", "llamacpp", null, 50),
    uso("local-2", "llamacpp", null, 40),
    { ...uso("", "", null, 30), modelo: "sem-provedor" },
  ];
  const doModelo = { ...ESTADO, de: "2026-10", aba: "modelo" as const };
  const secao = painel(
    { ...DADOS, meses: [mes("2026-10", 9, 0, null, { total: { ...consumo(9), modelos } })] },
    doModelo,
  );
  assert.equal(
    texto(secao),
    "out/26 · tokens por tipo e custo como o pi calculou cache entrada saída claude-opus-5-5 anthropic 8,7 M US$ 9,00 claude-haiku anthropic 200 US$ 0,00 qwen &#60;3&#62; llamacpp 100 US$ 0,00 local llamacpp 50 sem custo local-2 llamacpp 40 sem custo sem-provedor 30 sem custo",
  );
  assert.match(secao, /<div class="lista-de-modelos"><div class="uso-modelo">/);
  assert.match(
    secao,
    /<div class="trilha" style="width:100.0%"><i style="flex:6300000;background:var\(--serie-3\)" title="cache 6,3 M"><\/i><i style="flex:2000000;background:var\(--serie-1\)" title="entrada 2,0 M"><\/i><i style="flex:400000;background:var\(--serie-2\)" title="saída 400,0 mil"><\/i><\/div>/,
  );
  assert.match(secao, /style="width:0.0%"><i style="flex:200;background:var\(--serie-1\)"/);
  assert.equal(
    painel(DADOS, doModelo),
    '<div class="descricao-do-recorte"><p>Nenhum modelo usado em out/26.</p></div>',
  );
  assert.match(paginaDeMetricas(DADOS, ESTADO), /<p class="muted">Nenhum modelo usado em out\/26.<\/p>/);
  const semTokens = [uso("m", "p", 0)];
  const zerado = painel(
    { ...DADOS, meses: [mes("2026-10", 0, 0, null, { total: { ...consumo(0), modelos: semTokens } })] },
    doModelo,
  );
  assert.match(zerado, /<div class="trilha" style="width:0.0%"><\/div>/);
});

test("custo estimado pelo catálogo: o aviso em destaque próprio, a marca no modelo e a nota sob os níveis", () => {
  const estimado = { conhecido: 3, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 1 };
  const textoDoCusto = "US$ 3,00 (estimado em 1 sessão)";
  const modelos = [
    {
      modelo: "claude-bridge/claude-haiku-5-5",
      tokens_entrada: 1_000_000,
      tokens_saida: 0,
      tokens_cache_leitura: 0,
      tokens_cache_escrita: 0,
      custo: 3,
      custo_estimado: true as const,
      chamadas: 0,
    },
  ];
  const total = { ...consumo(3), custo: estimado, textoDoCusto, modelos };
  const dados = {
    ...DADOS,
    meses: [
      mes("2026-10", 3, 1, null, {
        total,
        niveis: [{ nivel: "execucao" as const, grupos: 1, total }],
        etapas: etapas({ implementar: { uso: uso(3, 1, 1_000_000, { custo: estimado, textoDoCusto, modelos }) } }),
      }),
    ],
  };
  const html = paginaDeMetricas(dados, { ...ESTADO, de: "2026-10" });
  assert.match(html, /<span class="kpi-valor">US\$ 3,00 <small class="estimado">\(estimado em 1 sessão\)<\/small>/);
  assert.match(
    secoesDaPagina(html)[2]?.html ?? "",
    /<span class="kpi-valor">US\$ 3,00 <small class="estimado">\(estimado em 1 sessão\)<\/small><\/span>/,
  );
  assert.doesNotMatch(html, /class="sem-custo"/);
  assert.match(html, /<b>US\$ 3,00 <small class="estimado">estimado<\/small><\/b>/);
  const porModelo = painel(dados, { ...ESTADO, de: "2026-10", aba: "modelo" });
  assert.match(
    texto(porModelo),
    /^out\/26 · tokens por tipo e custo como o pi calculou ou, marcado, estimado pelo preço do catálogo /,
  );
  const porNivel = painel(dados, { ...ESTADO, de: "2026-10", aba: "nivel" });
  assert.match(
    texto(porNivel),
    /estimado: o pi não informou o custo de 1 sessão; ele foi estimado pelo preço do catálogo de modelos\.$/,
  );
});

test("por demanda: ordenável pelo cabeçalho, com link, projeto só em todos, estado, nota e o total", () => {
  const demandas = [
    demanda({
      demanda: "I-3",
      titulo: "Busca <b>",
      ...consumo(5, 1000, 0, 0, 0, 4),
      duracaoMs: 3_600_000,
    }),
    demanda({
      demanda: "I-12",
      projeto: "site",
      estado: "gate_demanda",
      nota: 4,
      conformidade: 78,
      falhas: 1,
      reprovacoes: 2,
      textoDoCusto: "≥ US$ 1,00 (1 sessão sem custo)",
    }),
    demanda({ demanda: "I-7", titulo: "Cache", estado: "concluida" }),
  ];
  const totalDasDemandas = {
    ...consumo(7, 1000),
    textoDoCusto: "≥ US$ 7,00 (1 sessão sem custo)",
    conformidade: 79,
    nota: 4.25,
  };
  const daDemanda = { ...ESTADO, aba: "demanda" as const };
  const ids = (e: Partial<EstadoDasMetricas>) =>
    [
      ...paginaDeMetricas({ ...DADOS, demandas, totalDasDemandas }, { ...daDemanda, ...e }).matchAll(
        /class="id" href="[^"]+">(I-\d+)</g,
      ),
    ].map((m) => m[1]);
  assert.deepEqual(ids({}), ["I-3", "I-12", "I-7"]);
  assert.deepEqual(ids({ ordem: ["demanda", 1] }), ["I-3", "I-7", "I-12"]);
  assert.deepEqual(ids({ ordem: ["titulo", 1] }), ["I-3", "I-7", "I-12"]);
  assert.deepEqual(ids({ ordem: ["projeto", -1] }), ["I-12", "I-3", "I-7"]);
  assert.deepEqual(ids({ ordem: ["estado", 1] }), ["I-12", "I-7", "I-3"]);
  assert.deepEqual(ids({ ordem: ["tokens", -1] }), ["I-3", "I-12", "I-7"]);
  assert.deepEqual(ids({ ordem: ["duracao", -1] }), ["I-3", "I-12", "I-7"]);
  assert.deepEqual(ids({ ordem: ["nota", 1] }), ["I-3", "I-7", "I-12"]);
  assert.deepEqual(ids({ ordem: ["falhas", -1] }), ["I-12", "I-3", "I-7"]);
  assert.deepEqual(ids({ ordem: ["conformidade", -1] }), ["I-12", "I-3", "I-7"]);

  const html = paginaDeMetricas({ ...DADOS, demandas, totalDasDemandas }, daDemanda);
  assert.match(
    html,
    /<th class="num ordenavel" aria-sort="descending"><button type="button" data-ordem="custo">Custo<\/button><\/th>/,
  );
  assert.match(
    html,
    /<a class="id" href="\/demandas\/I-12">I-12<\/a><\/td>\s*<td class="titulo-da-demanda">Demanda I-12<\/td>\s*<td class="muted">site<\/td>\s*<td><span class="pill pill-aguarda">Aprovação da demanda<\/span>/,
  );
  assert.match(html, /<td class="num">≥ US\$ 1,00 \(1 sessão sem custo\)<\/td>/);
  assert.match(html, /<td class="num">0,78<\/td><td class="num">4,0<\/td>/);
  assert.match(html, /<td class="num">—<\/td><td class="num">—<\/td><\/tr>/);
  assert.match(html, /data-ordem="conformidade">Conformidade<\/button>[\s\S]*data-ordem="nota">Nota humana<\/button>/);
  assert.match(html, /Busca &#60;b&#62;/);
  assert.match(html, /<span class="pill pill-ok">Concluída<\/span>/);
  assert.doesNotMatch(html, /Iterações/);
  assert.equal(
    texto(/<tfoot>(?:(?!<tfoot>)[\s\S])*?<\/tfoot>(?![\s\S]*<tfoot>)/.exec(html)?.[0] ?? ""),
    "3 demandas ≥ US$ 7,00 (1 sessão sem custo) 1,0 mil 6 1 2 1 h 2 min 0,79 4,3",
  );
  assert.match(
    html,
    /<p>Demandas com execução de ago\/26 a out\/26 · todos os projetos · clique no cabeçalho para ordenar · ≥ há sessão sem custo informado · conformidade: Jaccard do plano × arquivos alterados · nota: média do Gate do PR/,
  );

  const loja = paginaDeMetricas(
    { ...DADOS, demandas, totalDasDemandas },
    { ...daDemanda, projeto: "loja", ordem: ["custo", 1] },
  );
  assert.doesNotMatch(loja, /data-ordem="projeto"/);
  assert.match(loja, /aria-sort="ascending"/);
  assert.match(loja, /<td colspan="3">3 demandas/);
  assert.match(loja, /· loja · clique/);
  assert.match(paginaDeMetricas(DADOS, daDemanda), /Nenhuma demanda com execução no período./);
});

test("próxima ordem: a mesma coluna inverte; outra começa crescente no texto, na demanda e no estado", () => {
  assert.deepEqual(proximaOrdem(["custo", -1], "custo"), ["custo", 1]);
  assert.deepEqual(proximaOrdem(["custo", 1], "custo"), ["custo", -1]);
  assert.deepEqual(proximaOrdem(["custo", -1], "titulo"), ["titulo", 1]);
  assert.deepEqual(proximaOrdem(["custo", -1], "demanda"), ["demanda", 1]);
  assert.deepEqual(proximaOrdem(["custo", -1], "estado"), ["estado", 1]);
  assert.deepEqual(proximaOrdem(["titulo", 1], "execucoes"), ["execucoes", -1]);
});

test("Projeto: os 6 cards do mês corrente", () => {
  const m = mes("2026-10", 38.42, 7, null, {
    total: { ...consumo(38.42, 2_200_000, 400_000, 6_000_000, 300_000, 902), modelos: [] },
  });
  assert.equal(
    texto(cardsDoMes(m)),
    "Custo · outubro US$ 38,42 902 execuções Tokens 8,9 M 2,2 M entrada · 400,0 mil saída · 6,0 M cache lido · 300,0 mil cache escrito Demandas 8 / 7 registradas / concluídas Tickets 9 / 7 criados / concluídos PRs 8 / 7 abertos / mergeados Alterações posteriores 7 / 100 linhas alteradas / adicionadas",
  );
  assert.match(
    cardsDoMes(mes("2026-01", 0, 0, null, { total: { ...consumo(0, 0, 0, 0, 0, 1), modelos: [] } })),
    /1 execução</,
  );
  const parcial = { ...m, total: { ...m.total, textoDoCusto: "≥ US$ 1,00 (1 sessão sem custo)" } };
  assert.match(texto(cardsDoMes(parcial)), /Custo · outubro ≥ US\$ 1,00 \(1 sessão sem custo\)/);
});

test("Início: a frase do mês corrente de todos os projetos, com o link para as Métricas", () => {
  const m = mes("2026-10", 1302.24, 102, null, {
    total: { ...consumo(1302.24, 2_000_000_000, 4_500_000, 300_000_000, 0, 9), modelos: [] },
  });
  assert.equal(
    texto(fraseDoMes(m)),
    "Outubro de 2026, todos os projetos: US$ 1.302,24 · 2.304,5 M tokens · demandas 103 registradas, 102 concluídas · tickets 104 criados, 102 concluídos · PRs 103 abertos, 102 mergeados Métricas →",
  );
  assert.match(fraseDoMes(m), /<a href="\/metrics">Métricas →<\/a><\/p>$/);
  const grande = mes("2026-10", 1, 0, null, {
    demandas: { registradas: 2_470, concluidas: 1_050 },
    tickets: { criados: 1_428, concluidos: 1_255 },
    prs: { abertos: 1_110, mergeados: 1_070 },
  });
  assert.match(
    texto(fraseDoMes(grande)),
    /demandas 2\.470 registradas, 1\.050 concluídas · tickets 1\.428 criados, 1\.255 concluídos · PRs 1\.110 abertos, 1\.070 mergeados/,
  );
});

test("milhares: as contagens das tabelas e dos cards do Projeto com o separador de milhar", () => {
  const grande = { ...consumo(1, 0, 0, 0, 0, 24_929), falhas: 1_234 };
  const m = mes("2026-10", 1, 24_929, null, {
    niveis: [{ nivel: "execucao", grupos: 12_345, total: grande }],
    etapas: etapas({ implementar: { alteracoes_posteriores: { adicionadas: 289_424, alteradasPorHumanos: 24_929 } } }),
  });
  const dados = {
    ...DADOS,
    meses: [m],
    demandas: [demanda({ demanda: "I-1", ...grande, reprovacoes: 5_678 })],
    totalDasDemandas: { ...grande, conformidade: null, nota: null },
  };
  assert.match(texto(painel(dados, { ...ESTADO, de: "2026-10", aba: "nivel" })), /Execução 12\.345 24\.929 /);
  const html = texto(painel(dados, { ...ESTADO, de: "2026-10", aba: "demanda" }));
  assert.match(html, /I-1 Demanda I-1 .* 24\.929 1\.234 5\.678 .* 1 demanda .* 24\.929 1\.234 5\.678 /);
  assert.match(
    texto(cardsDoMes(m)),
    /Demandas 24\.930 \/ 24\.929 .* Tickets 24\.931 \/ 24\.929 .* PRs 24\.930 \/ 24\.929 .* Alterações posteriores 24\.929 \/ 289\.424 /,
  );
});

const SEM_MUDANCAS = { reprovacao: 0, ajuste_na_conversa: 0, resposta_fora_da_recomendada: 0, nota_abaixo_de_5: 0 };

const secaoDaInteracao = (interacao: DadosDasMetricas["interacao"]) =>
  texto(painel({ ...DADOS, interacao }, { ...ESTADO, aba: "interacao" }));

test("Interação do Auditor: a taxa e a contagem por Etapa e por Gate, só números", () => {
  const secao = secaoDaInteracao({
    etapas: [
      { etapa: "implementar", total: 3, recomendadas: 1, percentual: (100 * 1) / 3 },
      { etapa: "planejar", total: 4, recomendadas: 3, percentual: 75 },
    ],
    artefatos: [],
    telas: [],
    gates: [
      {
        gate: "gate_demanda",
        total: 1,
        aprovadoSemMudanca: 0,
        semMudanca: 0,
        mudancas: { ...SEM_MUDANCAS, reprovacao: 1 },
      },
      {
        gate: "gate_planejamento",
        total: 2,
        aprovadoSemMudanca: 50,
        semMudanca: 1,
        mudancas: { ...SEM_MUDANCAS, ajuste_na_conversa: 1 },
      },
      {
        gate: "gate_pr",
        total: 1,
        aprovadoSemMudanca: 0,
        semMudanca: 0,
        mudancas: { ...SEM_MUDANCAS, nota_abaixo_de_5: 1 },
      },
    ],
  });
  assert.match(secao, /Etapa Recomendada aceita Planejar 75% \(3 de 4\) Implementar 33,3% \(1 de 3\)/);
  assert.match(
    secao,
    /Gate Decisões Aprovado sem mudança Reprovação Ajuste na conversa Resposta fora da recomendada Nota abaixo de 5 gate_demanda 1 0% \(0 de 1\) 1 0 0 0 gate_planejamento 2 50% \(1 de 2\) 0 1 0 0 gate_pr 1 0% \(0 de 1\) 0 0 0 1/,
  );
  assert.doesNotMatch(secao, /sem dados|limiar|sugest/i);
});

test("Interação do Auditor: sem eventos, cada taxa mostra sem dados, e não 0%", () => {
  const secao = secaoDaInteracao({
    etapas: [{ etapa: "planejar", total: 0, recomendadas: 0, percentual: null }],
    gates: [{ gate: "gate_pr", total: 0, aprovadoSemMudanca: null, semMudanca: 0, mudancas: SEM_MUDANCAS }],
    artefatos: [],
    telas: [],
  });
  assert.match(secao, /Planejar sem dados/);
  assert.match(secao, /gate_pr 0 sem dados 0 0 0 0/);
  assert.doesNotMatch(secao, /\d%/);
});

test("Interação do Auditor: a tabela de artefatos mostra abertura e leitura até o fim, sem limiar nem sugestão", () => {
  const secao = secaoDaInteracao({
    etapas: [],
    gates: [],
    artefatos: [
      { tipo: "plano", gerados: 4, abertos: 2, lidosAteOFim: 1, taxaDeAbertura: 50, taxaDeLeituraAteOFim: 50 },
      {
        tipo: "aula_codigo",
        gerados: 3,
        abertos: 0,
        lidosAteOFim: 0,
        taxaDeAbertura: 0,
        taxaDeLeituraAteOFim: null,
      },
      { tipo: "pr", gerados: 2, abertos: 1, lidosAteOFim: null, taxaDeAbertura: 50, taxaDeLeituraAteOFim: null },
    ],
    telas: [],
  });
  assert.match(
    secao,
    /Artefato Abertura Leitura até o fim plano 50% \(2 de 4\) 50% \(1 de 2\) aula_codigo 0% \(0 de 3\) sem dados pr 50% \(1 de 2\) não medido/,
  );
  assert.doesNotMatch(secao, /limiar|sugest/i);
});

test("Interação do Auditor: a tabela de telas mostra visitas, cliques por visita e rolagem até o fim, sem limiar nem sugestão", () => {
  const secao = secaoDaInteracao({
    etapas: [],
    gates: [],
    artefatos: [],
    telas: [
      {
        pagina: "metricas",
        visitas: 4,
        cliques: 10,
        roladas: 1,
        cliquesPorVisita: 2.5,
        taxaDeRolagemAteOFim: 25,
      },
      {
        pagina: "chat",
        visitas: 0,
        cliques: 0,
        roladas: 0,
        cliquesPorVisita: null,
        taxaDeRolagemAteOFim: null,
      },
    ],
  });
  assert.match(
    secao,
    /Tela Visitas Cliques por visita Rolagem até o fim metricas 4 2,5 25% \(1 de 4\) chat 0 sem dados sem dados/,
  );
  assert.doesNotMatch(secao, /limiar|sugest/i);
});

const linhaDaPersona = (p: Partial<MetricasPorPersona[number]>): MetricasPorPersona[number] => ({
  persona_id: 1,
  nome: "Desenvolvimento",
  papel: "Implementa",
  media_das_notas_do_pr: null,
  prs_reprovados: 0,
  reprovacoes_no_planejamento: 0,
  reprovacoes_tecnicas: 0,
  devolucoes_do_auditor: 0,
  uso: consumo(0),
  ...p,
});

const secaoDasPersonas = (personas: MetricasPorPersona) =>
  painel({ ...DADOS, personas }, { ...ESTADO, aba: "persona" });

test("Por persona: a nota média, as reprovações, as devoluções, os tokens e o custo, com link para a persona (CA-9 a CA-11)", () => {
  const html = secaoDasPersonas([
    linhaDaPersona({
      media_das_notas_do_pr: 3,
      reprovacoes_no_planejamento: 1,
      reprovacoes_tecnicas: 2,
      devolucoes_do_auditor: 1,
      uso: consumo(2.5, 1000, 500),
    }),
    linhaDaPersona({ persona_id: 2, nome: "Revisão <b>", papel: "Revisa", media_das_notas_do_pr: 3 }),
  ]);
  const t = texto(html);
  assert.match(
    t,
    /Persona Papel Nota média do PR PRs reprovados Reprovações no planejamento Reprovações técnicas Devoluções do Auditor Tokens Custo/,
  );
  assert.match(t, /Desenvolvimento Implementa 3,0 0 1 2 1 1,5 mil US\$ 2,50/);
  assert.match(t, /Revisão &#60;b&#62; Revisa 3,0 0 0 0 0 0 US\$ 0,00/);
  assert.match(html, /href="\/personas\/1">Desenvolvimento</);
  assert.match(html, /href="\/personas\/2">Revisão &#60;b&#62;</);
});

test("Por persona: sem nota mostra —, e sem persona cadastrada diz que não há", () => {
  assert.match(texto(secaoDasPersonas([linhaDaPersona({})])), /Implementa — 0 0 0 0/);
  assert.match(texto(secaoDasPersonas([])), /Nenhuma persona cadastrada\./);
});

test("detalhes do mês: fechados mostram só o botão; abertos, as abas com a escolhida marcada e o conteúdo dela", () => {
  const fechada = paginaDeMetricas(DADOS, { ...ESTADO, detalhes: false });
  assert.match(
    fechada,
    /<section class="detalhes-do-mes" aria-label="Detalhes do mês"><button type="button" class="btn alternar-detalhes" data-detalhes aria-expanded="false"><svg[^>]*>.*<\/svg>Ver os detalhes do mês<\/button><\/section>/,
  );
  assert.doesNotMatch(fechada, /role="tablist"|etapa-metricas/);
  const aberta = paginaDeMetricas(DADOS, { ...ESTADO, aba: "nivel" });
  assert.match(aberta, /data-detalhes aria-expanded="true">.*Esconder os detalhes<\/button>/);
  assert.deepEqual(
    [
      ...aberta.matchAll(
        /role="tab" id="aba-([a-z]+)" aria-controls="painel-do-recorte" aria-selected="(true|false)" data-aba="\1">([^<]+)</g,
      ),
    ].map((m) => [m[1], m[2], m[3]]),
    [
      ["etapa", "false", "Por etapa"],
      ["persona", "false", "Por persona"],
      ["modelo", "false", "Por modelo"],
      ["demanda", "false", "Por demanda"],
      ["nivel", "true", "Por nível"],
      ["interacao", "false", "Interação do Auditor"],
      ["outros", "false", "Outros indicadores"],
    ],
  );
  assert.match(
    aberta,
    /<div class="painel-do-recorte" role="tabpanel" id="painel-do-recorte" aria-labelledby="aba-nivel">/,
  );
  assert.doesNotMatch(aberta, /etapa-metricas/);
  assert.match(paginaDeMetricas(DADOS, ESTADO), /<div class="dica-do-grafico" data-dica hidden><\/div>$/);
});
