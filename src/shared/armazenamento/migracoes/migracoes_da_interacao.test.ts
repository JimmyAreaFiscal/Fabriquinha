import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import {
  VERSAO_DOS_EVENTOS_DE_ARTEFATO,
  VERSAO_DOS_EVENTOS_DE_INTERACAO,
  VERSAO_DOS_EVENTOS_DE_VISITA,
} from "./migracoes_da_interacao.ts";

const T = "2026-12-01T10:00:00.000Z";

const inserirEvento = (banco: DatabaseSync, tipo: string, dados: string, projeto = "loja") =>
  banco
    .prepare("INSERT INTO eventos_de_interacao (tipo, dados, projeto, demanda, instante) VALUES (?, ?, ?, 'I-1', ?)")
    .run(tipo, dados, projeto, T);

test("a migração cria a tabela de eventos vazia sem mexer no que o banco já tinha", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_EVENTOS_DE_INTERACAO - 1);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja')`);

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_EVENTOS_DE_INTERACAO);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DOS_EVENTOS_DE_INTERACAO);
  assert.deepEqual(banco.prepare("SELECT * FROM eventos_de_interacao").all(), []);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM projeto").get()?.n, 1);
  banco.close();
});

test("a tabela recusa tipo desconhecido, dados que não são JSON ou projeto vazio", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);

  inserirEvento(banco, "mensagem_livre", "{}");
  assert.throws(() => inserirEvento(banco, "clique", "{}"), /CHECK/);
  assert.throws(() => inserirEvento(banco, "mensagem_livre", "não é json"), /CHECK/);
  assert.throws(() => inserirEvento(banco, "mensagem_livre", "{}", ""), /CHECK/);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM eventos_de_interacao").get()?.n, 1);
  banco.close();
});

test("a migração dos eventos de artefato mantém os eventos que já existem e passa a aceitar a abertura e o fim", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_EVENTOS_DE_ARTEFATO - 1);
  inserirEvento(banco, "mensagem_livre", "{}");
  assert.throws(() => inserirEvento(banco, "abertura_de_artefato", "{}"), /CHECK/);

  migrarBancoDaFabriquinha(banco);

  inserirEvento(banco, "abertura_de_artefato", "{}");
  inserirEvento(banco, "fim_de_artefato", "{}");
  assert.deepEqual(
    banco
      .prepare("SELECT tipo FROM eventos_de_interacao ORDER BY id")
      .all()
      .map(({ tipo }) => tipo),
    ["mensagem_livre", "abertura_de_artefato", "fim_de_artefato"],
  );
  assert.equal(banco.prepare("SELECT count(*) AS n FROM pragma_index_list('eventos_de_interacao')").get()?.n, 1);
  banco.close();
});

test("a migração dos eventos de visita mantém os eventos que já existem e aceita a visita sem projeto nem demanda", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_EVENTOS_DE_VISITA - 1);
  inserirEvento(banco, "fim_de_artefato", "{}");
  assert.throws(() => inserirEvento(banco, "visita_de_tela", "{}"), /CHECK/);

  migrarBancoDaFabriquinha(banco);

  const inserirVisitaGlobal = (projeto: string | null) =>
    banco
      .prepare(
        "INSERT INTO eventos_de_interacao (tipo, dados, projeto, demanda, instante) VALUES (?, '{}', ?, NULL, ?)",
      )
      .run("visita_de_tela", projeto, T);
  inserirVisitaGlobal(null);
  assert.throws(() => inserirVisitaGlobal(""), /CHECK/);
  assert.deepEqual(
    banco
      .prepare("SELECT tipo, projeto FROM eventos_de_interacao ORDER BY id")
      .all()
      .map(({ tipo, projeto }) => [tipo, projeto]),
    [
      ["fim_de_artefato", "loja"],
      ["visita_de_tela", null],
    ],
  );
  assert.equal(banco.prepare("SELECT count(*) AS n FROM pragma_index_list('eventos_de_interacao')").get()?.n, 1);
  banco.close();
});
