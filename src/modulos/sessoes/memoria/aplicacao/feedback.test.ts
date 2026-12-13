/**
 * O feedback do usuário à persona: entra pendente com o artefato de origem, recusa o texto vazio, e só o pendente muda
 * ou some; o incorporado por um reprocessamento é só leitura.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { incorporarEntradasDaMemoria, inserirReprocessamentoDaMemoria } from "../armazenamento/entradas.ts";
import { apagarFeedbackPendente, editarFeedbackPendente, registrarFeedbackDaPersona } from "./feedback.ts";
import { listarEntradasDaPersona, registrarEntradaDaMemoria } from "./registro_de_entradas.ts";

const T = "2026-10-01T12:00:00.000Z";
const feedback = {
  persona_id: 1,
  artefato_tipo: "commit",
  artefato_id: "abc123",
  texto: "mensagens de commit no imperativo",
  demanda_id: "I-1",
  em: T,
} as const;
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const incorporar = (banco: DatabaseSync, entradaId: number): void => {
  const { id } = inserirReprocessamentoDaMemoria(banco, {
    persona_id: 1,
    demanda_id: "I-1",
    resultado: "sucesso",
    em: T,
  });
  incorporarEntradasDaMemoria(banco, [entradaId], id);
};

test("o feedback entra pendente na persona autora, com o tipo e o id do artefato", () => {
  const banco = bancoEmMemoria();
  const registrado = registrarFeedbackDaPersona(banco, { ...feedback, persona_id: 2 });
  assert.deepEqual(registrado, { ...feedback, persona_id: 2, fonte: "feedback", id: 1 });
  assert.deepEqual(listarEntradasDaPersona(banco, 2), [registrado]);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), []);
  banco.close();
});

test("o texto vazio e a persona inexistente são recusados sem gravar nada", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => registrarFeedbackDaPersona(banco, { ...feedback, texto: "  " }), /o texto da entrada/);
  assert.throws(() => registrarFeedbackDaPersona(banco, { ...feedback, persona_id: 99 }), ErroDeInexistente);
  assert.equal(banco.prepare("SELECT COUNT(*) AS n FROM entrada_memoria_persona").get()?.n, 0);
  banco.close();
});

test("o feedback pendente é editado e apagado; o texto vazio na edição é recusado", () => {
  const banco = bancoEmMemoria();
  const { id } = registrarFeedbackDaPersona(banco, feedback);
  editarFeedbackPendente(banco, id, "  commits curtos e no imperativo ");
  assert.equal(listarEntradasDaPersona(banco, 1)[0]?.texto, "commits curtos e no imperativo");
  assert.throws(() => {
    editarFeedbackPendente(banco, id, " ");
  }, /o texto da entrada/);
  assert.equal(listarEntradasDaPersona(banco, 1)[0]?.texto, "commits curtos e no imperativo");
  apagarFeedbackPendente(banco, id);
  assert.deepEqual(listarEntradasDaPersona(banco, 1), []);
  banco.close();
});

test("o feedback incorporado é só leitura e a recusa orienta a editar o arquivo da memória", () => {
  const banco = bancoEmMemoria();
  const { id } = registrarFeedbackDaPersona(banco, feedback);
  incorporar(banco, id);
  for (const alterar of [
    () => {
      editarFeedbackPendente(banco, id, "outro");
    },
    () => {
      apagarFeedbackPendente(banco, id);
    },
  ]) {
    assert.throws(
      alterar,
      (erro) =>
        erro instanceof ErroDeRegra &&
        erro.message.includes("só de leitura") &&
        erro.message.includes("arquivo da memória"),
    );
  }
  assert.deepEqual(
    listarEntradasDaPersona(banco, 1).map(({ texto }) => texto),
    [feedback.texto],
  );
  banco.close();
});

test("a entrada que não é feedback ou não existe não é editável nem apagável por aqui", () => {
  const banco = bancoEmMemoria();
  const { id } = registrarEntradaDaMemoria(banco, {
    persona_id: 1,
    fonte: "aprendizado",
    texto: "rode a fitness",
    demanda_id: "I-1",
    em: T,
  });
  for (const numero of [id, 99]) {
    assert.throws(() => {
      editarFeedbackPendente(banco, numero, "x");
    }, ErroDeInexistente);
    assert.throws(() => {
      apagarFeedbackPendente(banco, numero);
    }, ErroDeInexistente);
  }
  assert.equal(listarEntradasDaPersona(banco, 1)[0]?.texto, "rode a fitness");
  banco.close();
});
