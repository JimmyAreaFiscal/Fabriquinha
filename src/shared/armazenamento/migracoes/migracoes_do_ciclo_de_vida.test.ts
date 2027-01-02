/**
 * A migração 52 sobre um banco na versão 51 com demandas em todos os estados: o estado do desenvolvimento de cada uma
 * passa à tabela do Processo, na ordem das linhas, sem que nenhuma linha antiga se perca ou mude. A 66 cria as tabelas
 * do catálogo de skills e recusa origem e versão inválidas. A 75 dá a data de gravação às versões de conteúdo. A 74 cria `faxina_demanda`, de chave (demanda, passo). A 79 semeia as skills de método de partida. A 84 semeia as skills da equipe e as atribui ao padrão global.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { cadastrarProjetoLoja } from "../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { EstadoDemanda } from "../../../modulos/ciclo_de_vida/publico.ts";
import {
  MIGRACOES_DO_CICLO_DE_VIDA,
  VERSAO_DAS_ACOES_EXTERNAS,
  VERSAO_DOS_COMENTARIOS_DA_RODADA,
  VERSAO_DOS_COMENTARIOS_DO_PR,
} from "./migracoes_do_ciclo_de_vida.ts";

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
    [52, 66, 71, 73, 74, 75, 79, 84, 92, 94, 95, 96, 102, 105],
  );
  banco.close();
});

test("a 96 preserva os comentários gravados e passa a exigir ou o problema, ou a rodada e o ticket", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_COMENTARIOS_DA_RODADA - 1);
  cadastrarProjetoLoja(banco);
  banco.exec(`
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch, situacao)
      VALUES ('I-1', 'loja', 't', 'problema', 'd', 'planejar', '2026-01-01T00:00:00.000Z', 'f', 's', 1, 'b', 'enviado');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 4, 'revisar_demanda', 'aberto', '2026-01-01T00:00:00.000Z');
    INSERT INTO problema_demanda (demanda_id, numero, origem, passo, descricao, registrado_em, ticket_id)
      VALUES ('I-1', 1, 'fabriquinha', 'check_final', 'd', '2026-01-01T00:00:00.000Z', 4);
  `);
  const inserirDoPRFinal = banco.prepare(
    `INSERT INTO comentario_do_pr (demanda_id, pr, thread, autor, texto, arquivo, linha, url, problema, resposta,
       desfecho, indicacao, estado) VALUES ('I-1', 7, ?, 'rev', 'texto', 'a.py', 3, 'u', 1, 'r', 'corrigido', 'i', 'aceita')`,
  );
  inserirDoPRFinal.run("t2");
  inserirDoPRFinal.run("t1");
  const antes = linhas(banco, "comentario_do_pr") as object[];

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_COMENTARIOS_DA_RODADA);

  assert.deepEqual(
    linhas(banco, "comentario_do_pr"),
    antes.map((linha) => ({ ...linha, rodada_id: null, ticket_id: null, ticket_da_reprovacao_id: null })),
  );
  const inserir = (problema: number | null, rodada_id: number | null, ticket_id: number | null) =>
    banco
      .prepare(
        `INSERT INTO comentario_do_pr (demanda_id, pr, thread, autor, texto, url, problema, rodada_id, ticket_id, estado)
         VALUES ('I-1', 8, ?, 'rev', 'texto', 'u', ?, ?, ?, 'aberto')`,
      )
      .run(JSON.stringify([problema, rodada_id, ticket_id]), problema, rodada_id, ticket_id);
  inserir(null, 2, 9);
  for (const [problema, rodada_id, ticket_id] of [
    [null, null, null],
    [null, 2, null],
    [null, null, 9],
    [1, 2, 9],
    [1, 2, null],
    [1, null, 9],
  ] as const) {
    assert.throws(() => inserir(problema, rodada_id, ticket_id), /CHECK/);
  }
  banco.close();
});

test("a 102 preserva as decisões gravadas, sem origem, e cria acao_externa_demanda vazia", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DAS_ACOES_EXTERNAS - 1);
  cadastrarProjetoLoja(banco);
  banco.exec(`
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch, situacao)
      VALUES ('I-1', 'loja', 't', 'problema', 'd', 'planejar', '2026-01-01T00:00:00.000Z', 'f', 's', 1, 'b', 'enviado');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'planejar', 'aberto', '2026-01-01T00:00:00.000Z');
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, nota, motivo, em)
      VALUES ('I-1', 1, 1, 'gate_planejamento', 'reprovado', 'auditor', 3, 'falta teste', '2026-01-01T00:00:00.000Z');
  `);
  const antes = linhas(banco, "decisao_ticket") as object[];

  migrarBancoDaFabriquinha(banco, VERSAO_DAS_ACOES_EXTERNAS);

  assert.deepEqual(
    linhas(banco, "decisao_ticket"),
    antes.map((linha) => ({ ...linha, por_ferramenta: null, por_sessao: null })),
  );
  assert.deepEqual(linhas(banco, "acao_externa_demanda"), []);
  banco.close();
});

test("a 95 cria comentario_do_pr num banco com demandas, sem mudá-las", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_COMENTARIOS_DO_PR - 1);
  cadastrarProjetoLoja(banco);
  banco.exec(
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
       criada_por_sessao, enviada, branch, situacao)
       VALUES ('I-1', 'loja', 't', 'problema', 'd', 'planejar', '2026-01-01T00:00:00.000Z', 'f', 's', 1, 'b', 'enviado')`,
  );
  const demandasAntes = linhas(banco, "demanda");

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_COMENTARIOS_DO_PR);

  assert.deepEqual(linhas(banco, "comentario_do_pr"), []);
  assert.deepEqual(linhas(banco, "demanda"), demandasAntes);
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

const ETAPAS_DAS_SKILLS_DE_PARTIDA = {
  "metodo-planejar": "planejar",
  "metodo-implementar": "implementar",
  "metodo-revisar-rodada": "revisar_rodada",
  "metodo-encerrar-rodada": "encerrar_rodada",
  "metodo-ajustar-resultado": "ajustar_resultado",
  "metodo-revisar-demanda": "revisar_demanda",
  "metodo-resolver-conflito": "resolver_conflito",
};

const bancoNaVersao = (versao: number): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, versao);
  return banco;
};

const consultar = (banco: DatabaseSync, consulta: string): unknown[] =>
  banco
    .prepare(consulta)
    .all()
    .map((linha) => ({ ...linha }));

const padraoGlobal = (banco: DatabaseSync): unknown[] =>
  consultar(banco, "SELECT etapa, skill_nome FROM skill_padrao_etapa ORDER BY skill_nome");

test("a 79 semeia as sete skills de método como conteúdo na versão 1, cada uma no padrão global da sua etapa", () => {
  const banco = bancoNaVersao(78);

  migrarBancoDaFabriquinha(banco, 79);

  assert.deepEqual(
    consultar(banco, "SELECT nome, origem FROM skill ORDER BY nome"),
    Object.keys(ETAPAS_DAS_SKILLS_DE_PARTIDA)
      .sort()
      .map((nome) => ({ nome, origem: "conteudo" })),
  );
  assert.deepEqual(
    padraoGlobal(banco),
    Object.entries(ETAPAS_DAS_SKILLS_DE_PARTIDA)
      .map(([skill_nome, etapa]) => ({ etapa, skill_nome }))
      .sort((a, b) => a.skill_nome.localeCompare(b.skill_nome)),
  );
  const versoes = banco.prepare("SELECT skill_nome, versao, conteudo FROM versao_skill_conteudo").all();
  assert.equal(versoes.length, 7);
  for (const { skill_nome, versao, conteudo } of versoes) {
    assert.equal(versao, 1);
    assert.match(String(conteudo), new RegExp(`^---\\nname: ${String(skill_nome)}\\n`));
  }
  banco.close();
});

test("a 79 não volta a rodar: a skill retirada do padrão global continua fora depois de reabrir o banco", () => {
  const banco = bancoNaVersao(78);
  migrarBancoDaFabriquinha(banco, 79);
  banco.exec("DELETE FROM skill_padrao_etapa WHERE skill_nome = 'metodo-planejar'");

  migrarBancoDaFabriquinha(banco, 79);

  assert.equal(banco.prepare("SELECT 1 FROM skill_padrao_etapa WHERE skill_nome = 'metodo-planejar'").get(), undefined);
  assert.equal(banco.prepare("SELECT COUNT(*) AS total FROM skill").get()?.total, 7);
  banco.close();
});

test("a 79 preserva a skill de mesmo nome que o operador já criou, sem versão nova nem entrada no padrão global", () => {
  const banco = bancoNaVersao(78);
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('metodo-implementar', 'conteudo')");
  banco.exec(
    `INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em)
       VALUES ('metodo-implementar', 1, 'conteúdo do operador', '${"a".repeat(64)}', '2026-01-01T00:00:00.000Z')`,
  );

  migrarBancoDaFabriquinha(banco, 79);

  assert.deepEqual(
    consultar(banco, "SELECT versao, conteudo FROM versao_skill_conteudo WHERE skill_nome = 'metodo-implementar'"),
    [{ versao: 1, conteudo: "conteúdo do operador" }],
  );
  assert.equal(
    banco.prepare("SELECT 1 FROM skill_padrao_etapa WHERE skill_nome = 'metodo-implementar'").get(),
    undefined,
  );
  assert.equal(banco.prepare("SELECT COUNT(*) AS total FROM skill").get()?.total, 7);
  banco.close();
});

const ETAPAS_COM_AS_SKILLS_DA_EQUIPE: Record<string, string[]> = {
  tdd: ["ajustar_resultado", "implementar"],
  "diagnosticar-bug": ["ajustar_resultado", "implementar"],
  "simplificar-o-diff": ["ajustar_resultado", "implementar"],
  "verificar-antes-de-concluir": ["ajustar_resultado", "implementar", "resolver_conflito"],
  "resolver-conflito": ["resolver_conflito"],
  "revisar-rodada": ["revisar_rodada"],
  "revisar-demanda": ["revisar_demanda"],
};

const PADRAO_GLOBAL_COM_A_EQUIPE = [
  ...Object.entries(ETAPAS_DAS_SKILLS_DE_PARTIDA)
    .filter(([nome]) => nome !== "metodo-revisar-rodada" && nome !== "metodo-revisar-demanda")
    .map(([skill_nome, etapa]) => ({ etapa, skill_nome })),
  ...Object.entries(ETAPAS_COM_AS_SKILLS_DA_EQUIPE).flatMap(([skill_nome, etapas]) =>
    etapas.map((etapa) => ({ etapa, skill_nome })),
  ),
].sort((a, b) => a.skill_nome.localeCompare(b.skill_nome) || a.etapa.localeCompare(b.etapa));

const padraoGlobalOrdenado = (banco: DatabaseSync): unknown[] =>
  consultar(banco, "SELECT etapa, skill_nome FROM skill_padrao_etapa ORDER BY skill_nome, etapa");

test("a 84 num banco novo instala as sete skills da equipe como conteúdo na versão 1 e fecha o padrão global", () => {
  const banco = bancoNaVersao(0);

  migrarBancoDaFabriquinha(banco);

  const instaladas = consultar(banco, "SELECT nome, origem FROM skill ORDER BY nome");
  for (const nome of Object.keys(ETAPAS_COM_AS_SKILLS_DA_EQUIPE)) {
    assert.ok(
      instaladas.some((skill) => JSON.stringify(skill) === JSON.stringify({ nome, origem: "conteudo" })),
      nome,
    );
    const versoes = consultar(banco, `SELECT versao, conteudo FROM versao_skill_conteudo WHERE skill_nome = '${nome}'`);
    assert.equal(versoes.length, 1);
    assert.equal((versoes[0] as { versao: number }).versao, 1);
    assert.match((versoes[0] as { conteudo: string }).conteudo, new RegExp(`^---\\nname: ${nome}\\n`));
  }
  assert.equal(instaladas.length, 14);
  assert.deepEqual(padraoGlobalOrdenado(banco), PADRAO_GLOBAL_COM_A_EQUIPE);
  banco.close();
});

test("a 84 num banco anterior chega ao mesmo padrão global e mantém as metodo-revisar instaladas, fora do padrão", () => {
  const banco = bancoNaVersao(83);

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(padraoGlobalOrdenado(banco), PADRAO_GLOBAL_COM_A_EQUIPE);
  assert.deepEqual(
    consultar(
      banco,
      "SELECT nome FROM skill WHERE nome IN ('metodo-revisar-rodada','metodo-revisar-demanda') ORDER BY nome",
    ),
    [{ nome: "metodo-revisar-demanda" }, { nome: "metodo-revisar-rodada" }],
  );
  banco.close();
});

test("a 84 preserva a tdd que o operador já criou e não a atribui; as outras seis entram", () => {
  const banco = bancoNaVersao(83);
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('tdd', 'conteudo')");
  banco.exec(
    `INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em)
       VALUES ('tdd', 1, 'conteúdo do operador', '${"a".repeat(64)}', '2026-01-01T00:00:00.000Z')`,
  );

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(consultar(banco, "SELECT versao, conteudo FROM versao_skill_conteudo WHERE skill_nome = 'tdd'"), [
    { versao: 1, conteudo: "conteúdo do operador" },
  ]);
  assert.deepEqual(
    padraoGlobalOrdenado(banco),
    PADRAO_GLOBAL_COM_A_EQUIPE.filter(({ skill_nome }) => skill_nome !== "tdd"),
  );
  assert.equal(banco.prepare("SELECT COUNT(*) AS total FROM skill").get()?.total, 14);
  banco.close();
});

test("a 84 mantém no padrão a metodo-revisar-rodada quando a revisar-rodada já existia, para a etapa não ficar sem método", () => {
  const banco = bancoNaVersao(83);
  banco.exec("INSERT INTO skill (nome, origem) VALUES ('revisar-rodada', 'conteudo')");

  migrarBancoDaFabriquinha(banco);

  assert.equal(
    banco.prepare("SELECT 1 FROM skill_padrao_etapa WHERE skill_nome = 'metodo-revisar-rodada'").get() !== undefined,
    true,
  );
  assert.equal(
    banco.prepare("SELECT 1 FROM skill_padrao_etapa WHERE skill_nome = 'metodo-revisar-demanda'").get(),
    undefined,
  );
  banco.close();
});

test("a 84 não volta a rodar: a tdd retirada do padrão de implementar continua fora depois de reabrir o banco", () => {
  const banco = bancoNaVersao(83);
  migrarBancoDaFabriquinha(banco);
  banco.exec("DELETE FROM skill_padrao_etapa WHERE skill_nome = 'tdd' AND etapa = 'implementar'");

  migrarBancoDaFabriquinha(banco);

  assert.equal(
    banco.prepare("SELECT 1 FROM skill_padrao_etapa WHERE skill_nome = 'tdd' AND etapa = 'implementar'").get(),
    undefined,
  );
  assert.equal(banco.prepare("SELECT COUNT(*) AS total FROM skill").get()?.total, 14);
  banco.close();
});
