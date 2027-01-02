/**
 * A migração 92 sobre um banco na versão 91: as demandas que existem ficam sem problema, sem perder linha, e a tabela
 * recusa o problema repetido, sem ticket, de origem ou passo fora do conjunto e sem descrição.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { VERSAO_DO_PROBLEMA_DA_DEMANDA, VERSAO_DOS_TIPOS_DO_PROBLEMA } from "./migracoes_do_ciclo_de_vida.ts";
import {
  LIMITE_DE_REABERTURAS_AUTOMATICAS,
  problemasEmLote,
  reaberturasAutomaticasSeguidas,
} from "../../../modulos/ciclo_de_vida/processo/publico.ts";

const EM = "2026-01-01T00:00:00.000Z";

function bancoNaVersaoAnterior(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_PROBLEMA_DA_DEMANDA - 1);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('loja', '/r1', 'main', 'github', 'k1');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'T', 'funcionalidade', 'D', 'encerrar_demanda', '${EM}', 'claude', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) VALUES ('I-1', 'encerrar_demanda', '${EM}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES ('I-1', 1, 'revisar_demanda', 'aberto', '${EM}');
  `);
  return banco;
}

const inserir = (banco: DatabaseSync, trocas: Record<string, string> = {}): void => {
  const campos = {
    demanda_id: "'I-1'",
    numero: "1",
    origem: "'auditor'",
    passo: "'manual'",
    descricao: "'o deploy quebra'",
    registrado_em: `'${EM}'`,
    ticket_id: "1",
    ...trocas,
  };
  banco.exec(
    `INSERT INTO problema_demanda (${Object.keys(campos).join(", ")}) VALUES (${Object.values(campos).join(", ")})`,
  );
};

test("a 92 cria problema_demanda vazia sem perder as demandas que existem", () => {
  const banco = bancoNaVersaoAnterior();
  const antes = banco.prepare("SELECT * FROM processo_demanda").all();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_PROBLEMA_DA_DEMANDA);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DO_PROBLEMA_DA_DEMANDA);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.deepEqual(banco.prepare("SELECT * FROM processo_demanda").all(), antes);
  assert.deepEqual(banco.prepare("SELECT * FROM problema_demanda").all(), []);
  banco.close();
});

test("a 106 preserva o problema antigo, sem os checks e os comentários, e ele conta nos dois tipos", () => {
  const banco = bancoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_TIPOS_DO_PROBLEMA - 1);
  inserir(banco, { origem: "'fabriquinha'" });
  inserir(banco, { numero: "2", origem: "'fabriquinha'" });
  const antes = banco.prepare("SELECT * FROM problema_demanda").all();

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_TIPOS_DO_PROBLEMA);

  assert.deepEqual(
    banco
      .prepare("SELECT * FROM problema_demanda")
      .all()
      .map((linha) => ({ ...linha })),
    antes.map((linha) => ({ ...linha, checks_falhos: null, comentarios_abertos: null })),
  );
  const problemas = problemasEmLote(banco, { demandas: ["I-1"] });
  for (const tipo of ["check", "comentario"] as const) {
    assert.equal(reaberturasAutomaticasSeguidas({ problemas }, tipo), LIMITE_DE_REABERTURAS_AUTOMATICAS);
  }
  banco.close();
});

test("o problema grava origem e passo do conjunto e recusa repetido, sem ticket, sem descrição e número menor que 1", () => {
  const banco = bancoNaVersaoAnterior();
  migrarBancoDaFabriquinha(banco, VERSAO_DO_PROBLEMA_DA_DEMANDA);

  for (const [numero, origem] of [
    [1, "fabriquinha"],
    [2, "auditor"],
    [3, "externo"],
  ] as const) {
    inserir(banco, { numero: String(numero), origem: `'${origem}'` });
  }
  for (const [numero, passo] of [
    [11, "check_final"],
    [12, "integracao"],
    [13, "limpeza"],
  ] as const) {
    inserir(banco, { numero: String(numero), passo: `'${passo}'` });
  }
  assert.equal(banco.prepare("SELECT count(*) AS n FROM problema_demanda").get()?.n, 6);

  const recusas: [Record<string, string>, RegExp][] = [
    [{ numero: "1" }, /UNIQUE|PRIMARY/],
    [{ numero: "0" }, /CHECK/],
    [{ numero: "'a'" }, /CHECK/],
    [{ numero: "20", origem: "'agente'" }, /CHECK/],
    [{ numero: "20", passo: "'outro'" }, /CHECK/],
    [{ numero: "20", descricao: "''" }, /CHECK/],
    [{ numero: "20", registrado_em: "''" }, /CHECK/],
    [{ numero: "20", ticket_id: "99" }, /FOREIGN KEY/],
    [{ numero: "20", demanda_id: "'I-9'" }, /FOREIGN KEY/],
  ];
  for (const [troca, erro] of recusas) {
    assert.throws(() => {
      inserir(banco, troca);
    }, erro);
  }
  banco.close();
});
