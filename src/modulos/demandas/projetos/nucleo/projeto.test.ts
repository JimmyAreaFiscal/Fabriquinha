import assert from "node:assert/strict";
import { test } from "node:test";
import { ComandosDePreparacao, Projeto, ProjetoConfigurado } from "./projeto.ts";

const cadastro = {
  nome: "fabriquinha",
  raiz_git: "/home/auditor/fabriquinha",
  branch_base: "main",
  hospedagem: "github",
  chave_sonarqube: "Fabriquinha",
};
const verificacoes = {
  fitness: [{ nome: "dominio-sem-io", comando: "npm run fitness", descricao: "o domínio não faz I/O" }],
  linguagens: [{ caminho: ".", linguagem: "typescript", comando_teste: "npm test" }],
};
const configurado = { ...cadastro, verificacoes };
const configuracaoE2e = {
  caminho_linguagem: ".",
  comando_build: "npm run build",
  comando_execucao: "npm run e2e",
  codigo_falha: 1,
};
const globE2e = { caminho_linguagem: ".", glob: "e2e/**/*.ts" };
const aceitaVerificacoes = (alteracoes: object) =>
  ProjetoConfigurado.safeParse({ ...configurado, verificacoes: { ...verificacoes, ...alteracoes } }).success;
const erros = (entrada: unknown) =>
  Projeto.safeParse(entrada).error?.issues.map((ocorrencia) => `${ocorrencia.path.join(".")}: ${ocorrencia.message}`) ??
  [];

test("harness vale pi por padrão, aceita claude-code e recusa outro valor", () => {
  assert.equal(Projeto.parse(cadastro).harness, "pi");
  assert.equal(Projeto.parse({ ...cadastro, harness: "claude-code" }).harness, "claude-code");
  assert.equal(Projeto.safeParse({ ...cadastro, harness: "codex" }).error?.issues[0]?.path.join("."), "harness");
});

test("Projeto mínimo válido ganha personas padrão e verificações vazias", () => {
  assert.deepEqual(Projeto.parse(cadastro), {
    ...cadastro,
    harness: "pi",
    etapas: [
      { etapa: "ajustar_resultado", persona_id: 4 },
      { etapa: "encerrar_rodada", persona_id: 8 },
      { etapa: "implementar", persona_id: 4 },
      { etapa: "planejar", persona_id: 5 },
      { etapa: "resolver_conflito", persona_id: 4 },
      { etapa: "revisar_demanda", persona_id: 7 },
      { etapa: "revisar_rodada", persona_id: 6 },
    ],
    persona_auditor_automatico: 1,
    verificacoes: { preparacao: [], instalacao: [], fitness: [], linguagens: [], e2e: [], globs: [] },
  });
  assert.deepEqual(Projeto.parse({ ...cadastro, verificacoes: {} }).verificacoes, {
    preparacao: [],
    instalacao: [],
    fitness: [],
    linguagens: [],
    e2e: [],
    globs: [],
  });
});

test("Projeto aceita a instalação das dependências, separada da preparação, e recusa comando em branco", () => {
  const completo = Projeto.parse({
    ...cadastro,
    verificacoes: { instalacao: ["npm ci"], preparacao: ["npm run build"] },
  });
  assert.deepEqual(completo.verificacoes.instalacao, ["npm ci"]);
  assert.deepEqual(completo.verificacoes.preparacao, ["npm run build"]);
  assert.equal(Projeto.safeParse({ ...cadastro, verificacoes: { instalacao: ["  "] } }).success, false);
});

test("Projeto aceita preparação; os campos do fluxo legado são rejeitados", () => {
  const completo = Projeto.parse({ ...cadastro, hospedagem: "azure-devops", verificacoes: { preparacao: ["npm ci"] } });
  assert.deepEqual(completo.verificacoes.preparacao, ["npm ci"]);
  assert.equal(completo.hospedagem, "azure-devops");
  for (const campoLegado of ["testes", "fitness", "modelos", "efforts"])
    assert.equal(Projeto.safeParse({ ...cadastro, [campoLegado]: [] }).success, false, campoLegado);
  assert.equal(Projeto.safeParse({ ...cadastro, link_produto: "https://produto.exemplo.com" }).success, false);
});

test("Projeto recusa cada campo fora da regra, com o caminho do campo", () => {
  const casos: [Record<string, unknown>, string][] = [
    [{ nome: "Com Espaco" }, "nome"],
    [{ raiz_git: "relativo/repo" }, "raiz_git: caminho absoluto"],
    [{ branch_base: "" }, "branch_base"],
    [{ hospedagem: "gitlab" }, "hospedagem"],
    [{ verificacoes: { preparacao: ["  "] } }, "verificacoes.preparacao.0"],
    [{ chave_sonarqube: "" }, "chave_sonarqube"],
    [{ chave_sonarqube: undefined }, "chave_sonarqube"],
  ];
  for (const [alteracao, esperado] of casos) {
    const mensagens = erros({ ...cadastro, ...alteracao });
    assert.ok(
      mensagens.some((mensagem) => mensagem.startsWith(esperado)),
      JSON.stringify(mensagens),
    );
  }
});

test("CA-1: projeto configurado válido; mesma linguagem em caminhos diferentes; campos estranhos rejeitados", () => {
  assert.ok(aceitaVerificacoes({}));
  assert.equal(ProjetoConfigurado.safeParse({ ...configurado, cursor_commit_humano: "abc" }).success, false);
  assert.ok(
    aceitaVerificacoes({ linguagens: [...verificacoes.linguagens, { ...verificacoes.linguagens[0], caminho: "web" }] }),
  );
  assert.equal(ProjetoConfigurado.safeParse(cadastro).success, false);
});

test("CA-2: recusa sem linguagens, caminho absoluto ou com ..", () => {
  assert.ok(!aceitaVerificacoes({ linguagens: [] }));
  for (const caminho of ["/abs", "\\abs", "C:\\abs", "c:/abs", "a/../b", "..\\b"])
    assert.ok(!aceitaVerificacoes({ linguagens: [{ ...verificacoes.linguagens[0], caminho }] }), caminho);
  assert.ok(aceitaVerificacoes({ linguagens: [{ ...verificacoes.linguagens[0], caminho: "a..b/c" }] }));
});

test("CA-3 e CA-4: preparação preserva a ordem informada; etapas e chaves repetidas são rejeitadas", () => {
  assert.deepEqual(ComandosDePreparacao.parse([" b ", "a", "b"]), ["b", "a", "b"]);
  assert.deepEqual(ComandosDePreparacao.parse(undefined), []);
  assert.ok(!aceitaVerificacoes({ preparacao: [" "] }));
  assert.ok(!aceitaVerificacoes({ preparacao: [{ ordem: 1, comando: "a" }] }));
  assert.deepEqual(
    erros({
      ...cadastro,
      etapas: [
        { etapa: "planejar", persona_id: 1 },
        { etapa: "planejar", persona_id: 2 },
      ],
    }),
    ["etapas: etapa repetida"],
  );
  for (const [campo, repetidas] of Object.entries({
    fitness: [...verificacoes.fitness, ...verificacoes.fitness],
    linguagens: [...verificacoes.linguagens, ...verificacoes.linguagens],
  })) {
    const resultado = Projeto.safeParse({ ...cadastro, verificacoes: { ...verificacoes, [campo]: repetidas } });
    assert.equal(resultado.success, false);
    assert.deepEqual(resultado.error.issues[0]?.path, ["verificacoes", campo]);
  }
});

test("a alocação exige persona válida e effort do enum, aceita o modelo inteiro e recusa o pela metade e a etapa sem agente", () => {
  const aceitaAlocacao = (alocacao: object) =>
    Projeto.safeParse({ ...cadastro, etapas: [{ etapa: "implementar", ...alocacao }] }).success;
  assert.ok(aceitaAlocacao({ persona_id: 42 }));
  assert.ok(aceitaAlocacao({ persona_id: 2, effort: "max" }));
  assert.ok(aceitaAlocacao({ persona_id: 2, effort: "low" }));
  for (const persona_id of [undefined, 0, -1, 1.5, "1"]) assert.equal(aceitaAlocacao({ persona_id }), false);
  assert.equal(aceitaAlocacao({ persona_id: 1, effort: "altissimo" }), false);
  assert.equal(aceitaAlocacao({ persona_id: 1, configuracao_agente: {} }), false);
  assert.ok(aceitaAlocacao({ persona_id: 1, modelo: { provedor: "p", nome: "m" } }));
  assert.equal(aceitaAlocacao({ persona_id: 1, modelo: { provedor: "p" } }), false);
  for (const etapa of ["entender_e_desenhar", "encerrar_demanda"])
    assert.equal(aceitaAlocacao({ persona_id: 1, etapa }), false);
});

test("a alocação completa as etapas ausentes e mantém persona e effort do Auditor automático", () => {
  const projeto = Projeto.parse({
    ...cadastro,
    etapas: [{ etapa: "planejar", persona_id: 42, effort: "off" }],
    persona_auditor_automatico: 43,
    effort_auditor_automatico: "high",
  });
  assert.equal(projeto.etapas.length, 7);
  assert.deepEqual(
    projeto.etapas.find(({ etapa }) => etapa === "planejar"),
    {
      etapa: "planejar",
      persona_id: 42,
      effort: "off",
    },
  );
  assert.equal(projeto.persona_auditor_automatico, 43);
  assert.equal(projeto.effort_auditor_automatico, "high");
  assert.equal(Projeto.safeParse({ ...cadastro, persona_auditor_automatico: 0 }).success, false);
  assert.equal(Projeto.safeParse({ ...cadastro, effort_auditor_automatico: "inválido" }).success, false);
});

test("o modelo do Auditor automático é opcional e só vale o par inteiro", () => {
  assert.equal(Projeto.parse(cadastro).modelo_auditor_automatico, undefined);
  const modelo = { provedor: "claude-bridge", nome: "claude-opus-5-5" };
  assert.deepEqual(Projeto.parse({ ...cadastro, modelo_auditor_automatico: modelo }).modelo_auditor_automatico, modelo);
  assert.equal(
    Projeto.safeParse({ ...cadastro, modelo_auditor_automatico: { provedor: "claude-bridge" } }).success,
    false,
  );
});

test("CA-7: ProjetoConfigurado exige fitness e linguagens; Projeto não exige mínimos", () => {
  assert.ok(!aceitaVerificacoes({ fitness: [] }));
  assert.ok(!aceitaVerificacoes({ fitness: undefined }));
  assert.ok(!aceitaVerificacoes({ linguagens: undefined }));
  assert.ok(Projeto.safeParse({ ...cadastro, verificacoes: { fitness: [], linguagens: [] } }).success);
});

test("CA-8: E2E com globs é aceito", () => {
  assert.ok(aceitaVerificacoes({ e2e: [configuracaoE2e], globs: [globE2e] }));
});

test("CA-9: recusa E2E órfão, glob órfão, glob inválido, código fora de 1–255 e repetições", () => {
  const inconsistencias: [object, string][] = [
    [{ e2e: [{ ...configuracaoE2e, caminho_linguagem: "outro" }], globs: [globE2e] }, "e2e"],
    [{ globs: [globE2e] }, "globs"],
    [{ e2e: [configuracaoE2e] }, "e2e"],
    [{ e2e: [configuracaoE2e, configuracaoE2e], globs: [globE2e] }, "e2e"],
    [{ e2e: [configuracaoE2e], globs: [globE2e, globE2e] }, "globs"],
  ];
  for (const [alteracao, campo] of inconsistencias) {
    assert.ok(!aceitaVerificacoes(alteracao));
    const resultado = ProjetoConfigurado.safeParse({ ...configurado, verificacoes: { ...verificacoes, ...alteracao } });
    assert.deepEqual(resultado.error?.issues[0]?.path, ["verificacoes", campo]);
  }
  for (const glob of ["/x/*", "../x/*"])
    assert.ok(!aceitaVerificacoes({ e2e: [configuracaoE2e], globs: [{ ...globE2e, glob }] }));
  for (const codigo_falha of [0, 256])
    assert.ok(!aceitaVerificacoes({ e2e: [{ ...configuracaoE2e, codigo_falha }], globs: [globE2e] }));
  assert.ok(aceitaVerificacoes({ e2e: [{ ...configuracaoE2e, codigo_falha: 255 }], globs: [globE2e] }));
});

test("arquivos_de_dependencias é opcional, de caminhos relativos, e a imagem do Ambiente não existe mais", () => {
  assert.equal(Object.hasOwn(Projeto.parse(cadastro), "arquivos_de_dependencias"), false);
  assert.deepEqual(
    Projeto.parse({ ...cadastro, arquivos_de_dependencias: ["package.json"] }).arquivos_de_dependencias,
    ["package.json"],
  );
  for (const arquivos_de_dependencias of [[], [""], ["/package.json"], ["../requirements.txt"]])
    assert.equal(Projeto.safeParse({ ...cadastro, arquivos_de_dependencias }).success, false);
  assert.equal(Projeto.safeParse({ ...cadastro, imagem_do_ambiente: "Dockerfile" }).success, false);
});
