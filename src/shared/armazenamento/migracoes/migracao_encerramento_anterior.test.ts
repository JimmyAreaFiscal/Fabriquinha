/**
 * A migração 93 sobre um banco na versão 92: as demandas que existem ficam sem encerramento anterior, sem perder linha, e
 * a tabela recusa o encerramento repetido, sem demanda, com número, PR, estado ou SHA inválidos.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { VERSAO_DO_ENCERRAMENTO_ANTERIOR } from "./migracoes_do_ciclo_de_vida.ts";

const EM = "2026-01-01T00:00:00.000Z";

function bancoNaVersaoAnterior(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_ENCERRAMENTO_ANTERIOR - 1);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('loja', '/r1', 'main', 'github', 'k1');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'T', 'funcionalidade', 'D', 'concluida', '${EM}', 'claude', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) VALUES ('I-1', 'concluida', '${EM}', 'fabriquinha/I-1');
  `);
  return banco;
}

const inserir = (banco: DatabaseSync, trocas: Record<string, string> = {}): void => {
  const campos = {
    demanda_id: "'I-1'",
    numero: "1",
    base: "'main'",
    integracao_sha: "'abc123'",
    pr_numero: "7",
    pr_url: "'https://h/pr/7'",
    pr_head: "'s1'",
    pr_estado: "'integrado'",
    pr_atualizado_em: `'${EM}'`,
    ...trocas,
  };
  banco.exec(
    `INSERT INTO encerramento_anterior_demanda (${Object.keys(campos).join(", ")}) VALUES (${Object.values(campos).join(", ")})`,
  );
};

test("a 93 cria encerramento_anterior_demanda vazia sem perder as demandas que existem", () => {
  const banco = bancoNaVersaoAnterior();
  const antes = banco.prepare("SELECT * FROM processo_demanda").all();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_ENCERRAMENTO_ANTERIOR);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DO_ENCERRAMENTO_ANTERIOR);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(banco.prepare("SELECT * FROM processo_demanda").all(), antes);
  assert.deepEqual(banco.prepare("SELECT * FROM encerramento_anterior_demanda").all(), []);
  banco.close();
});

test("o encerramento anterior grava um por número e recusa repetido, sem demanda e com valor inválido", () => {
  const banco = bancoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DO_ENCERRAMENTO_ANTERIOR);

  inserir(banco);
  inserir(banco, { numero: "2", pr_numero: "8", pr_estado: "'aberto'" });
  inserir(banco, { numero: "3", pr_numero: "9", pr_estado: "'fechado'" });
  assert.equal(banco.prepare("SELECT count(*) AS n FROM encerramento_anterior_demanda").get()?.n, 3);

  const recusas: [Record<string, string>, RegExp][] = [
    [{ numero: "1" }, /UNIQUE|PRIMARY/],
    [{ numero: "0" }, /CHECK/],
    [{ numero: "'a'" }, /CHECK/],
    [{ numero: "20", base: "''" }, /CHECK/],
    [{ numero: "20", integracao_sha: "''" }, /CHECK/],
    [{ numero: "20", pr_numero: "0" }, /CHECK/],
    [{ numero: "20", pr_url: "''" }, /CHECK/],
    [{ numero: "20", pr_head: "''" }, /CHECK/],
    [{ numero: "20", pr_estado: "'outro'" }, /CHECK/],
    [{ numero: "20", pr_atualizado_em: "''" }, /CHECK/],
    [{ numero: "20", demanda_id: "'I-9'" }, /FOREIGN KEY/],
  ];
  for (const [troca, erro] of recusas) {
    assert.throws(() => {
      inserir(banco, troca);
    }, erro);
  }
  banco.close();
});
