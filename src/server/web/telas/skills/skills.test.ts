import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import {
  cabecalhoDaPagina,
  catalogoDeSkills,
  colunasDaGrade,
  corpoDasAtribuicoesGlobais,
  descricaoDoSkillMd,
  editorDeSkill,
  gradeDoPadraoGlobal,
  INSTALACAO_POR_GIT_EM_BRANCO,
  instalacaoPorGit,
  instalacaoPorPasta,
  SKILL_MD_MODELO,
  type Skill,
} from "./skills.ts";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const SHA256 = "a".repeat(64);

const EMBUTIDA: Skill = {
  nome: "artefato-plano",
  descricao: null,
  origem: { tipo: "embutida" },
  commitCongelado: null,
  commit: null,
  versao: null,
  sha256: SHA256,
};
const GIT: Skill = {
  nome: "revisao-sql",
  descricao: null,
  origem: { tipo: "git", url: "https://exemplo.com/skills.git", ref: "main", caminho: "skills/revisao-sql" },
  commitCongelado: null,
  commit: COMMIT,
  versao: null,
  sha256: null,
};
const PASTA: Skill = {
  nome: "estilo-da-casa",
  descricao: null,
  origem: { tipo: "pasta", caminho: "/host/estilo" },
  commitCongelado: null,
  commit: null,
  versao: null,
  sha256: SHA256,
};
const CONTEUDO: Skill = {
  nome: "checklist-pr",
  descricao: null,
  origem: { tipo: "conteudo" },
  commitCongelado: null,
  commit: null,
  versao: 2,
  sha256: SHA256,
};
const SKILLS = [EMBUTIDA, GIT, PASTA, CONTEUDO];
const COLUNAS = colunasDaGrade(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA).etapas);

const linhaDe = (html: string, nome: string): string =>
  html.split("<tr").find((linha) => linha.includes(`"${nome}"`)) ?? "";

test("catalogoDeSkills: a versão atual é o commit curto no Git, o SHA-256 curto na pasta e na embutida, 'versão N' no conteúdo e traço sem identificador", () => {
  const html = catalogoDeSkills(
    [...SKILLS, { ...GIT, nome: "git-sem-commit", commit: null }, { ...PASTA, nome: "pasta-sem-sha", sha256: null }],
    {},
  );
  assert.match(linhaDe(html, "revisao-sql"), /<td class="mono">0123456<\/td>/);
  assert.match(linhaDe(html, "estilo-da-casa"), /<td class="mono">aaaaaaaaaaaa<\/td>/);
  assert.match(linhaDe(html, "artefato-plano"), /<td class="mono">aaaaaaaaaaaa<\/td>/);
  assert.match(linhaDe(html, "checklist-pr"), /<td class="mono">versão 2<\/td>/);
  assert.match(linhaDe(html, "git-sem-commit"), /<td class="mono">—<\/td>/);
  assert.match(linhaDe(html, "pasta-sem-sha"), /<td class="mono">—<\/td>/);
});

test("descricaoDoSkillMd: lê a description do cabeçalho, sem aspas; vazia sem cabeçalho ou sem description", () => {
  assert.equal(descricaoDoSkillMd("---\nname: a\ndescription: Revisa o SQL.\n---\ncorpo"), "Revisa o SQL.");
  assert.equal(descricaoDoSkillMd('---\r\nname: a\r\ndescription: "Entre aspas"\r\n---\r\n'), "Entre aspas");
  assert.equal(descricaoDoSkillMd("---\nname: a\n---\ndescription: no corpo"), "");
  assert.equal(descricaoDoSkillMd("sem cabeçalho"), "");
});

test("catalogoDeSkills: lista nome, descrição, origem e versão atual; só a skill de conteúdo tem Editar", () => {
  const html = catalogoDeSkills(SKILLS, { "checklist-pr": "Checklist <do> PR" });
  assert.match(linhaDe(html, "artefato-plano"), /Embutida.*aaaaaaaaaaaa/s);
  assert.doesNotMatch(linhaDe(html, "artefato-plano"), /data-editar/);
  const git = linhaDe(html, "revisao-sql");
  assert.match(git, /Git/);
  assert.match(git, /https:\/\/exemplo\.com\/skills\.git · main · skills\/revisao-sql/);
  assert.match(git, /0123456/);
  assert.doesNotMatch(git, /data-editar/);
  const pasta = linhaDe(html, "estilo-da-casa");
  assert.match(pasta, /Pasta.*\/host\/estilo/s);
  assert.doesNotMatch(pasta, /data-editar/);
  const conteudo = linhaDe(html, "checklist-pr");
  assert.match(conteudo, /Conteúdo/);
  assert.match(conteudo, /versão 2/);
  assert.match(conteudo, /Checklist &#60;do&#62; PR/);
  assert.match(conteudo, /data-editar="checklist-pr"/);
});

test("instalacaoPorGit: URL, ref e caminho preenchidos e escapados, a mensagem da API ao lado só quando há erro", () => {
  const sem = instalacaoPorGit(INSTALACAO_POR_GIT_EM_BRANCO);
  assert.match(sem, /data-instalar="git"/);
  assert.doesNotMatch(sem, /data-erro/);
  const com = instalacaoPorGit({ url: "u<", ref: "main", caminho: "skills/x" }, "SKILL.md sem description");
  assert.match(com, /value="u&#60;"/);
  assert.match(com, /value="main"/);
  assert.match(com, /value="skills\/x"/);
  assert.match(com, /<span[^>]*data-erro[^>]*>SKILL\.md sem description<\/span>/);
});

test("instalacaoPorPasta: o caminho digitado continua no campo com o erro da API ao lado", () => {
  assert.doesNotMatch(instalacaoPorPasta(""), /data-erro/);
  const html = instalacaoPorPasta("/nao/existe", "pasta não encontrada: /nao/existe");
  assert.match(html, /data-instalar="pasta"/);
  assert.match(html, /value="\/nao\/existe"/);
  assert.match(html, /data-erro[^>]*>pasta não encontrada: \/nao\/existe</);
});

test("editorDeSkill: vazio sem estado; Nova skill com o modelo; Editar com o histórico e o erro sem perder o texto", () => {
  assert.doesNotMatch(editorDeSkill(undefined), /<form/);
  const nova = editorDeSkill({ nomeDaSkill: null, conteudo: SKILL_MD_MODELO, versoes: [] });
  assert.match(nova, /Nova skill/);
  assert.doesNotMatch(nova, /data-historico|data-erro|Skill salva/);
  const editando = editorDeSkill({
    nomeDaSkill: "checklist-pr",
    conteudo: "---\nname: checklist-pr\n---\n<b>",
    versoes: [
      { versao: 1, conteudo: "v1", sha256: SHA256, salva_em: "2026-01-01T10:00:00.000Z" },
      { versao: 2, conteudo: "v2", sha256: "b".repeat(64), salva_em: "2026-01-02T10:00:00.000Z" },
    ],
    erro: "SKILL.md sem description",
    salvo: true,
  });
  assert.match(editando, /Editar checklist-pr/);
  assert.match(editando, /<textarea[^>]*>---\nname: checklist-pr\n---\n&#60;b&#62;<\/textarea>/);
  assert.match(editando, /data-erro[^>]*>SKILL\.md sem description</);
  assert.match(editando, /Skill salva/);
  assert.match(editando, /versão 1 .*aaaaaaaaaaaa.*versão 2 .*bbbbbbbbbbbb/s);
  assert.doesNotMatch(editando, /data-editar/);
});

test("colunasDaGrade: só as etapas que lançam o pi, na ordem do catálogo, com o rótulo", () => {
  const nomes = COLUNAS.map(({ nome }) => nome);
  assert.ok(nomes.includes("planejar"));
  assert.ok(nomes.includes("implementar"));
  assert.ok(!nomes.includes("entender_e_desenhar"));
  assert.ok(!nomes.includes("encerrar_demanda"));
  assert.ok(COLUNAS.every(({ rotulo }) => rotulo.length > 0));
});

test("gradeDoPadraoGlobal: embutida marcada na etapa que a exige fica desabilitada com a dica; a atribuída vem marcada e editável", () => {
  const html = gradeDoPadraoGlobal(SKILLS, COLUNAS, {
    implementar: ["revisao-sql", "artefato-plano"],
    planejar: ["artefato-plano"],
  });
  const plano = linhaDe(html, "artefato-plano");
  assert.match(plano, /data-etapa="planejar"[^>]* checked disabled title="embutida e obrigatória"/);
  assert.match(plano, /<td title="embutida e obrigatória">/);
  assert.match(plano, /data-etapa="revisar_rodada"[^>]* disabled>/);
  assert.doesNotMatch(plano, /data-etapa="revisar_rodada"[^>]*title=/);
  const sql = linhaDe(html, "revisao-sql");
  assert.match(sql, /data-etapa="implementar"[^>]* checked>/);
  assert.doesNotMatch(sql, /disabled|title=/);
  assert.match(sql, /data-etapa="planejar"[^>]*>/);
  assert.doesNotMatch(sql, /data-etapa="planejar"[^>]*checked/);
  assert.doesNotMatch(html, /data-erro|Padrão global salvo/);
});

test("gradeDoPadraoGlobal: o erro da API e o aviso de salvo aparecem ao lado do botão", () => {
  assert.match(
    gradeDoPadraoGlobal(SKILLS, COLUNAS, {}, { erro: "skill x não está no catálogo" }),
    /data-erro[^>]*>skill x não está no catálogo</,
  );
  assert.match(gradeDoPadraoGlobal(SKILLS, COLUNAS, {}, { salvo: true }), /Padrão global salvo/);
});

test("corpoDasAtribuicoesGlobais: toda coluna entra, mesmo vazia, com as skills marcadas nela", () => {
  const corpo = corpoDasAtribuicoesGlobais(COLUNAS, [
    { skill: "artefato-plano", etapa: "planejar" },
    { skill: "revisao-sql", etapa: "implementar" },
    { skill: "estilo-da-casa", etapa: "implementar" },
  ]);
  assert.deepEqual(
    Object.keys(corpo.etapas),
    COLUNAS.map(({ nome }) => nome),
  );
  assert.deepEqual(corpo.etapas.planejar, ["artefato-plano"]);
  assert.deepEqual(corpo.etapas.implementar, ["revisao-sql", "estilo-da-casa"]);
  assert.deepEqual(corpo.etapas.revisar_rodada, []);
});

test("cabecalhoDaPagina: o título e o botão Nova skill", () => {
  assert.match(cabecalhoDaPagina(), /<h1>Skills<\/h1>.*data-nova.*Nova skill/s);
});
