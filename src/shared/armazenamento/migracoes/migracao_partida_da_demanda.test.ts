/**
 * A migração 68 sobre um banco na versão 67: as demandas que existem ficam sem partida, sem perder linha, e a partida
 * grava a branch e o commit juntos.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { VERSAO_DA_PARTIDA_DA_DEMANDA } from "./migracoes_do_ciclo_de_vida.ts";

const EM = "2026-01-01T00:00:00.000Z";

const linhas = (banco: DatabaseSync): Record<string, unknown>[] =>
  banco
    .prepare("SELECT * FROM processo_demanda ORDER BY rowid")
    .all()
    .map((linha) => ({ ...linha }));

function bancoNaVersaoAnterior(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_PARTIDA_DA_DEMANDA - 1);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('loja', '/r1', 'main', 'github', 'k1');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'T', 'funcionalidade', 'D', 'em_execucao', '${EM}', 'claude', 's', 1, 'fabriquinha/I-1'),
             ('I-2', 'loja', 'T', 'funcionalidade', 'D', 'em_execucao', '${EM}', 'claude', 's', 1, 'fabriquinha/I-2');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) VALUES
      ('I-1', 'em_execucao', '${EM}', 'fabriquinha/I-1'),
      ('I-2', 'em_execucao', '${EM}', 'fabriquinha/I-2');
  `);
  return banco;
}

test("a 68 acrescenta a partida sem perder linha, nula nas demandas que existem", () => {
  const banco = bancoNaVersaoAnterior();
  const antes = linhas(banco);

  migrarBancoDaFabriquinha(banco, VERSAO_DA_PARTIDA_DA_DEMANDA);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DA_PARTIDA_DA_DEMANDA);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(
    linhas(banco),
    antes.map((linha) => ({ ...linha, partida_branch: null, partida_commit: null })),
  );
  banco.close();
});

test("a partida grava a branch e o commit juntos e recusa a metade e o vazio", () => {
  const banco = bancoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DA_PARTIDA_DA_DEMANDA);
  const gravar = (branch: string | null, commit: string | null) => {
    banco
      .prepare("UPDATE processo_demanda SET partida_branch = ?, partida_commit = ? WHERE demanda_id = 'I-2'")
      .run(branch, commit);
  };

  gravar("fabriquinha/I-1", "a".repeat(40));
  assert.deepEqual(linhas(banco)[1], {
    demanda_id: "I-2",
    estado: "em_execucao",
    estado_alterado_em: EM,
    branch: "fabriquinha/I-2",
    partida_branch: "fabriquinha/I-1",
    partida_commit: "a".repeat(40),
  });
  assert.throws(() => {
    gravar("fabriquinha/I-1", null);
  }, /partida da demanda/);
  assert.throws(() => {
    gravar("", "a".repeat(40));
  }, /CHECK/);
  assert.throws(() => {
    banco.exec(
      `INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch, partida_commit)
       VALUES ('I-1', 'em_execucao', '${EM}', 'fabriquinha/I-1', 'abc')`,
    );
  }, /partida da demanda|UNIQUE|constraint/i);
  gravar(null, null);
  assert.equal(linhas(banco)[1]?.partida_branch, null);
  banco.close();
});
