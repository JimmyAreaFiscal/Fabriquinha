/**
 * O registro das entradas brutas: grava como pendente na persona, e recusa persona que não existe e texto vazio.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { listarEntradasDaPersona, registrarEntradaDaMemoria } from "./registro_de_entradas.ts";

const T = "2026-10-01T12:00:00.000Z";
const entrada = { persona_id: 1, fonte: "aprendizado", texto: "rode a fitness", demanda_id: "I-1", em: T };
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

test("a entrada registrada fica pendente na memória da persona", () => {
  const banco = bancoEmMemoria();
  const registrada = registrarEntradaDaMemoria(banco, { ...entrada, texto: " rode a fitness " });
  assert.deepEqual(registrada, { ...entrada, id: 1 });
  assert.deepEqual(listarEntradasDaPersona(banco, 1), [registrada]);
  banco.close();
});

test("a persona inexistente é recusada, ao registrar e ao listar, sem gravar nada", () => {
  const banco = bancoEmMemoria();
  assert.throws(
    () => registrarEntradaDaMemoria(banco, { ...entrada, persona_id: 99 }),
    (erro) => erro instanceof ErroDeInexistente && erro.message.includes("não existe a persona 99"),
  );
  assert.throws(() => listarEntradasDaPersona(banco, 99), ErroDeInexistente);
  assert.equal(banco.prepare("SELECT COUNT(*) AS n FROM entrada_memoria_persona").get()?.n, 0);
  banco.close();
});

test("o texto vazio é recusado e nada é gravado", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => registrarEntradaDaMemoria(banco, { ...entrada, texto: " " }), /o texto da entrada/);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), []);
  banco.close();
});
