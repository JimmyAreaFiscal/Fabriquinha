/**
 * A migração 52 sobre um banco na versão 51 com demandas em todos os estados: o estado do desenvolvimento de cada uma
 * passa à tabela do Processo, na ordem das linhas, sem que nenhuma linha antiga se perca ou mude. A 66 cria as tabelas
 * do catálogo de skills e recusa origem e versão inválidas. A 75 dá a data de gravação às versões de conteúdo. A 74 cria `faxina_demanda`, de chave (demanda, passo).
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { cadastrarProjetoLoja } from "../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { EstadoDemanda } from "../../../modulos/ciclo_de_vida/publico.ts";
import { MIGRACOES_DO_CICLO_DE_VIDA } from "./migracoes_do_ciclo_de_vida.ts";

const linhas = (banco: DatabaseSync, tabela: string): unknown[] =>
  banco
    .prepare(`SELECT * FROM ${tabela} ORDER BY rowid`)
    .all()
    .map((linha) => ({ ...linha }));

test("a 52 copia o estado, o instante da mudança e a branch de cada demanda para processo_demanda, sem mudar a demanda", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 51);
  cadastrarProjetoLoja(banco);
  const inserir = banco.prepare(
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
       criada_por_sessao, enviada, branch, situacao) VALUES (?, 'loja', 't', 'problema', 'd', ?, ?, 'f', 's', 1, ?, 'enviado')`,
  );
  const gravadas = EstadoDemanda.options.map((estado, posicao) => ({
    demanda_id: `I-${String(EstadoDemanda.options.length - posicao)}`,
    estado,
    estado_alterado_em: `2026-01-${String(posicao + 10)}T00:00:00.000Z`,
    branch: `fabriquinha/I-${String(EstadoDemanda.options.length - posicao)}`,
  }));
  for (const { demanda_id, estado, estado_alterado_em, branch } of gravadas)
    inserir.run(demanda_id, estado, estado_alterado_em, branch);
  const demandasAntes = linhas(banco, "demanda");

  migrarBancoDaFabriquinha(banco, 52);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, 52);
  assert.deepEqual(linhas(banco, "processo_demanda"), gravadas);
  assert.deepEqual(linhas(banco, "demanda"), demandasAntes);
  assert.deepEqual(
    MIGRACOES_DO_CICLO_DE_VIDA.migracoes.map(({ versao }) => versao),
    [52, 66, 71, 73, 74, 75],
  );
  banco.close();
});

const bancoComSkills = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 75);
  return banco;
};

test("a 66 cria as tabelas do catálogo de skills", () => {
  const banco = bancoComSkills();
  const tabelas = banco
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'skill%' OR name = 'versao_skill_conteudo'",
    )
    .all()
    .map(({ name }) => name)
    .sort();
  assert.deepEqual(tabelas, [
    "skill",
    "skill_ajuste_projeto",
    "skill_execucao",
    "skill_padrao_etapa",
    "versao_skill_conteudo",
  ]);
  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, 75);
  banco.close();
});

test("a 66 aceita uma skill de cada origem e recusa origem e combinações inválidas", () => {
  const banco = bancoComSkills();
  const inserir = banco.prepare(
    "INSERT INTO skill (nome, origem, url, ref, caminho, commit_congelado) VALUES (?, ?, ?, ?, ?, ?)",
  );
  inserir.run("artefato-plano", "embutida", null, null, null, null);
  inserir.run("revisao-sql", "git", "git@host:r.git", "main", "skills/revisao-sql", null);
  inserir.run("estilo-da-casa", "pasta", null, null, "/skills/estilo", null);
  inserir.run("checklist-pr", "conteudo", null, null, null, null);
  assert.throws(() => inserir.run("a", "ftp", null, null, null, null), /CHECK/);
  assert.throws(() => inserir.run("b", "git", null, "main", "x", null), /CHECK/);
  assert.throws(() => inserir.run("c", "pasta", null, null, null, null), /CHECK/);
  assert.throws(() => inserir.run("d", "pasta", "u", null, "/x", null), /CHECK/);
  assert.throws(() => inserir.run("e", "conteudo", null, null, "/x", null), /CHECK/);
  assert.throws(() => inserir.run("revisao-sql", "conteudo", null, null, null, null), /UNIQUE|PRIMARY/);
  banco.close();
});

test("a 66 recusa versão de conteúdo e SHA-256 inválidos", () => {
  const banco = bancoComSkills();
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('checklist-pr', 'conteudo')");
  const inserir = banco.prepare(
    "INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em) VALUES (?, ?, ?, ?, '2026-01-01T00:00:00.000Z')",
  );
  inserir.run("checklist-pr", 1, "SKILL.md", "a".repeat(64));
  assert.throws(() => inserir.run("checklist-pr", 0, "SKILL.md", "a".repeat(64)), /CHECK/);
  assert.throws(() => inserir.run("checklist-pr", 2, "SKILL.md", "curto"), /CHECK/);
  assert.throws(() => inserir.run("checklist-pr", 2, "SKILL.md", "Z".repeat(64)), /CHECK/);
  assert.throws(() => inserir.run("checklist-pr", 1, "outro", "b".repeat(64)), /UNIQUE|PRIMARY/);
  assert.throws(() => inserir.run("inexistente", 1, "SKILL.md", "a".repeat(64)), /FOREIGN/);
  banco.close();
});

test("a 66 recusa etapa e ação inválidas nas atribuições e versão vazia no registro da execução", () => {
  const banco = bancoComSkills();
  cadastrarProjetoLoja(banco);
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('checklist-pr', 'conteudo')");
  banco.exec("INSERT INTO skill_padrao_etapa (etapa, skill_nome) VALUES ('implementar', 'checklist-pr')");
  assert.throws(() => {
    banco.exec("INSERT INTO skill_padrao_etapa (etapa, skill_nome) VALUES ('inexistente', 'checklist-pr')");
  }, /CHECK/);
  banco.exec(
    "INSERT INTO skill_ajuste_projeto (projeto, etapa, skill_nome, acao) VALUES ('loja', 'implementar', 'checklist-pr', 'retira')",
  );
  assert.throws(() => {
    banco.exec(
      "INSERT INTO skill_ajuste_projeto (projeto, etapa, skill_nome, acao) VALUES ('loja', 'planejar', 'checklist-pr', 'troca')",
    );
  }, /CHECK/);
  assert.throws(() => {
    banco.exec(
      "INSERT INTO skill_execucao (execucao_id, skill_nome, origem, versao) VALUES ('E-1', 'checklist-pr', 'conteudo', '')",
    );
  }, /CHECK/);
  banco.close();
});

test("a 75 dá às versões de conteúdo já salvas o instante da migração e exige a data nas novas", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 66);
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('checklist-pr', 'conteudo')");
  banco.exec(
    `INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256)
       VALUES ('checklist-pr', 1, 'SKILL.md', '${"a".repeat(64)}')`,
  );
  const antes = Date.now();

  migrarBancoDaFabriquinha(banco, 75);

  const { salva_em } = banco.prepare("SELECT salva_em FROM versao_skill_conteudo").get() as { salva_em: string };
  assert.match(salva_em, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.ok(Date.parse(salva_em) >= antes - 1000);
  banco.close();
});

test("a 74 cria faxina_demanda e recusa passo repetido na mesma demanda, passo vazio e demanda inexistente", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 74);
  cadastrarProjetoLoja(banco);
  banco.exec(
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, criada_por_ferramenta, criada_por_sessao, enviada, situacao)
       VALUES ('I-1', 'loja', 't', 'problema', 'd', 'f', 's', 1, 'enviado'), ('I-2', 'loja', 't', 'problema', 'd', 'f', 's', 1, 'enviado')`,
  );
  const inserir = banco.prepare("INSERT INTO faxina_demanda (demanda_id, passo, feito_em) VALUES (?, ?, ?)");
  inserir.run("I-1", "apagar_saida", "2026-12-12T00:00:00.000Z");
  inserir.run("I-1", "outro_passo", "2026-12-12T00:00:00.000Z");
  inserir.run("I-2", "apagar_saida", "2026-12-12T00:00:00.000Z");
  assert.throws(() => inserir.run("I-1", "apagar_saida", "2026-12-13T00:00:00.000Z"), /UNIQUE|PRIMARY/);
  assert.throws(() => inserir.run("I-1", "", "2026-12-12T00:00:00.000Z"), /CHECK/);
  assert.throws(() => inserir.run("I-9", "apagar_saida", "2026-12-12T00:00:00.000Z"), /FOREIGN/);
  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, 74);
  banco.close();
});
