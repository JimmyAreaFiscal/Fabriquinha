/**
 * A migração 91 sobre um banco na versão 90: os projetos e as etapas que existem ficam sem modelo e sem perder linha, e as
 * colunas novas aceitam o par ou nulo, mas não texto vazio.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";

const VERSAO_DO_MODELO_DA_ETAPA = 91;

function bancoComProjetoNaVersaoAnterior(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_MODELO_DA_ETAPA - 1);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('loja', '/r1', 'main', 'github', 'k1');
    INSERT INTO configuracao_etapa_projeto (projeto, etapa, persona_id, effort) VALUES ('loja', 'implementar', 4, 'high');
  `);
  return banco;
}

test("a migração 91 deixa sem modelo os projetos e as etapas que já existem", () => {
  const banco = bancoComProjetoNaVersaoAnterior();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_MODELO_DA_ETAPA);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DO_MODELO_DA_ETAPA);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(
    { ...banco.prepare("SELECT * FROM configuracao_etapa_projeto").get() },
    { projeto: "loja", etapa: "implementar", persona_id: 4, effort: "high", modelo_provedor: null, modelo_nome: null },
  );
  assert.deepEqual(
    {
      ...banco
        .prepare(
          "SELECT modelo_provedor_auditor_automatico AS provedor, modelo_nome_auditor_automatico AS nome FROM projeto",
        )
        .get(),
    },
    { provedor: null, nome: null },
  );
});

test("as colunas do modelo aceitam o par e recusam texto vazio", () => {
  const banco = bancoComProjetoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DO_MODELO_DA_ETAPA);

  banco.exec(
    "UPDATE configuracao_etapa_projeto SET modelo_provedor = 'claude-bridge', modelo_nome = 'claude-opus-5-5'",
  );
  banco.exec(
    "UPDATE projeto SET modelo_provedor_auditor_automatico = 'claude-bridge', modelo_nome_auditor_automatico = 'claude-opus-5-5'",
  );

  assert.throws(() => {
    banco.exec("UPDATE configuracao_etapa_projeto SET modelo_nome = ''");
  }, /CHECK/);
  assert.throws(() => {
    banco.exec("UPDATE projeto SET modelo_provedor_auditor_automatico = ''");
  }, /CHECK/);
});
