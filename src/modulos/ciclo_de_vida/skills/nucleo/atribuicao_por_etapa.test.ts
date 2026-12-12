import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  exigirSkillRetiravelDaEtapa,
  skillsAtribuidasNaEtapa,
  skillsEmbutidasDaEtapa,
} from "./atribuicao_por_etapa.ts";

const SEM_AJUSTES = { padraoGlobal: [], acrescimosDoProjeto: [], retiradasDoProjeto: [] };

test("sem atribuição, a etapa tem só as embutidas que o catálogo declara", () => {
  assert.deepEqual(skillsAtribuidasNaEtapa("planejar", SEM_AJUSTES), ["artefato-plano"]);
  assert.deepEqual(skillsAtribuidasNaEtapa("implementar", SEM_AJUSTES), []);
  assert.deepEqual(skillsEmbutidasDaEtapa("planejar"), ["artefato-plano"]);
});

test("junta embutidas, padrão global e acréscimos do projeto, sem repetir", () => {
  const skills = skillsAtribuidasNaEtapa("planejar", {
    padraoGlobal: ["revisao-sql", "artefato-plano"],
    acrescimosDoProjeto: ["estilo-da-casa", "revisao-sql"],
    retiradasDoProjeto: [],
  });
  assert.deepEqual(skills, ["artefato-plano", "revisao-sql", "estilo-da-casa"]);
});

test("o projeto retira uma skill do padrão global e acrescenta outra", () => {
  const ajusteDoProjetoA = {
    padraoGlobal: ["revisao-sql"],
    acrescimosDoProjeto: ["estilo-da-casa"],
    retiradasDoProjeto: ["revisao-sql"],
  };
  assert.deepEqual(skillsAtribuidasNaEtapa("implementar", ajusteDoProjetoA), ["estilo-da-casa"]);
  assert.deepEqual(skillsAtribuidasNaEtapa("implementar", { ...SEM_AJUSTES, padraoGlobal: ["revisao-sql"] }), [
    "revisao-sql",
  ]);
});

test("recusa retirar embutida da etapa, com a mensagem do critério", () => {
  const mensagemEsperada = new ErroDeRegra("artefato-plano é embutida e obrigatória na etapa planejar");
  assert.throws(() => {
    exigirSkillRetiravelDaEtapa("planejar", "artefato-plano");
  }, mensagemEsperada);
  assert.throws(
    () => skillsAtribuidasNaEtapa("planejar", { ...SEM_AJUSTES, retiradasDoProjeto: ["artefato-plano"] }),
    mensagemEsperada,
  );
});

test("embutida de outra etapa pode ser retirada e retirar o que não está atribuído é inócuo", () => {
  exigirSkillRetiravelDaEtapa("implementar", "artefato-plano");
  assert.deepEqual(
    skillsAtribuidasNaEtapa("implementar", { ...SEM_AJUSTES, retiradasDoProjeto: ["nao-atribuida"] }),
    [],
  );
});
