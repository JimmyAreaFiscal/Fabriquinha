import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import {
  catalogoDeSkills,
  colunasDaGrade,
  corpoDaAtribuicaoDaSkill,
  detalheDaSkill,
  detalheSemSkill,
  etapasComRotulo,
  janelaDeAtribuicao,
  mensagemDeErro,
  type Skill,
  type VersaoDaSkill,
} from "./skills.ts";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const SHA256 = "a".repeat(64);

const EMBUTIDA: Skill = {
  nome: "artefato-plano",
  descricao: "Escreve o `plano`",
  origem: { tipo: "embutida" },
  commitCongelado: null,
  commit: null,
  versao: null,
  sha256: SHA256,
};
const GIT: Skill = {
  nome: "revisao-sql",
  descricao: "Revisa SQL antes do merge",
  origem: { tipo: "git", url: "https://exemplo.com/skills.git", ref: "main", caminho: "skills/revisao-sql" },
  commitCongelado: null,
  commit: COMMIT,
  versao: null,
  sha256: null,
};
const PASTA: Skill = {
  nome: "estilo-da-casa",
  descricao: "Estilo do time",
  origem: { tipo: "pasta", caminho: "/host/estilo" },
  commitCongelado: null,
  commit: null,
  versao: null,
  sha256: SHA256,
};
const CONTEUDO: Skill = {
  nome: "checklist-pr",
  descricao: "Checklist <do> PR",
  origem: { tipo: "conteudo" },
  commitCongelado: null,
  commit: null,
  versao: 2,
  sha256: SHA256,
};
const SKILLS = [EMBUTIDA, GIT, PASTA, CONTEUDO];
const ETAPAS_DO_CATALOGO = descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA).etapas;
const COLUNAS = colunasDaGrade(ETAPAS_DO_CATALOGO);
const ETAPAS = etapasComRotulo(ETAPAS_DO_CATALOGO);
const VERSOES: VersaoDaSkill[] = [
  { versao: 1, conteudo: "v1", sha256: SHA256, salva_em: "2026-01-01T10:00:00.000Z" },
  {
    versao: 2,
    conteudo: "---\nname: checklist-pr\ndescription: x\n---\n\n# Título\n\n- item <b>",
    sha256: "b".repeat(64),
    salva_em: "2026-01-02T10:00:00.000Z",
  },
];

const detalhe = (mudancas: Partial<Parameters<typeof detalheDaSkill>[0]>): string =>
  detalheDaSkill({ skill: CONTEUDO, aba: "conteudo", versoes: VERSOES, etapas: ETAPAS, atribuicoes: {}, ...mudancas });

const itemDe = (html: string, nome: string): string =>
  html.split("<button").find((botaoDaSkill) => botaoDaSkill.includes(`data-skill="${nome}"`)) ?? "";

test("catalogoDeSkills: o total, o filtro com a contagem de cada origem e uma linha por skill com nome, selo e descrição", () => {
  const html = catalogoDeSkills(
    [...SKILLS, { ...GIT, nome: "sem-descricao", descricao: null }],
    "todas",
    "revisao-sql",
  );
  assert.match(html, /5 no catálogo · 4 instaladas/);
  assert.match(html, /aria-selected="true" data-filtro="todas">Todas <span[^>]*>5</);
  assert.match(html, /data-filtro="embutidas">Embutidas <span[^>]*>1</);
  assert.match(html, /data-filtro="instaladas">Instaladas <span[^>]*>4</);
  assert.match(html, /data-nova>\+ Nova skill/);
  assert.match(itemDe(html, "artefato-plano"), /class="skills-selo">embutida<.*Escreve o <code>plano<\/code>/s);
  assert.match(itemDe(html, "artefato-plano"), /aria-current="false"/);
  assert.match(itemDe(html, "revisao-sql"), /aria-current="true"/);
  assert.match(itemDe(html, "revisao-sql"), /skills-selo-instalada">git</);
  assert.match(itemDe(html, "estilo-da-casa"), /skills-selo-instalada">pasta</);
  assert.match(itemDe(html, "checklist-pr"), /skills-selo-instalada">criada aqui<.*Checklist &lt;do&gt; PR/s);
  assert.match(itemDe(html, "sem-descricao"), /skills-item-descricao">—</);
});

test("catalogoDeSkills: Embutidas mostra só as embutidas e Instaladas só as outras", () => {
  const embutidas = catalogoDeSkills(SKILLS, "embutidas", null);
  assert.match(embutidas, /aria-selected="true" data-filtro="embutidas"/);
  assert.match(embutidas, /data-skill="artefato-plano"/);
  assert.doesNotMatch(embutidas, /data-skill="revisao-sql"/);
  const instaladas = catalogoDeSkills(SKILLS, "instaladas", null);
  assert.doesNotMatch(instaladas, /data-skill="artefato-plano"/);
  assert.match(instaladas, /data-skill="revisao-sql".*data-skill="estilo-da-casa".*data-skill="checklist-pr"/s);
});

test("detalheDaSkill: a origem e o detalhe da versão de cada tipo; sem identificador, só onde ela está", () => {
  const origemDe = (skill: Skill): string => /skills-origem">(.*?)<\/div>/.exec(detalhe({ skill }))?.[1] ?? "";
  assert.match(origemDe(EMBUTIDA), /Embutida no pacote<\/span><span[^>]*>aaaaaaaaaaaa</);
  assert.match(
    origemDe(GIT),
    /Instalada do Git<\/span><span[^>]*>https:\/\/exemplo\.com\/skills\.git · main · skills\/revisao-sql · 0123456</,
  );
  assert.match(origemDe({ ...GIT, commit: null }), /skills\/revisao-sql</);
  assert.match(origemDe(PASTA), /Instalada de pasta<\/span><span[^>]*>\/host\/estilo · aaaaaaaaaaaa</);
  assert.match(origemDe({ ...PASTA, sha256: null }), /<span[^>]*>\/host\/estilo</);
  assert.match(origemDe(CONTEUDO), /Criada aqui<\/span><span[^>]*>versão 2</);
  assert.match(origemDe({ ...EMBUTIDA, sha256: null }), /skills-origem-detalhe"><\/span>/);
  assert.match(detalhe({ skill: { ...GIT, descricao: null } }), /<p class="skills-descricao">—<\/p>/);
});

test("detalheDaSkill: só a criada aqui edita; nas outras o Editar fica travado com a explicação da origem", () => {
  const editavel = detalhe({});
  assert.match(editavel, /data-editar title="Editar cria uma versão nova\.">Editar/);
  assert.doesNotMatch(editavel, /aria-disabled|skills-dica/);
  const dicas: [Skill, RegExp][] = [
    [EMBUTIDA, /Embutidas não podem ser editadas: mudam com a versão da Fabriquinha\./],
    [GIT, /Muda no repositório de origem; a Fabriquinha lê a ref main\./],
    [PASTA, /Muda na pasta de origem, no host\./],
  ];
  for (const [skill, dica] of dicas) {
    const html = detalhe({ skill, versoes: [] });
    assert.match(html, /data-editar title="[^"]+" aria-disabled="true">Editar/);
    assert.match(html, new RegExp(`<p class="skills-dica">${dica.source}</p>`));
    assert.doesNotMatch(html, /data-aba="versoes"/);
  }
});

test("detalheDaSkill: o Conteúdo da criada aqui é o SKILL.md inteiro, cabeçalho YAML num bloco e o resto em Markdown escapado", () => {
  const html = detalhe({});
  assert.match(html, /aria-selected="true" data-aba="conteudo">Conteúdo/);
  assert.match(html, /data-aba="versoes">Versões \(2\)/);
  assert.match(
    html,
    /<pre class="skills-cabecalho-yaml">---\nname: checklist-pr\ndescription: x\n---<\/pre><h1>Título<\/h1>\n<ul>\n<li>item &lt;b&gt;<\/li>/,
  );
  const semCabecalho = detalhe({ versoes: [{ ...VERSOES[0], conteudo: "Só o corpo" } as VersaoDaSkill] });
  assert.match(semCabecalho, /data-conteudo><p>Só o corpo<\/p>/);
  assert.match(detalhe({ versoes: [] }), /data-conteudo><\/article>/);
});

test("detalheDaSkill: fora da criada aqui, o Conteúdo explica onde o SKILL.md fica", () => {
  assert.match(detalhe({ skill: EMBUTIDA, versoes: [] }), /O SKILL\.md vem no pacote da Fabriquinha/);
  assert.match(detalhe({ skill: GIT, versoes: [] }), /O SKILL\.md fica no repositório de origem/);
  assert.match(detalhe({ skill: PASTA, versoes: [] }), /O SKILL\.md fica na pasta de origem, no host/);
});

test("detalheDaSkill: o editor traz o texto, a próxima versão e o erro da API ao lado dos botões", () => {
  const html = detalhe({ edicao: { conteudo: "<b>", erro: "SKILL.md sem description" } });
  assert.match(html, /SKILL\.md · salvar cria a versão 3/);
  assert.match(html, /<textarea[^>]*>&#60;b&#62;<\/textarea>/);
  assert.match(html, /data-erro>SKILL\.md sem description</);
  assert.match(html, /Salvar versão 3/);
  assert.doesNotMatch(html, /data-conteudo/);
  assert.match(detalhe({ versoes: [], edicao: { conteudo: "" } }), /Salvar versão 1/);
  assert.doesNotMatch(detalhe({ edicao: { conteudo: "" } }), /data-erro/);
});

test("detalheDaSkill: Onde é usada lista as etapas em que a skill está, com o jeito de cada origem", () => {
  const atribuicoes = { planejar: ["artefato-plano", "revisao-sql"], implementar: ["revisao-sql"] };
  const embutida = detalhe({ skill: EMBUTIDA, aba: "uso", atribuicoes });
  assert.match(embutida, /data-aba="uso">Onde é usada \(1\)/);
  assert.match(embutida, /Planejamento<\/span><span class="skills-uso-como">vem com a etapa · não sai/);
  const instalada = detalhe({ skill: GIT, aba: "uso", atribuicoes });
  assert.match(instalada, /Onde é usada \(2\)/);
  assert.match(instalada, /Planejamento.*padrão global · todos os projetos.*Implementação/s);
  assert.match(detalhe({ aba: "uso" }), /Nenhuma etapa recebe esta skill\./);
});

test("detalheDaSkill: Versões vai da mais nova à mais velha, com o SHA-256 curto, a atual e a data", () => {
  const html = detalhe({ aba: "versoes" });
  assert.match(
    html,
    /v2<\/span><span[^>]*>sha256 bbbbbbbb…<\/span><span class="skills-atual">atual<\/span><time datetime="2026-01-02T10:00:00\.000Z">\d{2}\/\d{2}\/\d{2,4}.*v1<\/span><span[^>]*>sha256 aaaaaaaa…<\/span><time/s,
  );
});

test("detalheDaSkill: o aviso de salvo aparece acima das abas", () => {
  assert.match(detalhe({ aviso: "Versão 2 salva." }), /<p class="skills-aviso" role="status">Versão 2 salva\.<\/p>/);
  assert.doesNotMatch(detalhe({}), /role="status"/);
});

test("detalheSemSkill: pede para escolher uma skill", () => {
  assert.match(detalheSemSkill(), /data-secao="detalhe".*Escolha uma skill na lista\./);
});

test("colunasDaGrade: só as etapas que lançam o pi, na ordem do catálogo, com o rótulo", () => {
  const nomes = COLUNAS.map(({ nome }) => nome);
  assert.ok(nomes.includes("planejar"));
  assert.ok(nomes.includes("implementar"));
  assert.ok(!nomes.includes("entender_e_desenhar"));
  assert.ok(!nomes.includes("encerrar_demanda"));
  assert.ok(COLUNAS.every(({ rotulo }) => rotulo.length > 0));
  assert.ok(ETAPAS.length > COLUNAS.length);
});

test("janelaDeAtribuicao: na instalada, cada etapa marcada onde ela está, editável, com Salvar", () => {
  const html = janelaDeAtribuicao(GIT, COLUNAS, { implementar: ["revisao-sql"] });
  assert.match(html, /Atribuir <span class="mono">revisao-sql<\/span>/);
  assert.match(html, /Padrão global: vale em todos os projetos/);
  assert.match(html, /data-etapa="implementar" checked><span[^>]*><\/span><span[^>]*>Implementação</);
  assert.match(html, /data-etapa="planejar">/);
  assert.doesNotMatch(html, /disabled|vem com a etapa|data-erro/);
  assert.match(html, /type="submit" class="btn btn-primario">Salvar/);
});

test("janelaDeAtribuicao: na embutida, todas travadas, a marcada vem com a etapa, e só Fechar; o erro da API no rodapé", () => {
  const html = janelaDeAtribuicao(EMBUTIDA, COLUNAS, { planejar: ["artefato-plano"] }, "falhou");
  assert.match(html, /data-etapa="planejar" checked disabled>.*Planejamento<\/span><span[^>]*>vem com a etapa</s);
  assert.match(
    html,
    /data-etapa="implementar" disabled>.*Implementação<\/span><span class="skills-opcao-nota"><\/span>/s,
  );
  assert.match(html, /Embutidas vêm com a etapa/);
  assert.doesNotMatch(html, /type="submit"/);
  assert.match(html, /data-erro>falhou<.*data-fechar-atribuicao>Fechar/s);
});

test("corpoDaAtribuicaoDaSkill: toda etapa oferecida entra; a skill só onde ficou marcada, as outras intactas", () => {
  const corpo = corpoDaAtribuicaoDaSkill(
    COLUNAS,
    { planejar: ["artefato-plano", "revisao-sql"], implementar: ["estilo-da-casa"] },
    "revisao-sql",
    ["implementar"],
  );
  assert.deepEqual(
    Object.keys(corpo.etapas),
    COLUNAS.map(({ nome }) => nome),
  );
  assert.deepEqual(corpo.etapas.planejar, ["artefato-plano"]);
  assert.deepEqual(corpo.etapas.implementar, ["estilo-da-casa", "revisao-sql"]);
  assert.deepEqual(corpo.etapas.revisar_rodada, []);
});

test("mensagemDeErro: vazia sem erro; com erro, o alerta escapado", () => {
  assert.equal(mensagemDeErro(undefined), "");
  assert.match(mensagemDeErro("<x>"), /role="alert" data-erro>&#60;x&#62;</);
});
