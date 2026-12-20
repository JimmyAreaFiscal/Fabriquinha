import assert from "node:assert/strict";
import { test } from "node:test";
import { alocacoesDoCadastro } from "./configuracao_do_agente.ts";

test("a alocação do formulário mantém a persona escolhida, aceita effort sobreposto e deixa padrão sem entrada", () => {
  const alocacao = alocacoesDoCadastro(
    { planejar: { persona_id: 2, effort: "high" }, revisar_rodada: { persona_id: 1 } },
    undefined,
    (id) => id === 1 || id === 2,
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
  assert.throws(() => alocacoesDoCadastro({ implementar: { persona_id: 999 } }, undefined, () => false), /999/);
});

test("I-437: o modelo escolhido para a etapa e para o Auditor automático segue na alocação, e só ele já conta como escolha", () => {
  const modelo = { provedor: "claude-bridge", nome: "claude-opus-5-5" };
  const alocacao = alocacoesDoCadastro({ implementar: { modelo } }, { modelo }, (id) => id === 1 || id === 4);
  assert.deepEqual(alocacao.etapas, [{ etapa: "implementar", persona_id: 4, modelo }]);
  assert.equal(alocacao.persona_auditor_automatico, 1);
  assert.deepEqual(alocacao.modelo_auditor_automatico, modelo);
});

test("o Auditor automático com só o effort escolhido fica com a persona Desenvolvimento e o effort sobreposto", () => {
  const alocacao = alocacoesDoCadastro({}, { effort: "low" }, (id) => id === 1);
  assert.equal(alocacao.persona_auditor_automatico, 1);
  assert.equal(alocacao.effort_auditor_automatico, "low");
});
