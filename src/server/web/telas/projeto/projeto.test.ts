import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { DemandaDoProjeto, ListaDoProjeto } from "../../../system/api/contrato/projeto.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import {
  caminhoDoProjeto,
  confirmacaoDeArquivar,
  consultaDoFiltro,
  escolherProjeto,
  type FiltroDasDemandas,
  paginaDoProjeto,
  projetoNaoEncontrado,
  SEM_PROJETOS,
  topoDoProjeto,
} from "./projeto.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

const projeto = (nome: string): ProjetoListado => ({
  nome,
  harness: "pi",
  raiz_git: `/repos/${nome}`,
  branch_base: "main",
  hospedagem: "github",
  etapas: [],
  persona_auditor_automatico: 1,
  verificacoes: { preparacao: [], instalacao: [], fitness: [], linguagens: [], e2e: [], globs: [] },
  chave_sonarqube: nome,
});
const PROJETOS = [projeto("fabriquinha"), projeto("loja <api>")];
const DEMANDA_TERMINAL: readonly string[] = ["concluida", "arquivada", "cancelada"];
const DEMANDA_SATISFAZ_DEPENDENCIA: readonly string[] = ["concluida", "arquivada"];

const MES: MetricasDoMes = {
  mes: "2026-12",
  projeto: "loja <api>",
  total: {
    execucoes: 3,
    falhas: 0,
    duracaoMs: 0,
    tokens: { entrada: 1200, saida: 300, cacheLeitura: 0, cacheEscrita: 0, total: 1500 },
    custo: { conhecido: 44.45, trabalhosSemCusto: 1, trabalhosComCustoEstimado: 0 },
    textoDoCusto: "≥ US$ 44,45",
    modelos: [],
  },
  niveis: [],
  demandas: { registradas: 2, concluidas: 1 },
  tickets: { criados: 4, concluidos: 3 },
  prs: { abertos: 14, mergeados: 13 },
  problemas_pos_encerramento: {
    problemas: 0,
    demandas: 0,
    demandasEncerradas: 0,
    taxa: null,
    causas: { check_final: 0, integracao: 0, limpeza: 0, manual: 0 },
  },
  etapas: [],
};

const AGORA = Date.parse("2026-12-13T12:00:00.000Z");
const CONTAGEM_VAZIA: ListaDoProjeto["contagem"] = { andamento: 0, concluidas: 0, arquivadas: 0, canceladas: 0 };

type Ticket = DemandaDoProjeto["tickets"][number];
const ticket = (ref: string, etapa: Ticket["etapa"], estado: Ticket["estado"]): Ticket => ({
  ref,
  etapa,
  estado,
  terminal: ["concluido", "cancelado"].includes(estado),
  satisfazDependencia: estado === "concluido",
  estadoAlteradoEm: "2026-12-13T11:55:00.000Z",
});
type Pendencia = DemandaDoProjeto["pendencias"][number];
const pendencia = (tipo: Pendencia["tipo"], item: string, resto: Partial<Pendencia> = {}): Pendencia => ({
  tipo,
  item,
  motivo: `Motivo de ${item}`,
  acao_esperada: "decidir_gate",
  fase: "desenvolvimento",
  desde: "2026-12-13T11:45:00.000Z",
  destrava: 0,
  demanda: item.split(".")[0] ?? item,
  projeto: "loja <api>",
  titulo: "t",
  ...resto,
});
const demanda = (id: string, estado: DemandaDoProjeto["estado"], resto: Partial<DemandaDoProjeto> = {}) =>
  ({
    id,
    titulo: `Demanda ${id}`,
    tipo: "funcionalidade",
    estado,
    terminal: DEMANDA_TERMINAL.includes(estado),
    satisfazDependencia: DEMANDA_SATISFAZ_DEPENDENCIA.includes(estado),
    estadoNaLinhaDoTempo: estado,
    estadoAlteradoEm: "2026-12-09T12:00:00.000Z",
    bloqueadaPor: [],
    pendencias: [],
    rodadas: [],
    tickets: [],
    ...resto,
  }) satisfies DemandaDoProjeto;

/** A página da `loja <api>` com as demandas e a contagem dadas, no filtro pedido. */
const pagina = (
  demandas: DemandaDoProjeto[],
  filtro: FiltroDasDemandas = "andamento",
  contagem: Partial<ListaDoProjeto["contagem"]> = {},
): string =>
  paginaDoProjeto("loja <api>", { demandas, contagem: { ...CONTAGEM_VAZIA, ...contagem } }, MES, filtro, AGORA);

/** O HTML da linha da demanda `id`, até o fim do link. */
function linhaDe(html: string, id: string): string {
  const inicio = html.indexOf(`data-demanda="${id}"`);
  assert.ok(inicio >= 0, `sem a linha da ${id}`);
  return html.slice(inicio, html.indexOf("</a>", inicio));
}

test("/projects escolhe o último projeto visto, se ainda existe, ou o primeiro em ordem alfabética", () => {
  assert.equal(escolherProjeto(PROJETOS, "loja <api>"), "loja <api>");
  assert.equal(escolherProjeto(PROJETOS, "apagado"), "fabriquinha");
  assert.equal(escolherProjeto(PROJETOS), "fabriquinha");
  assert.equal(escolherProjeto([], "loja"), undefined);
  assert.equal(caminhoDoProjeto("loja <api>"), "/projects/loja%20%3Capi%3E");
});

test("sem projeto cadastrado, o convite à Configuração; o projeto que não existe, o link para os projetos", () => {
  assert.match(SEM_PROJETOS, /<a class="link" href="\/config\?novo">Cadastrar um projeto na Configuração<\/a>/);
  assert.match(projetoNaoEncontrado("x<y>"), /<h1>Projeto não encontrado<\/h1>.*O projeto x&#60;y&#62; não está/);
});

test("o topo: o nome, o mês numa linha só, o Configurar e as abas, com a ativa marcada", () => {
  const html = topoDoProjeto("loja <api>", MES, "etapas");
  assert.match(
    html,
    /<h1>loja &#60;api&#62;<\/h1><p class="muted">Dezembro · ≥ US\$ 44,45 · 13 PRs mergeados<\/p><\/div><a class="btn" href="\/config\?projeto=loja%20%3Capi%3E">Configurar<\/a>/,
  );
  const abas = [...html.matchAll(/<a href="([^"]+)"( aria-current="page")?>([^<]+)<\/a>/g)].map((capturasDaAba) => [
    capturasDaAba[1],
    Boolean(capturasDaAba[2]),
    capturasDaAba[3],
  ]);
  assert.deepEqual(abas, [
    ["/projects/loja%20%3Capi%3E", false, "Demandas"],
    ["/projects/loja%20%3Capi%3E/sdlc", true, "Etapas e agentes"],
    ["/projects/loja%20%3Capi%3E/heatmap", false, "Heatmap"],
  ]);
  assert.match(html, /<nav class="abas abas-do-projeto" aria-label="Abas do projeto">/);
  assert.match(
    topoDoProjeto("loja", { ...MES, mes: "2026-01", prs: { abertos: 1, mergeados: 1 } }, "demandas"),
    /<p class="muted">Janeiro · ≥ US\$ 44,45 · 1 PR mergeado<\/p>/,
  );
});

test("o filtro segmentado: os três com a contagem e o escolhido marcado; Arquivadas só com alguma ou escolhida", () => {
  const botoes = (html: string) =>
    [...html.matchAll(/data-filtro="(\w+)" aria-pressed="(true|false)">([^<]+)</g)].map((capturasDoBotao) => [
      capturasDoBotao[1],
      capturasDoBotao[2],
      capturasDoBotao[3],
    ]);
  assert.deepEqual(botoes(pagina([], "andamento", { andamento: 2, concluidas: 18, canceladas: 7 })), [
    ["andamento", "true", "Em andamento · 2"],
    ["concluidas", "false", "Concluídas · 18"],
    ["canceladas", "false", "Canceladas · 7"],
  ]);
  assert.deepEqual(botoes(pagina([], "canceladas", { arquivadas: 1 })).at(-1), [
    "arquivadas",
    "false",
    "Arquivadas · 1",
  ]);
  assert.deepEqual(botoes(pagina([], "arquivadas")).at(-1), ["arquivadas", "true", "Arquivadas · 0"]);
  assert.match(pagina([]), /<div class="segmentado" role="group" aria-label="Filtrar demandas">/);
});

test("a consulta de cada filtro: as em andamento pedem as concluídas junto; os demais, só o estado deles", () => {
  assert.equal(consultaDoFiltro("andamento"), "concluidas=true");
  assert.equal(consultaDoFiltro("concluidas"), "concluidas=true");
  assert.equal(consultaDoFiltro("canceladas"), "canceladas=true");
  assert.equal(consultaDoFiltro("arquivadas"), "arquivadas=true");
});

test("a linha em andamento leva à demanda: o endereço, o título, a situação, os tickets e há quanto tempo", () => {
  const html = pagina([
    demanda("I-340", "em_execucao", {
      titulo: "Dev <sobe>",
      rodadas: [{ ref: "I-340.R4", titulo: "r", estado: "revisar_rodada" }],
      pendencias: [pendencia("gate_humano", "I-340.R4", { fase: "desenvolvimento" })],
      tickets: [ticket("I-340.T1", "implementar", "concluido"), ticket("I-340.T2", "implementar", "aberto")],
    }),
  ]);
  const linha = linhaDe(html, "I-340");
  assert.match(
    html,
    /<section class="lista-de-linhas" aria-label="Em andamento"><a class="linha-da-lista demanda-em-andamento" href="\/demandas\/I-340"/,
  );
  assert.match(linha, /<span class="id">I-340<\/span><span class="titulo-da-demanda">Dev &#60;sobe&#62;<\/span>/);
  assert.match(
    linha,
    /<span class="pill situacao-da-demanda pill-amarela" data-pendencia="gate_humano" data-item="I-340\.R4">Decidir rodada R4<\/span>/,
  );
  assert.match(linha, /<span style="width:50%"><\/span><\/span>1\/2<\/span>/);
  assert.match(linha, /<span class="quando-da-demanda">há 4\u00a0dias<\/span>/);
});

test("a situação: a primeira Pendência com quantas mais, a predecessora, o agente que trabalha ou o estado", () => {
  const html = pagina([
    demanda("I-1", "em_execucao", {
      pendencias: [pendencia("item_bloqueado", "I-1.T3"), pendencia("acao_externa", "I-1")],
      estadoAlteradoEm: "2026-12-13T11:30:00.000Z",
    }),
    demanda("I-2", "em_execucao", { pendencias: [pendencia("acao_externa", "I-2", { fase: "encerramento" })] }),
    demanda("I-3", "em_execucao", { bloqueadaPor: ["I-1", "I-<2>"] }),
    demanda("I-4", "em_execucao", { tickets: [ticket("I-4.T1", "implementar", "em_execucao")] }),
    demanda("I-5", "entender_e_desenhar"),
  ]);
  assert.match(
    linhaDe(html, "I-1"),
    /pill-vermelha" data-pendencia="item_bloqueado" data-item="I-1\.T3">Reabrir o ticket T3 \+1</,
  );
  assert.match(linhaDe(html, "I-1"), /<span class="quando-da-demanda">há 30\u00a0min<\/span>/);
  assert.match(linhaDe(html, "I-2"), /pill-vermelha" data-pendencia="acao_externa" data-item="I-2">Integrar o PR</);
  assert.match(
    linhaDe(html, "I-3"),
    /<span class="pill situacao-da-demanda pill-neutro">Aguarda I-1, I-&#60;2&#62;<\/span>/,
  );
  assert.match(linhaDe(html, "I-4"), /<span class="pill situacao-da-demanda pill-rodando">Implementação<\/span>/);
  assert.match(linhaDe(html, "I-5"), /<span class="pill situacao-da-demanda pill-[a-z]+">[^<]+<\/span>/);
  assert.match(linhaDe(html, "I-5"), /<span style="width:0%"><\/span><\/span>0\/0<\/span>/);
});

test("sob as em andamento, as concluídas mais recentes primeiro, até sete, e o atalho para o filtro Concluídas", () => {
  const concluidas = Array.from({ length: 9 }, (_, posicao) =>
    demanda(`I-${String(10 + posicao)}`, "concluida", {
      estadoAlteradoEm: `2026-12-0${String(posicao + 1)}T12:00:00.000Z`,
      rodadas: posicao === 0 ? [{ ref: "I-10.R1", titulo: "r", estado: "concluida" }] : [],
    }),
  );
  const html = pagina([demanda("I-1", "em_execucao"), ...concluidas], "andamento", { concluidas: 18 });
  const recentes = html.slice(html.indexOf('<section class="concluidas-recentes"'));
  assert.match(recentes, /<h2 id="titulo-concluidas-recentes">Concluídas recentemente<\/h2>/);
  assert.deepEqual(
    [...recentes.matchAll(/data-demanda="([^"]+)"/g)].map((capturasDaDemanda) => capturasDaDemanda[1]),
    ["I-18", "I-17", "I-16", "I-15", "I-14", "I-13", "I-12"],
  );
  assert.match(
    linhaDe(recentes, "I-18"),
    /<span class="rodadas-da-demanda">0 rodadas<\/span><span class="quando-da-demanda">09\/12<\/span>/,
  );
  assert.match(
    recentes,
    /<button type="button" class="ver-todas-as-concluidas" data-filtro="concluidas">Ver as 18 →<\/button>/,
  );
  assert.match(
    pagina(concluidas, "andamento", { concluidas: 9 }),
    /<p class="lista-vazia-do-projeto">Nenhuma demanda em andamento\.<\/p><section class="concluidas-recentes"/,
  );
  assert.doesNotMatch(pagina([demanda("I-1", "em_execucao")]), /concluidas-recentes|lista-vazia/);
});

test("os filtros das que saíram do andamento listam só as do estado, com as rodadas e o dia em que saíram", () => {
  const todas = [
    demanda("I-1", "em_execucao"),
    demanda("I-2", "concluida", { rodadas: [{ ref: "I-2.R1", titulo: "r", estado: "concluida" }] }),
    demanda("I-3", "cancelada"),
    demanda("I-4", "arquivada"),
  ];
  const ids = (html: string) =>
    [...html.matchAll(/data-demanda="([^"]+)"/g)].map((capturasDaDemanda) => capturasDaDemanda[1]);
  const concluidas = pagina(todas, "concluidas", { concluidas: 1 });
  assert.deepEqual(ids(concluidas), ["I-2"]);
  assert.match(
    concluidas,
    /<section class="lista-de-linhas" aria-label="Concluídas"><a class="linha-da-lista demanda-encerrada"/,
  );
  assert.match(linhaDe(concluidas, "I-2"), /1 rodada<\/span><span class="quando-da-demanda">09\/12</);
  assert.deepEqual(ids(pagina(todas, "canceladas")), ["I-3"]);
  assert.deepEqual(ids(pagina(todas, "arquivadas")), ["I-4"]);
  assert.match(pagina([], "canceladas"), /<p class="lista-vazia-do-projeto">Nenhuma demanda cancelada\.<\/p>$/);
  assert.match(pagina([], "arquivadas"), /Nenhuma demanda arquivada\./);
  assert.match(pagina([], "concluidas"), /Nenhuma demanda concluída\./);
});

test("o Arquivar concluídas só no filtro Concluídas, desabilitado sem concluídas, com a confirmação", () => {
  assert.doesNotMatch(pagina([]), /data-arquivar|data-dialogo/);
  assert.match(
    pagina([], "concluidas"),
    /<button type="button" class="btn btn-fantasma" data-arquivar disabled>Arquivar concluídas<\/button>/,
  );
  const com = pagina([demanda("I-2", "concluida")], "concluidas", { concluidas: 2 });
  assert.match(com, /data-arquivar>Arquivar concluídas<\/button><dialog class="dialogo" data-dialogo/);
  assert.match(com, /2 demandas concluídas de loja &#60;api&#62; serão arquivadas/);
});

test("a confirmação do Arquivar concluídas diz quantas, onde continuam e que nada é apagado", () => {
  assert.match(
    confirmacaoDeArquivar(1, "loja"),
    /1 demanda concluída de loja será arquivada\. Ela sai desta lista e continua acessível em "Arquivadas"\. Nada é apagado\./,
  );
  assert.match(
    confirmacaoDeArquivar(3, "loja"),
    /3 demandas concluídas de loja serão arquivadas\. Elas saem desta lista e continuam acessíveis em "Arquivadas"/,
  );
});
