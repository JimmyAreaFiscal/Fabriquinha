/**
 * O armazenamento das personas sobre o banco migrado: a leitura das personas padrão, a gravação de uma persona nova e o
 * histórico gravado na ordem das trocas.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { NovaPersona } from "../nucleo/persona.ts";
import {
  buscarPersona,
  buscarSementeDoRosto,
  gravarAlteracao,
  gravarSementeDoRosto,
  inserirPersona,
  lerHistoricoDaPersona,
  listarPersonas,
} from "./personas.ts";

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const nova = NovaPersona.parse({
  nome: "Auditoria",
  papel: "Audita",
  autor_git: { nome: "Auditoria", email: "auditoria@fabriquinha.local" },
  prompt_base: "Audite.",
  modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  effort: "high",
});

test("a persona gravada volta igual, com o id novo, depois das personas padrão", () => {
  const banco = bancoEmMemoria();
  const gravada = inserirPersona(banco, nova, "semente-a");
  assert.deepEqual(gravada, { ...nova, id: 9 });
  assert.deepEqual(buscarPersona(banco, 9), gravada);
  assert.deepEqual(
    listarPersonas(banco).map(({ id, nome }) => [id, nome]),
    [
      [1, "Desenvolvimento"],
      [2, "Revisão"],
      [3, "Encerramento"],
      [4, "Johnny Dev"],
      [5, "Ruth Tech Lead"],
      [6, "Amanda QA"],
      [7, "Montesquieu Revisor"],
      [8, "Fátima"],
      [9, "Auditoria"],
    ],
  );
  assert.equal(buscarPersona(banco, 99), undefined);
  banco.close();
});

test("a alteração troca os dados e grava uma linha de histórico por diferença, na ordem", () => {
  const banco = bancoEmMemoria();
  const gravada = inserirPersona(banco, nova, "semente-a");
  gravarAlteracao(
    banco,
    { ...gravada, effort: "low", modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" } },
    [
      {
        campo: "modelo",
        valor_anterior: "claude-bridge/claude-opus-5-5",
        valor_novo: "claude-bridge/claude-sonnet-5-5",
      },
      { campo: "effort", valor_anterior: "high", valor_novo: "low" },
    ],
    "2026-12-08T10:00:00.000Z",
  );
  assert.equal(buscarPersona(banco, gravada.id)?.effort, "low");
  assert.deepEqual(lerHistoricoDaPersona(banco, gravada.id), [
    {
      campo: "modelo",
      valor_anterior: "claude-bridge/claude-opus-5-5",
      valor_novo: "claude-bridge/claude-sonnet-5-5",
      alterada_em: "2026-12-08T10:00:00.000Z",
    },
    { campo: "effort", valor_anterior: "high", valor_novo: "low", alterada_em: "2026-12-08T10:00:00.000Z" },
  ]);
  assert.deepEqual(lerHistoricoDaPersona(banco, 1), []);
  banco.close();
});

test("a semente do rosto é gravada com a persona e trocada sem tocar no histórico", () => {
  const banco = bancoEmMemoria();
  const gravada = inserirPersona(banco, nova, "semente-a");
  assert.equal(buscarSementeDoRosto(banco, gravada.id), "semente-a");
  gravarSementeDoRosto(banco, gravada.id, "semente-b");
  assert.equal(buscarSementeDoRosto(banco, gravada.id), "semente-b");
  assert.deepEqual(lerHistoricoDaPersona(banco, gravada.id), []);
  assert.equal(buscarSementeDoRosto(banco, 99), undefined);
  banco.close();
});
