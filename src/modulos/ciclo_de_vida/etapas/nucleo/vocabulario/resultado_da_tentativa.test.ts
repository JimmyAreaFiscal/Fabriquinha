import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDITOR, FABRIQUINHA } from "../../../../../shared/nucleo/demanda/ator.ts";
import {
  ErroDeConjuntoNaoConferido,
  ErroDeOrigemDeSkillInacessivel,
  ErroDeReprovacao,
  ErroDeRegra,
  ErroExterno,
} from "../../../../../shared/nucleo/erros.ts";
import {
  falhaDoErro,
  falhaInterrompidaPeloAuditor,
  falhaPorServicoReiniciado,
  falhaQueExigeOAuditor,
  resultadoDoErro,
  rotuloDaCausa,
} from "./resultado_da_tentativa.ts";

test("o rótulo da causa: o reinício tem o seu; as demais falhas de ambiente, o mesmo", () => {
  assert.equal(rotuloDaCausa("servico_reiniciado"), "serviço reiniciado");
  for (const causa of [
    "tempo_limite",
    "cota",
    "modelo_sem_resposta",
    "comando_ausente",
    "servico_externo_inacessivel",
    "sandbox_caiu",
    "conjunto_nao_conferido",
    "skill_inacessivel",
  ] as const) {
    assert.equal(rotuloDaCausa(causa), "falha de infraestrutura");
  }
  assert.equal(falhaPorServicoReiniciado.motivo, "serviço reiniciado");
  assert.deepEqual(falhaInterrompidaPeloAuditor, {
    tipo: "interrompida",
    por: AUDITOR,
    motivo: "interrompida pelo Auditor",
  });
});

test("o erro vira resultado num ponto só: reprovação, infraestrutura ou falha que pede o Auditor", () => {
  const reprovado = new ErroDeReprovacao("o commit foi rejeitado", "corrija");
  assert.deepEqual(resultadoDoErro(reprovado), { tipo: "reprovacao", motivo: reprovado.message });
  const externo = new ErroExterno("o gh não respondeu", "confira o gh");
  assert.deepEqual(falhaDoErro(externo), {
    tipo: "falha_infraestrutura",
    causa: "servico_externo_inacessivel",
    motivo: `falha de infraestrutura: ${externo.message}`,
  });
  assert.deepEqual(resultadoDoErro(externo), falhaDoErro(externo));
  const regra = new ErroDeRegra("regra", "orientação");
  assert.deepEqual(falhaDoErro(regra), falhaQueExigeOAuditor(regra.message));
  assert.deepEqual(falhaDoErro("texto solto"), { tipo: "interrompida", por: FABRIQUINHA, motivo: "texto solto" });
  assert.equal(falhaQueExigeOAuditor("x".repeat(3000)).motivo.length, 2000);
});

test("o conjunto não conferido tem causa própria; o ErroExterno comum segue como serviço externo inacessível", () => {
  const recusa = new ErroDeConjuntoNaoConferido(
    "o conjunto de sandboxes ainda não foi conferido com o docker",
    "confira se o Docker está rodando",
  );
  assert.deepEqual(falhaDoErro(recusa), {
    tipo: "falha_infraestrutura",
    causa: "conjunto_nao_conferido",
    motivo: `falha de infraestrutura: ${recusa.message}`,
  });
  assert.equal(falhaDoErro(new ErroExterno("o gh não respondeu")).tipo, "falha_infraestrutura");
  assert.equal(
    (falhaDoErro(new ErroExterno("o gh não respondeu")) as { causa: string }).causa,
    "servico_externo_inacessivel",
  );
});

test("o sandbox caído (sbx parado ou sem login, vaga parada ou sumida) é falha de infraestrutura, mesmo num erro de regra", () => {
  for (const relato of [
    "sbx create falhou: daemon is not running (confira se o sbx está instalado)",
    "sbx create falhou: run 'sbx login' and try again",
    "sbx create falhou: no signed-in Docker account",
    "error: cannot start sandbox: start runtime: context canceled",
    "The sandbox is not running.",
    "error: sandbox 'fab-3f9a-slot-1' not found",
  ]) {
    const falha = { tipo: "falha_infraestrutura", causa: "sandbox_caiu", motivo: `falha de infraestrutura: ${relato}` };
    assert.deepEqual(falhaDoErro(new ErroDeRegra(relato)), falha);
    assert.deepEqual(resultadoDoErro(new Error(relato)), falha);
  }
  const semEspaco = new ErroDeRegra(
    "sbx create falhou: sem espaço em disco",
    "confira se o sbx está instalado e se o login foi feito (sbx login)",
  );
  assert.equal(falhaDoErro(semEspaco).tipo, "interrompida");
});

test("a skill inacessível é falha de infraestrutura e o motivo é a mensagem do erro, que nomeia a skill e a origem", () => {
  const mensagem = "skill revisao-sql inacessível (git@host:org/skills.git): repositório não encontrado";
  const erro = new ErroDeOrigemDeSkillInacessivel(mensagem);
  assert.deepEqual(falhaDoErro(erro), { tipo: "falha_infraestrutura", causa: "skill_inacessivel", motivo: mensagem });
  assert.deepEqual(resultadoDoErro(erro), falhaDoErro(erro));
});
