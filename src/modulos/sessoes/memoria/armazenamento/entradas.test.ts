/**
 * O armazenamento das entradas brutas: a gravação como pendente, o número que cada uma recebe e a leitura por persona.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { inserirEntradaDaMemoria, listarEntradasDaPersona } from "./entradas.ts";

const T = "2026-10-01T12:00:00.000Z";
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

test("a entrada nasce pendente, com os endereços de origem que tem, e cada persona lê só as suas", () => {
  const banco = bancoEmMemoria();
  const minima = inserirEntradaDaMemoria(banco, {
    persona_id: 1,
    fonte: "aprendizado",
    texto: "rode a fitness",
    demanda_id: "I-1",
    em: T,
  });
  const completa = inserirEntradaDaMemoria(banco, {
    persona_id: 1,
    fonte: "reprovacao_tecnica",
    texto: "testes reprovaram",
    demanda_id: "I-1",
    rodada_id: 2,
    ticket_id: 3,
    execucao_id: "E-1",
    em: T,
  });
  inserirEntradaDaMemoria(banco, {
    persona_id: 2,
    fonte: "reprovacao_gate",
    texto: "faltou teste",
    demanda_id: "I-1",
    em: T,
  });

  assert.deepEqual([minima.id, completa.id], [1, 2]);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), [minima, completa]);
  assert.deepEqual(
    listarEntradasDaPersona(banco, 2).map(({ fonte, texto }) => [fonte, texto]),
    [["reprovacao_gate", "faltou teste"]],
  );
  assert.deepEqual(listarEntradasDaPersona(banco, 3), []);
  banco.close();
});

test("a entrada incorporada traz o reprocessamento que a incorporou", () => {
  const banco = bancoEmMemoria();
  inserirEntradaDaMemoria(banco, { persona_id: 1, fonte: "aprendizado", texto: "x", demanda_id: "I-1", em: T });
  banco.exec(`INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em)
    VALUES (1, 'I-1', 'sucesso', '${T}')`);
  banco.exec("UPDATE entrada_memoria_persona SET reprocessamento_id = 1");
  assert.equal(listarEntradasDaPersona(banco, 1)[0]?.reprocessamento_id, 1);
  banco.close();
});
