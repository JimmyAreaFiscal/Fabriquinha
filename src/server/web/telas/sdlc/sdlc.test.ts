import assert from "node:assert/strict";
import { test } from "node:test";
import type { Projeto } from "../../../../modulos/demandas/publico.ts";
import { errosDoZod } from "../configuracao/configuracao.ts";
import {
  adicionar,
  corpoDoAjusteDeSkills,
  doProjeto,
  errosDoServidor,
  estadoInicial,
  formulario,
  linhaEmBranco,
  paraProjeto,
  remover,
  skillsPorEtapa,
  vazio,
} from "./sdlc.ts";

const FABRIQUINHA: Projeto = {
  nome: "fabriquinha",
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
  const html = formulario("fabriquinha", doProjeto(FABRIQUINHA, "abc123"), { erros: new Map() });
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
  assert.match(html, /href="\/config\?projeto=fabriquinha">Cadastro do projeto/);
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
  const html = formulario("fabriquinha", doProjeto(FABRIQUINHA), { erros, falha: "raiz_git <ruim>", salvo: true });
  assert.match(html, /id="campo-e2e\[0\]\.codigo_falha-erro">use um valor de 1 a 255</);
  assert.match(html, /<h3>E2E [^]*?<\/h3><span class="msg-erro" id="campo-e2e-erro">E2E exige ao menos um glob/);
  assert.match(html, /id="campo-fitness-erro">nome de fitness function repetido/);
  assert.match(html, /role="alert">raiz_git &#60;ruim&#62;/);
  assert.match(html, /Configuração salva\./);
  assert.match(html, /3 campos com erro/);
  assert.match(
    formulario("f", doProjeto(FABRIQUINHA), { erros: errosDoZod("✖ x\n  → at branch_base") }),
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
  assert.match(formulario("f", estado, { erros: new Map() }), /data-campo="comando" value=""/);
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

test("skillsPorEtapa: a skill do padrão global aparece marcada como herdada e a acrescentada como acrescentada", () => {
  const implementar = blocoDaEtapa(skillsPorEtapa(SKILLS, ETAPAS, SKILLS_DO_PROJETO), "implementar");
  assert.match(implementar, /data-skill="revisao-sql" data-etapa="implementar" data-herdada="true"[^>]* checked/);
  assert.match(implementar, /herdada do padrão global/);
  assert.match(implementar, /data-skill="estilo-da-casa" data-etapa="implementar" data-herdada="false"[^>]* checked/);
  assert.match(implementar, /acrescentada/);
});

test("skillsPorEtapa: a skill retirada aparece desmarcada e rotulada", () => {
  const html = skillsPorEtapa(SKILLS, ETAPAS, {
    implementar: { herdadas: ["revisao-sql"], acrescentar: [], retirar: ["revisao-sql"], efetivas: [] },
  });
  const implementar = blocoDaEtapa(html, "implementar");
  assert.doesNotMatch(implementar, /data-skill="revisao-sql"[^>]* checked/);
  assert.match(implementar, /<span class="ajuda">retirada<\/span>/);
});

test("skillsPorEtapa: a embutida da etapa vem marcada, desabilitada e com a dica, sem controle de retirar", () => {
  const planejar = blocoDaEtapa(skillsPorEtapa(SKILLS, ETAPAS, SKILLS_DO_PROJETO), "planejar");
  assert.match(planejar, /data-skill="artefato-plano"[^>]* checked disabled title="embutida e obrigatória"/);
  assert.doesNotMatch(
    blocoDaEtapa(skillsPorEtapa(SKILLS, ETAPAS, SKILLS_DO_PROJETO), "implementar"),
    /artefato-plano"[^>]* checked/,
  );
});

test("skillsPorEtapa: o nome da skill é escapado e o aviso de salvo aparece só depois do PUT", () => {
  const html = skillsPorEtapa([{ nome: "<x>", embutida: false }], ETAPAS, {}, { salvo: true });
  assert.doesNotMatch(html, /<x>/);
  assert.match(html, /Skills salvas/);
  assert.doesNotMatch(skillsPorEtapa(SKILLS, ETAPAS, {}), /Skills salvas/);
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
