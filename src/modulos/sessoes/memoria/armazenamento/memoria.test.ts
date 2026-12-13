/**
 * O armazenamento das versões da memória: a numeração por arquivo, o apagamento sem conteúdo e a versão atual de cada
 * arquivo da persona.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { inserirVersaoDaMemoria, listarVersoesAtuaisDaMemoria, listarVersoesDoArquivoDaMemoria } from "./memoria.ts";

const T = "2026-10-01T12:00:00.000Z";
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

test("cada arquivo numera as versões a partir de 1, e o apagamento grava a versão sem conteúdo", () => {
  const banco = bancoEmMemoria();
  const primeira = inserirVersaoDaMemoria(banco, {
    persona_id: 1,
    arquivo: "testes.md",
    conteudo: "# Testes",
    origem: "usuario",
    em: T,
  });
  assert.equal(primeira.versao, 1);
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "outro.md", conteudo: "# Outro", origem: "usuario", em: T });
  inserirVersaoDaMemoria(banco, {
    persona_id: 2,
    arquivo: "testes.md",
    conteudo: "# Da Revisão",
    origem: "usuario",
    em: T,
  });
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "testes.md", origem: "reversao", referencia: "1", em: T });

  assert.deepEqual(
    listarVersoesDoArquivoDaMemoria(banco, 1, "testes.md").map(({ versao, conteudo, origem, referencia }) => [
      versao,
      conteudo,
      origem,
      referencia,
    ]),
    [
      [1, "# Testes", "usuario", undefined],
      [2, undefined, "reversao", "1"],
    ],
  );
  banco.close();
});

test("a lista atual traz a última versão de cada arquivo da persona, por nome, apagados inclusive", () => {
  const banco = bancoEmMemoria();
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "testes.md", conteudo: "a", origem: "usuario", em: T });
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "testes.md", conteudo: "b", origem: "usuario", em: T });
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "estilo.md", conteudo: "c", origem: "usuario", em: T });
  inserirVersaoDaMemoria(banco, { persona_id: 1, arquivo: "estilo.md", origem: "usuario", em: T });
  inserirVersaoDaMemoria(banco, { persona_id: 2, arquivo: "zz.md", conteudo: "d", origem: "usuario", em: T });

  assert.deepEqual(
    listarVersoesAtuaisDaMemoria(banco, 1).map(({ arquivo, versao, conteudo }) => [arquivo, versao, conteudo]),
    [
      ["estilo.md", 2, undefined],
      ["testes.md", 2, "b"],
    ],
  );
  assert.deepEqual(listarVersoesAtuaisDaMemoria(banco, 3), []);
  banco.close();
});
