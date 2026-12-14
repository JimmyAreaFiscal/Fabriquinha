import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  fabricaDeBancosTemporarios,
  removerSkillsDeMetodoSemeadas,
} from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import {
  acrescentarAoPadraoGlobalDaEtapa,
  ajustarSkillDaEtapaNoProjeto,
  criarSkillDeConteudo,
  desfazerAjusteDaSkillNoProjeto,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerAtribuicaoGravadaDaEtapa,
  lerSkillInstalada,
  lerSkillsEmbutidas,
  listarCatalogo,
  listarSkillsDaExecucao,
  listarVersoesDoConteudo,
  registrarSkillsDaExecucao,
  retirarDoPadraoGlobalDaEtapa,
  salvarConteudoDaSkill,
  type SkillEmbutida,
} from "./catalogo_de_skills.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const skillMd = (cabecalho: string) => `---\n${cabecalho}\n---\n\n# Corpo\n`;
const skillMdDe = (nome: string, corpo = "") => skillMd(`name: ${nome}\ndescription: Use para ${nome}.`) + corpo;

const EMBUTIDAS: SkillEmbutida[] = [
  { nome: "artefato-plano", descricao: "Plano", sha256: sha256("plano") },
  { nome: "demanda-externa", descricao: "Externa", sha256: sha256("externa") },
];
const ORIGEM_GIT = {
  tipo: "git",
  url: "git@exemplo.com:time/skills.git",
  ref: "main",
  caminho: "skills/revisao-sql",
} as const;

function novoBanco() {
  const { banco } = abrirBancoTemporario();
  removerSkillsDeMetodoSemeadas(banco);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('a', '/nao/existe/a', 'main', 'github', 'ka'), ('b', '/nao/existe/b', 'main', 'github', 'kb');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'a', 't', 'funcionalidade', 'd', 'em_execucao', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda;
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'em_execucao', '2026-10-11T12:00:00.000Z');
    INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES ('s1', 'I-1', 1, 'autonomo', 's1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES ('E-1', 's1', '2026-10-11T12:00:00.000Z', 0),
      ('E-2', 's1', '2026-10-11T12:00:00.000Z', 0)`);
  return banco;
}

const pastasTemporarias: string[] = [];
after(() => {
  for (const pasta of pastasTemporarias) rmSync(pasta, { recursive: true, force: true });
});

const INSTANTE_1 = "2026-01-01T10:00:00.000Z";
const INSTANTE_2 = "2026-02-02T10:00:00.000Z";

test("o catálogo lista as embutidas do pacote com o SHA-256 da pasta, e nenhuma outra, num banco recém-migrado", async () => {
  const banco = novoBanco();
  const embutidas = await lerSkillsEmbutidas();
  const pastasDoPacote = readdirSync(new URL("../../../../../pacote-pi/skills", import.meta.url));

  const catalogo = listarCatalogo(banco, embutidas);

  assert.equal(catalogo.length, pastasDoPacote.length);
  assert.deepEqual(
    catalogo.map(({ nome }) => nome),
    [...pastasDoPacote].sort((a, b) => a.localeCompare(b)),
  );
  assert.ok(catalogo.some(({ nome }) => nome === "artefato-plano"));
  assert.ok(catalogo.some(({ nome }) => nome === "demanda-externa"));
  for (const skill of catalogo) {
    assert.deepEqual(skill.origem, { tipo: "embutida" });
    assert.match(String(skill.sha256), /^[0-9a-f]{64}$/);
    assert.equal(skill.versao, null);
    assert.equal(skill.commitCongelado, null);
    assert.ok(skill.descricao);
  }
});

test("lerSkillsEmbutidas lê cada pasta da pasta indicada, em ordem de nome, e ignora o que não é pasta", async () => {
  const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-embutidas-"));
  pastasTemporarias.push(raiz);
  for (const nome of ["zeta", "alfa"]) {
    mkdirSync(join(raiz, nome));
    writeFileSync(join(raiz, nome, "SKILL.md"), skillMdDe(nome));
  }
  writeFileSync(join(raiz, "LEIAME.md"), "solto");

  const embutidas = await lerSkillsEmbutidas(raiz);

  assert.deepEqual(
    embutidas.map(({ nome, descricao }) => ({ nome, descricao })),
    [
      { nome: "alfa", descricao: "Use para alfa." },
      { nome: "zeta", descricao: "Use para zeta." },
    ],
  );
});

test("instala skill do Git e da pasta, com o commit congelado só quando informado, e lê pelo nome", () => {
  const banco = novoBanco();

  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);
  instalarSkillDoGit(
    banco,
    { nome: "revisao-fixa", origem: { ...ORIGEM_GIT, ref: "v1" }, commitCongelado: "c1c1c1" },
    EMBUTIDAS,
  );
  instalarSkillDaPasta(
    banco,
    { nome: "estilo-da-casa", origem: { tipo: "pasta", caminho: "/host/estilo-da-casa" } },
    EMBUTIDAS,
  );

  assert.deepEqual(lerSkillInstalada(banco, "revisao-sql"), {
    nome: "revisao-sql",
    descricao: null,
    origem: ORIGEM_GIT,
    commitCongelado: null,
    versao: null,
    sha256: null,
  });
  assert.equal(lerSkillInstalada(banco, "revisao-fixa")?.commitCongelado, "c1c1c1");
  assert.deepEqual(lerSkillInstalada(banco, "estilo-da-casa")?.origem, {
    tipo: "pasta",
    caminho: "/host/estilo-da-casa",
  });
  assert.equal(lerSkillInstalada(banco, "nao-instalada"), undefined);
  assert.equal(lerSkillInstalada(banco, "artefato-plano"), undefined);
  assert.deepEqual(
    listarCatalogo(banco, EMBUTIDAS).map(({ nome }) => nome),
    ["artefato-plano", "demanda-externa", "estilo-da-casa", "revisao-fixa", "revisao-sql"],
  );
});

test("recusa instalar nome que já existe, instalado ou embutido, e o catálogo continua igual", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);
  const antes = listarCatalogo(banco, EMBUTIDAS);

  for (const nome of ["revisao-sql", "artefato-plano"]) {
    const recusa = { name: "ErroDeRegra", message: `já existe a skill ${nome} no catálogo` };
    assert.throws(() => {
      instalarSkillDoGit(banco, { nome, origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);
    }, recusa);
    assert.throws(() => {
      instalarSkillDaPasta(banco, { nome, origem: { tipo: "pasta", caminho: "/host/x" } }, EMBUTIDAS);
    }, recusa);
    assert.throws(() => criarSkillDeConteudo(banco, skillMdDe(nome), EMBUTIDAS, INSTANTE_1), recusa);
  }

  assert.deepEqual(listarCatalogo(banco, EMBUTIDAS), antes);
});

test("skill de conteúdo: nasce na versão 1, cada save diferente é uma versão nova, e save igual não cria versão", () => {
  const banco = novoBanco();
  const primeiro = skillMdDe("checklist-pr", "v1");

  const criada = criarSkillDeConteudo(banco, primeiro, EMBUTIDAS, INSTANTE_1);

  assert.deepEqual(criada, {
    nome: "checklist-pr",
    versao: { versao: 1, conteudo: primeiro, sha256: sha256(primeiro), salva_em: INSTANTE_1 },
  });
  assert.deepEqual(lerSkillInstalada(banco, "checklist-pr"), {
    nome: "checklist-pr",
    descricao: "Use para checklist-pr.",
    origem: { tipo: "conteudo" },
    commitCongelado: null,
    versao: 1,
    sha256: sha256(primeiro),
  });

  const segundo = skillMdDe("checklist-pr", "v2");
  assert.deepEqual(salvarConteudoDaSkill(banco, "checklist-pr", segundo, INSTANTE_2), {
    versao: 2,
    conteudo: segundo,
    sha256: sha256(segundo),
    salva_em: INSTANTE_2,
  });
  assert.equal(salvarConteudoDaSkill(banco, "checklist-pr", segundo, "2026-03-03T10:00:00.000Z").salva_em, INSTANTE_2);

  assert.deepEqual(listarVersoesDoConteudo(banco, "checklist-pr"), [
    { versao: 1, conteudo: primeiro, sha256: sha256(primeiro), salva_em: INSTANTE_1 },
    { versao: 2, conteudo: segundo, sha256: sha256(segundo), salva_em: INSTANTE_2 },
  ]);
  const noCatalogo = listarCatalogo(banco, EMBUTIDAS).find(({ nome }) => nome === "checklist-pr");
  assert.ok(noCatalogo);
  assert.equal(noCatalogo.versao, 2);
  assert.equal(noCatalogo.descricao, "Use para checklist-pr.");
  assert.equal(noCatalogo.sha256, sha256(segundo));
  assert.deepEqual(listarVersoesDoConteudo(banco, "sem-versoes"), []);
});

test("recusa SKILL.md sem name ou sem description, de outro name, ou de skill que não é de conteúdo, sem mudar a versão", () => {
  const banco = novoBanco();
  criarSkillDeConteudo(banco, skillMdDe("checklist-pr", "v1"), EMBUTIDAS, INSTANTE_1);
  salvarConteudoDaSkill(banco, "checklist-pr", skillMdDe("checklist-pr", "v2"), INSTANTE_2);
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);

  assert.throws(() => salvarConteudoDaSkill(banco, "checklist-pr", skillMd("description: sem nome"), INSTANTE_2), {
    name: "ErroDeRegra",
    message: "SKILL.md sem name",
  });
  assert.throws(() => criarSkillDeConteudo(banco, skillMd("name: nova"), EMBUTIDAS, INSTANTE_1), {
    message: "SKILL.md sem description",
  });
  assert.throws(() => salvarConteudoDaSkill(banco, "checklist-pr", skillMdDe("outra-skill"), INSTANTE_2), {
    name: "ErroDeRegra",
    message: "SKILL.md com name outra-skill, mas a skill é checklist-pr",
  });
  assert.throws(() => salvarConteudoDaSkill(banco, "revisao-sql", skillMdDe("revisao-sql"), INSTANTE_2), {
    name: "ErroDeInexistente",
    message: "skill de conteúdo revisao-sql não encontrada",
  });

  assert.equal(lerSkillInstalada(banco, "checklist-pr")?.versao, 2);
  assert.equal(lerSkillInstalada(banco, "nova"), undefined);
});

test("o padrão global da etapa acrescenta e retira skill instalada; a embutida declarada pela etapa não sai", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);

  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  acrescentarAoPadraoGlobalDaEtapa(banco, "planejar", "revisao-sql");

  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: [],
    retiradasDoProjeto: [],
  });
  assert.throws(
    () => {
      acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "nao-instalada");
    },
    {
      name: "ErroDeInexistente",
      message: "skill nao-instalada não está instalada no catálogo",
    },
  );
  assert.throws(() => {
    acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "artefato-plano");
  }, ErroDeInexistente);

  assert.throws(
    () => {
      retirarDoPadraoGlobalDaEtapa(banco, "planejar", "artefato-plano");
    },
    {
      name: "ErroDeRegra",
      message: "artefato-plano é embutida e obrigatória na etapa planejar",
    },
  );
  retirarDoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").padraoGlobal, []);
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a").padraoGlobal, ["revisao-sql"]);
});

test("o ajuste do projeto acrescenta e retira por etapa sem afetar outro projeto, e a embutida da etapa não sai", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);
  instalarSkillDaPasta(
    banco,
    { nome: "estilo-da-casa", origem: { tipo: "pasta", caminho: "/host/estilo" } },
    EMBUTIDAS,
  );
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");

  ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "revisao-sql", acao: "retira" });
  ajustarSkillDaEtapaNoProjeto(banco, {
    projeto: "a",
    etapa: "implementar",
    nome: "estilo-da-casa",
    acao: "acrescenta",
  });

  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: ["estilo-da-casa"],
    retiradasDoProjeto: ["revisao-sql"],
  });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "b"), {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: [],
    retiradasDoProjeto: [],
  });

  ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "revisao-sql", acao: "acrescenta" });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").retiradasDoProjeto, []);
  desfazerAjusteDaSkillNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "estilo-da-casa" });
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "implementar", "a").acrescimosDoProjeto, ["revisao-sql"]);

  const antes = lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a");
  assert.throws(
    () => {
      ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "planejar", nome: "artefato-plano", acao: "retira" });
    },
    { name: "ErroDeRegra", message: "artefato-plano é embutida e obrigatória na etapa planejar" },
  );
  assert.throws(() => {
    ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "planejar", nome: "nao-instalada", acao: "acrescenta" });
  }, ErroDeInexistente);
  assert.deepEqual(lerAtribuicaoGravadaDaEtapa(banco, "planejar", "a"), antes);
});

test("registra a versão de cada skill entregue à execução; a embutida ganha linha no catálogo e o registro se refaz", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);

  registrarSkillsDaExecucao(banco, "E-1", [
    { nome: "revisao-sql", origem: "git", versao: "c1" },
    { nome: "artefato-plano", origem: "embutida", versao: sha256("plano") },
  ]);
  registrarSkillsDaExecucao(banco, "E-2", [
    { nome: "revisao-sql", origem: "git", versao: "c2" },
    { nome: "artefato-plano", origem: "embutida", versao: sha256("plano") },
  ]);

  assert.deepEqual(listarSkillsDaExecucao(banco, "E-1"), [
    { nome: "artefato-plano", origem: "embutida", versao: sha256("plano") },
    { nome: "revisao-sql", origem: "git", versao: "c1" },
  ]);
  assert.equal(listarSkillsDaExecucao(banco, "E-2")[1]?.versao, "c2");

  registrarSkillsDaExecucao(banco, "E-1", [{ nome: "revisao-sql", origem: "git", versao: "c9" }]);
  assert.equal(listarSkillsDaExecucao(banco, "E-1")[1]?.versao, "c9");
  assert.deepEqual(listarSkillsDaExecucao(banco, "E-3"), []);
  assert.deepEqual(
    listarCatalogo(banco, EMBUTIDAS).map(({ nome }) => nome),
    ["artefato-plano", "demanda-externa", "revisao-sql"],
  );
});

test("registrar skill de execução inexistente desfaz o registro inteiro", () => {
  const banco = novoBanco();
  instalarSkillDoGit(banco, { nome: "revisao-sql", origem: ORIGEM_GIT, commitCongelado: null }, EMBUTIDAS);

  assert.throws(() => {
    registrarSkillsDaExecucao(banco, "E-1", [
      { nome: "revisao-sql", origem: "git", versao: "c1" },
      { nome: "fantasma", origem: "pasta", versao: "h" },
    ]);
  }, /FOREIGN KEY/);

  assert.deepEqual(listarSkillsDaExecucao(banco, "E-1"), []);
});
