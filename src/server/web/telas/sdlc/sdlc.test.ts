import assert from "node:assert/strict";
import { test } from "node:test";
import type { Projeto } from "../../../../modulos/demandas/publico.ts";
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import { errosDoZod } from "../configuracao/configuracao.ts";
import {
  adicionar,
  agentesDasEtapas,
  corpoDoAjusteDeSkills,
  doProjeto,
  errosDoServidor,
  estadoInicial,
  etapasEAgentes,
  formulario,
  linhaEmBranco,
  paginaDeEtapas,
  paraProjeto,
  remover,
  vazio,
} from "./sdlc.ts";

const FABRIQUINHA: Projeto = {
  nome: "fabriquinha",
  harness: "pi",
  branch_base: "develop",
  chave_sonarqube: "fab",
  persona_auditor_automatico: 1,
  raiz_git: "/code/fab",
  hospedagem: "github",
  etapas: [
    { etapa: "planejar", persona_id: 1, effort: "high" },
    { etapa: "revisar_demanda", persona_id: 2, effort: "low" },
  ],
  verificacoes: {
    preparacao: ["npm ci"],
    instalacao: [],
    fitness: [{ nome: "cobertura", comando: "npm run cobertura", descricao: "Cobertura <mínima>." }],
    linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "npm test" }],
    e2e: [{ caminho_linguagem: ".", comando_build: "npm run build", comando_execucao: "npm run e2e", codigo_falha: 1 }],
    globs: [{ caminho_linguagem: ".", glob: "e2e/**/*.spec.ts" }],
  },
};

test("doProjeto e paraProjeto: a conversão de ida e volta devolve o contrato sem as etapas, a preparação e a instalação, que são do cadastro", () => {
  const estado = doProjeto(FABRIQUINHA, "abc123");
  assert.equal(estado.cursor, "abc123");
  assert.equal("etapas" in estado, false);
  assert.equal("preparacao" in estado, false);
  assert.deepEqual(estado.e2e[0]?.codigo_falha, "1");
  const {
    etapas: _,
    harness: ______,
    persona_auditor_automatico: ____,
    effort_auditor_automatico: _____,
    verificacoes,
    ...doCadastroDaSdlc
  } = FABRIQUINHA;
  const { preparacao: __, instalacao: ___, ...verificacoesDaSdlc } = verificacoes;
  assert.deepEqual(paraProjeto(estado, "fabriquinha"), { ...doCadastroDaSdlc, verificacoes: verificacoesDaSdlc });
});

test("paraProjeto não manda o cursor, que é da varredura, e usa o nome do caminho", () => {
  const estado = doProjeto(FABRIQUINHA, "abc123");
  const corpo = paraProjeto(estado, "outro");
  assert.equal(corpo.nome, "outro");
  assert.equal("cursor_commit_humano" in corpo, false);
});

test("paraProjeto manda os números em branco como 0, para o servidor recusar", () => {
  const estado = doProjeto(FABRIQUINHA);
  estado.e2e[0] = { ...estado.e2e[0], codigo_falha: "" };
  assert.equal(paraProjeto(estado, "fabriquinha").verificacoes.e2e[0]?.codigo_falha, 0);
});

test("adicionar põe uma linha em branco no fim do grupo e remover tira a linha pelo índice", () => {
  const estado = doProjeto({
    ...FABRIQUINHA,
    verificacoes: {
      ...FABRIQUINHA.verificacoes,
      fitness: [...FABRIQUINHA.verificacoes.fitness, { nome: "b", comando: "c", descricao: "d" }],
    },
  });
  const mais = adicionar(estado, "fitness");
  assert.equal(mais.fitness.length, 3);
  assert.deepEqual(mais.fitness[2], { nome: "", comando: "", descricao: "" });
  assert.deepEqual(linhaEmBranco("globs"), { caminho_linguagem: "", glob: "" });
  assert.deepEqual(
    remover(mais, "fitness", 0).fitness.map((f) => f.nome),
    ["b", ""],
  );
  assert.equal(estado.fitness.length, 2);
});

test("vazio diz que não há configuração e o estado inicial abre uma fitness e uma linguagem em branco", () => {
  const html = vazio("lo<ja>");
  assert.match(html, /O projeto lo&#60;ja&#62; ainda não tem configuração SDLC\./);
  assert.match(html, /data-criar>Criar configuração/);
  assert.doesNotMatch(html, /data-grupo/);
  const inicial = estadoInicial(
    doProjeto({
      ...FABRIQUINHA,
      verificacoes: { fitness: [], linguagens: [], e2e: [], globs: [], preparacao: [], instalacao: [] },
    }),
  );
  assert.equal(inicial.fitness.length, 1);
  assert.equal(inicial.linguagens.length, 1);
});

test("formulario mostra os cinco grupos com os valores, Adicionar por grupo e Remover por linha; as etapas e a preparação não", () => {
  const html = formulario(doProjeto(FABRIQUINHA, "abc123"), { erros: new Map() });
  for (const g of ["Projeto", "Fitness", "Linguagens", "E2E", "Globs"])
    assert.match(html, new RegExp(`data-grupo="[a-z0-9]+" aria-label="${g}"`));
  assert.equal(html.match(/data-grupo=/g)?.length, 5);
  assert.doesNotMatch(html, /Etapas|Preparação|npm ci|<select|tela legada/);
  assert.match(html, /a preparação da worktree e o modelo e o effort de cada etapa só se editam no cadastro\./);
  assert.match(html, /A branch base é a do cadastro do projeto, na Configuração: mudar aqui muda lá\./);
  assert.match(html, /data-campo="branch_base" value="develop"/);
  assert.match(html, /data-campo="raiz_git" value="\/code\/fab" readonly/);
  assert.match(html, /<input type="hidden" data-campo="cursor" value="abc123">/);
  assert.match(html, /value="Cobertura &#60;mínima&#62;\."/);
  assert.equal(html.match(/data-adicionar=/g)?.length, 4);
  assert.equal(html.match(/data-remover>Remover/g)?.length, 4);
  assert.doesNotMatch(html, /msg-erro|Configuração salva/);
});

test("formulario põe cada erro no campo certo, no grupo e no rodapé", () => {
  const erros = errosDoZod(
    [
      "✖ use um valor de 1 a 255\n  → at e2e[0].codigo_falha",
      "✖ E2E exige ao menos um glob\n  → at e2e",
      "✖ nome de fitness function repetido\n  → at fitness",
    ].join("\n"),
  );
  const html = formulario(doProjeto(FABRIQUINHA), { erros, falha: "raiz_git <ruim>", salvo: true });
  assert.match(html, /id="campo-e2e\[0\]\.codigo_falha-erro">use um valor de 1 a 255</);
  assert.match(html, /<h3>E2E [^]*?<\/h3><span class="msg-erro" id="campo-e2e-erro">E2E exige ao menos um glob/);
  assert.match(html, /id="campo-fitness-erro">nome de fitness function repetido/);
  assert.match(html, /role="alert">raiz_git &#60;ruim&#62;/);
  assert.match(html, /Configuração salva\./);
  assert.match(html, /3 campos com erro/);
  assert.match(
    formulario(doProjeto(FABRIQUINHA), { erros: errosDoZod("✖ x\n  → at branch_base") }),
    /1 campo com erro/,
  );
});

test("errosDoServidor remove só o prefixo verificacoes e mantém caminhos sem prefixo e erros da raiz", () => {
  assert.deepEqual(
    [
      ...errosDoServidor(
        "✖ obrigatório\n  → at verificacoes.fitness[0].nome\n✖ inválida\n  → at branch_base\n✖ vazio\n  → at fitness\n✖ corpo inválido",
      ),
    ],
    [
      ["fitness[0].nome", ["obrigatório"]],
      ["branch_base", ["inválida"]],
      ["fitness", ["vazio"]],
      ["", ["corpo inválido"]],
    ],
  );
  assert.equal(errosDoServidor("não é JSON").size, 0);
});

test("formulario trata a linha com campo ausente como vazio", () => {
  const estado = { ...doProjeto(FABRIQUINHA), fitness: [{ nome: "x" }] };
  assert.match(formulario(estado, { erros: new Map() }), /data-campo="comando" value=""/);
});

const ETAPAS = [
  { nome: "planejar", rotulo: "Planejar" },
  { nome: "implementar", rotulo: "Implementar" },
];
const SKILLS = [
  { nome: "artefato-plano", embutida: true },
  { nome: "revisao-sql", embutida: false },
  { nome: "estilo-da-casa", embutida: false },
];
const SKILLS_DO_PROJETO = {
  planejar: {
    herdadas: ["artefato-plano"],
    acrescentar: [],
    retirar: [],
    efetivas: ["artefato-plano"],
  },
  implementar: {
    herdadas: ["revisao-sql"],
    acrescentar: ["estilo-da-casa"],
    retirar: [],
    efetivas: ["revisao-sql", "estilo-da-casa"],
  },
};

const blocoDaEtapa = (html: string, etapa: string): string =>
  html.split(`data-etapa-skills="${etapa}"`)[1]?.split("data-etapa-skills")[0] ?? "";

const persona = (id: number, nome: string, effort: Persona["effort"]): Persona => ({
  id,
  nome,
  papel: "p",
  autor_git: { nome: "a", email: "a@e.com" },
  prompt_base: "b",
  modelo: { provedor: "anthropic", nome: `modelo-${String(id)}` },
  effort,
});
const PERSONAS = [
  persona(1, "Desenvolvimento", "medium"),
  persona(2, "Revisão", "medium"),
  persona(7, "Arquiteta <x>", "low"),
];
const AGENTES = agentesDasEtapas(ETAPAS, FABRIQUINHA.etapas, PERSONAS);
const pagina = (opcoes: Parameters<typeof etapasEAgentes>[3] = {}) =>
  etapasEAgentes(AGENTES, SKILLS, SKILLS_DO_PROJETO, opcoes);

test("agentesDasEtapas: a persona alocada com o effort da etapa ou, sem ele, o da persona; sem alocação ou persona, sem agente", () => {
  const agentes = agentesDasEtapas(
    [...ETAPAS, { nome: "revisar_demanda", rotulo: "Revisar demanda" }, { nome: "resolver_conflito", rotulo: "R" }],
    [
      { etapa: "planejar", persona_id: 1, effort: "high" },
      { etapa: "implementar", persona_id: 7 },
      { etapa: "revisar_demanda", persona_id: 99 },
    ],
    PERSONAS,
  );
  assert.deepEqual(
    agentes.map((agente) => [agente.nome, agente.alocada?.persona.id, agente.alocada?.effort]),
    [
      ["planejar", 1, "high"],
      ["implementar", 7, "low"],
      ["revisar_demanda", undefined, undefined],
      ["resolver_conflito", undefined, undefined],
    ],
  );
});

test("etapasEAgentes: por etapa, o nome, a persona com o rosto e o link, o modelo com o effort e o Ajustar", () => {
  const agentes = agentesDasEtapas(ETAPAS, [{ etapa: "implementar", persona_id: 7, effort: "high" }], PERSONAS);
  const html = etapasEAgentes([...AGENTES.slice(0, 1), ...agentes.slice(1)], SKILLS, SKILLS_DO_PROJETO);
  const planejar = blocoDaEtapa(html, "planejar");
  assert.match(planejar, /<span class="nome-da-etapa">Planejar<\/span>/);
  assert.match(
    planejar,
    /<a class="persona-da-etapa" href="\/personas\/1"><img class="avatar-persona avatar-na-etapa" src="\/api\/personas\/1\/rosto.svg" alt="Rosto de Desenvolvimento">Desenvolvimento<\/a>/,
  );
  assert.match(
    planejar,
    /<span class="modelo-da-etapa" title="anthropic \/ modelo-1">modelo-1 <span class="muted">· high<\/span><\/span>/,
  );
  assert.match(
    planejar,
    /<button type="button" class="btn botao-ajustar" data-ajustar="planejar" aria-expanded="false" aria-controls="ajuste-planejar" aria-label="Ajustar as skills de Planejar">Ajustar<\/button>/,
  );
  const implementar = blocoDaEtapa(html, "implementar");
  assert.match(
    implementar,
    /<img class="avatar-persona avatar-na-etapa" src="\/api\/personas\/7\/rosto.svg" alt="Rosto de Arquiteta &#60;x&#62;">Arquiteta &#60;x&#62;<\/a>/,
  );
  assert.match(implementar, /modelo-7 <span class="muted">· high/);
  assert.match(
    html,
    /<form class="lista-de-linhas etapas-do-projeto" data-skills-projeto aria-label="Etapas e agentes" novalidate>/,
  );
  assert.match(html, /<span>Etapa<\/span><span>Persona<\/span><span>Modelo · esforço<\/span><span>Skills<\/span>/);
  assert.match(html, /Quem faz cada etapa neste projeto e com quais skills\./);
  assert.match(html, /do padrão global<\/span><span><i class="amostra-do-projeto"><\/i>só deste projeto/);
  const semPersona = etapasEAgentes([{ nome: "planejar", rotulo: "Planejar" }], SKILLS, {});
  assert.match(
    semPersona,
    /<span class="persona-da-etapa muted">sem persona<\/span><span class="modelo-da-etapa"><\/span>/,
  );
  assert.match(semPersona, /<span class="skills-da-etapa"><span class="muted">nenhuma<\/span><\/span>/);
});

test("etapasEAgentes: as skills que valem, as do padrão global com borda e as só do projeto em destaque", () => {
  assert.match(
    blocoDaEtapa(pagina(), "implementar"),
    /<span class="skills-da-etapa"><span class="chip-da-skill skill-do-padrao">revisao-sql<\/span><span class="chip-da-skill skill-do-projeto">estilo-da-casa<\/span><\/span>/,
  );
  assert.match(blocoDaEtapa(pagina(), "planejar"), /chip-da-skill skill-do-padrao">artefato-plano</);
});

test("etapasEAgentes: o ajuste fica fechado até o Ajustar abrir a etapa, uma por vez, com o Salvar", () => {
  assert.equal(pagina().match(/class="ajuste-da-etapa" id="ajuste-\w+" hidden>/g)?.length, 2);
  const aberta = pagina({ aberta: "implementar" });
  assert.match(
    blocoDaEtapa(aberta, "implementar"),
    /aria-expanded="true"[^>]*>Ajustar<\/button><\/div><div class="ajuste-da-etapa" id="ajuste-implementar">/,
  );
  assert.match(
    blocoDaEtapa(aberta, "implementar"),
    /<button type="submit" class="btn btn-primario btn-pequeno">Salvar<\/button>/,
  );
  assert.match(blocoDaEtapa(aberta, "planejar"), /id="ajuste-planejar" hidden>/);
});

test("etapasEAgentes: a skill do padrão global aparece marcada como herdada e a acrescentada como acrescentada", () => {
  const implementar = blocoDaEtapa(pagina(), "implementar");
  assert.match(implementar, /data-skill="revisao-sql" data-etapa="implementar" data-herdada="true"[^>]* checked/);
  assert.match(implementar, /herdada do padrão global/);
  assert.match(implementar, /data-skill="estilo-da-casa" data-etapa="implementar" data-herdada="false"[^>]* checked/);
  assert.match(implementar, /acrescentada/);
});

test("etapasEAgentes: a skill retirada aparece desmarcada e rotulada", () => {
  const html = etapasEAgentes(AGENTES, SKILLS, {
    implementar: { herdadas: ["revisao-sql"], acrescentar: [], retirar: ["revisao-sql"], efetivas: [] },
  });
  const implementar = blocoDaEtapa(html, "implementar");
  assert.doesNotMatch(implementar, /data-skill="revisao-sql"[^>]* checked/);
  assert.match(implementar, /<span class="ajuda">retirada<\/span>/);
});

test("etapasEAgentes: a embutida da etapa vem marcada, desabilitada e com a dica, sem controle de retirar", () => {
  assert.match(
    blocoDaEtapa(pagina(), "planejar"),
    /data-skill="artefato-plano"[^>]* checked disabled title="embutida e obrigatória"/,
  );
  assert.doesNotMatch(blocoDaEtapa(pagina(), "implementar"), /artefato-plano"[^>]* checked/);
});

test("etapasEAgentes: o nome da skill é escapado e o aviso de salvo aparece só depois do PUT", () => {
  const html = etapasEAgentes(AGENTES, [{ nome: "<x>", embutida: false }], {}, { salvo: true });
  assert.doesNotMatch(html, /<x>/);
  assert.match(html, /<span class="ajuda" role="status">Skills salvas\.<\/span>/);
  assert.doesNotMatch(pagina(), /Skills salvas/);
});

test("paginaDeEtapas: o topo com a aba Etapas e agentes ativa, o lugar das etapas e o da configuração SDLC", () => {
  const mes: MetricasDoMes = {
    mes: "2026-12",
    projeto: "fabriquinha",
    etapas: [],
    total: {
      execucoes: 0,
      falhas: 0,
      duracaoMs: 0,
      tokens: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, total: 0 },
      custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
      textoDoCusto: "US$ 0,00",
      modelos: [],
    },
    niveis: [],
    demandas: { registradas: 0, concluidas: 0 },
    tickets: { criados: 0, concluidos: 0 },
    prs: { abertos: 0, mergeados: 0 },
    problemas_pos_encerramento: {
      problemas: 0,
      demandas: 0,
      demandasEncerradas: 0,
      taxa: null,
      causas: { check_final: 0, integracao: 0, limpeza: 0, manual: 0 },
    },
  };
  const html = paginaDeEtapas("fabriquinha", mes);
  assert.match(html, /<h1>fabriquinha<\/h1>/);
  assert.match(html, /aria-current="page">Etapas e agentes<\/a>/);
  assert.match(
    html,
    /<div data-etapas-e-agentes><\/div><section class="configuracao-sdlc" aria-labelledby="titulo-configuracao-sdlc"><h2 id="titulo-configuracao-sdlc">Configuração SDLC<\/h2><div data-configuracao-sdlc><\/div><\/section>$/,
  );
});

test("corpoDoAjusteDeSkills: acrescenta o que foi marcado fora do padrão, retira o desmarcado do padrão e leva toda etapa", () => {
  const corpo = corpoDoAjusteDeSkills(ETAPAS, [
    { skill: "revisao-sql", etapa: "implementar", marcada: false, herdada: true },
    { skill: "estilo-da-casa", etapa: "implementar", marcada: true, herdada: false },
    { skill: "estilo-da-casa", etapa: "planejar", marcada: false, herdada: false },
  ]);
  assert.deepEqual(corpo, {
    etapas: {
      planejar: { acrescentar: [], retirar: [] },
      implementar: { acrescentar: ["estilo-da-casa"], retirar: ["revisao-sql"] },
    },
  });
});
