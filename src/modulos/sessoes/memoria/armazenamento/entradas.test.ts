/**
 * O armazenamento das entradas brutas: a gravação como pendente, o número que cada uma recebe e a leitura por persona.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import {
  apagarEntradaDaMemoria,
  atualizarTextoDaEntradaDaMemoria,
  buscarEntradaDaMemoria,
  incorporarEntradasDaMemoria,
  inserirEntradaDaMemoria,
  inserirReprocessamentoDaMemoria,
  listarEntradasDaPersona,
  listarReprocessamentosDaPersona,
} from "./entradas.ts";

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

test("o reprocessamento é gravado com o sucesso ou a falha e lido por persona", () => {
  const banco = bancoEmMemoria();
  const sucesso = inserirReprocessamentoDaMemoria(banco, {
    persona_id: 1,
    demanda_id: "I-1",
    execucao_id: "E-1",
    resultado: "sucesso",
    em: T,
  });
  const falha = inserirReprocessamentoDaMemoria(banco, {
    persona_id: 1,
    demanda_id: "I-2",
    resultado: "falha",
    motivo: "o pi caiu",
    em: T,
  });
  assert.deepEqual([sucesso.id, falha.id], [1, 2]);
  assert.deepEqual(listarReprocessamentosDaPersona(banco, 1), [sucesso, falha]);
  banco.close();
});

test("só as entradas pedidas ficam incorporadas pelo reprocessamento", () => {
  const banco = bancoEmMemoria();
  const [primeira, segunda, terceira] = ["a", "b", "c"].map((texto) =>
    inserirEntradaDaMemoria(banco, { persona_id: 1, fonte: "aprendizado", texto, demanda_id: "I-1", em: T }),
  );
  const { id } = inserirReprocessamentoDaMemoria(banco, {
    persona_id: 1,
    demanda_id: "I-1",
    resultado: "sucesso",
    em: T,
  });
  incorporarEntradasDaMemoria(banco, [primeira?.id ?? 0, terceira?.id ?? 0], id);
  assert.deepEqual(
    listarEntradasDaPersona(banco, 1).map((entrada) => [entrada.texto, entrada.reprocessamento_id]),
    [
      ["a", id],
      ["b", undefined],
      ["c", id],
    ],
  );
  assert.equal(segunda?.texto, "b");
  banco.close();
});

test("o feedback guarda o artefato de origem, e a entrada é buscada, reescrita e apagada pelo número", () => {
  const banco = bancoEmMemoria();
  const feedback = inserirEntradaDaMemoria(banco, {
    persona_id: 1,
    fonte: "feedback",
    texto: "commits no imperativo",
    demanda_id: "I-1",
    artefato_tipo: "commit",
    artefato_id: "abc123",
    em: T,
  });
  assert.deepEqual(buscarEntradaDaMemoria(banco, feedback.id), feedback);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), [feedback]);
  assert.equal(buscarEntradaDaMemoria(banco, 99), undefined);

  atualizarTextoDaEntradaDaMemoria(banco, feedback.id, "commits no imperativo e curtos");
  assert.equal(buscarEntradaDaMemoria(banco, feedback.id)?.texto, "commits no imperativo e curtos");
  apagarEntradaDaMemoria(banco, feedback.id);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), []);
  banco.close();
});
