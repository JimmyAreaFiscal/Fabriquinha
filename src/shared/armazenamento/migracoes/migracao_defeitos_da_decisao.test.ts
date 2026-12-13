/**
 * A migração 73 sobre um banco na versão 72: as decisões que existem ficam sem defeitos e sem conferência, sem perder
 * linha, e as duas colunas só aceitam JSON.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { VERSAO_DOS_DEFEITOS_DA_DECISAO } from "./migracoes_do_ciclo_de_vida.ts";

const EM = "2026-01-01T00:00:00.000Z";

const decisoes = (banco: DatabaseSync): Record<string, unknown>[] =>
  banco
    .prepare("SELECT * FROM decisao_ticket ORDER BY rowid")
    .all()
    .map((linha) => ({ ...linha }));

function bancoNaVersaoAnterior(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_DEFEITOS_DA_DECISAO - 1);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('loja', '/r1', 'main', 'github', 'k1');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'T', 'funcionalidade', 'D', 'revisar_demanda', '${EM}', 'claude', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) VALUES ('I-1', 'revisar_demanda', '${EM}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, criado_por_tipo)
      VALUES ('I-1', 1, 'revisar_demanda', 'concluido', '${EM}', 'fabriquinha');
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, motivo, por_tipo, em)
      VALUES ('I-1', 1, 1, 'gate_revisao_demanda', 'reprovado', 'falta', 'auditor', '${EM}');
  `);
  return banco;
}

test("a 73 acrescenta defeitos e conferência sem perder linha, nulos nas decisões que existem", () => {
  const banco = bancoNaVersaoAnterior();
  const antes = decisoes(banco);

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_DEFEITOS_DA_DECISAO);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DOS_DEFEITOS_DA_DECISAO);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(
    decisoes(banco),
    antes.map((linha) => ({ ...linha, defeitos: null, conferencia: null })),
  );
  banco.close();
});

test("as colunas de defeitos e de conferência recusam o que não é JSON", () => {
  const banco = bancoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_DEFEITOS_DA_DECISAO);
  const gravar = (coluna: "defeitos" | "conferencia", valor: string) => {
    banco.prepare(`UPDATE decisao_ticket SET ${coluna} = ? WHERE decisao_id = 1`).run(valor);
  };

  gravar("defeitos", "[]");
  gravar("conferencia", "[]");
  assert.throws(() => {
    gravar("defeitos", "{");
  }, /CHECK/);
  assert.throws(() => {
    gravar("conferencia", "{");
  }, /CHECK/);
  banco.close();
});
