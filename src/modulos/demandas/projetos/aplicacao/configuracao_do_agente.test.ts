import assert from "node:assert/strict";
import { test } from "node:test";
import { alocacoesDoCadastro } from "./configuracao_do_agente.ts";

const PADROES = [1, 4, 5, 6, 7, 8];
const ativas =
  (...ids: number[]) =>
  (id: number) =>
    ids.includes(id);

test("a alocação do formulário mantém a persona escolhida, aceita effort sobreposto e deixa padrão sem entrada", () => {
  const alocacao = alocacoesDoCadastro(
    { planejar: { persona_id: 2, effort: "high" }, revisar_rodada: { persona_id: 1 } },
    undefined,
    ativas(...PADROES, 2),
  );
  assert.deepEqual(alocacao.etapas, [
    { etapa: "planejar", persona_id: 2, effort: "high" },
    { etapa: "revisar_rodada", persona_id: 1 },
  ]);
});

test("a alocação recusa etapas sem agente e personas inexistentes", () => {
  assert.throws(
    () => alocacoesDoCadastro({ encerrar_demanda: { persona_id: 1 } }, undefined, () => true),
    /encerrar_demanda/,
  );
  assert.throws(() => alocacoesDoCadastro({ implementar: { persona_id: 999 } }, undefined, ativas(...PADROES)), /999/);
});

test("I-437: o modelo escolhido para a etapa e para o Auditor automático segue na alocação, e só ele já conta como escolha", () => {
  const modelo = { provedor: "claude-bridge", nome: "claude-opus-5-5" };
  const alocacao = alocacoesDoCadastro({ implementar: { modelo } }, { modelo }, ativas(...PADROES));
  assert.deepEqual(alocacao.etapas, [{ etapa: "implementar", persona_id: 4, modelo }]);
  assert.equal(alocacao.persona_auditor_automatico, 1);
  assert.deepEqual(alocacao.modelo_auditor_automatico, modelo);
});

test("o Auditor automático com só o effort escolhido fica com a persona Desenvolvimento e o effort sobreposto", () => {
  const alocacao = alocacoesDoCadastro({}, { effort: "low" }, ativas(...PADROES));
  assert.equal(alocacao.persona_auditor_automatico, 1);
  assert.equal(alocacao.effort_auditor_automatico, "low");
});

test("a padrão inativa pede a escolha na etapa ou no Auditor automático, mesmo com só o effort escolhido", () => {
  const semRuth = ativas(...PADROES.filter((id) => id !== 5));
  assert.throws(() => alocacoesDoCadastro({}, undefined, semRuth), /escolha uma persona em Planejar/);
  assert.throws(
    () => alocacoesDoCadastro({ planejar: { effort: "low" } }, undefined, semRuth),
    /escolha uma persona em Planejar/,
  );
  assert.throws(
    () => alocacoesDoCadastro({}, undefined, ativas(...PADROES.filter((id) => id !== 1))),
    /escolha uma persona em Auditor automático/,
  );
  assert.deepEqual(alocacoesDoCadastro({ planejar: { persona_id: 4 } }, undefined, semRuth).etapas, [
    { etapa: "planejar", persona_id: 4 },
  ]);
});
