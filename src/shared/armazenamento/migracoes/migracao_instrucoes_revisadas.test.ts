import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { SHA256_DO_TEXTO_SUBSTITUIDO, VERSAO_DAS_INSTRUCOES_REVISADAS } from "./migracoes_de_sessoes.ts";

const CAMINHOS_DAS_SKILLS = Object.entries(SHA256_DO_TEXTO_SUBSTITUIDO);

function bancoComOsTextosSubstituidos(): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, VERSAO_DAS_INSTRUCOES_REVISADAS - 1);
  const devolverTextoAntigo = banco.prepare(
    "UPDATE versao_skill_conteudo SET conteudo = 'texto antigo', sha256 = ? WHERE skill_nome = ?",
  );
  for (const [caminho, sha256] of CAMINHOS_DAS_SKILLS) devolverTextoAntigo.run(sha256, basename(caminho));
  return banco;
}

const versoesDaSkill = (banco: DatabaseSync, nome: string): unknown[] =>
  banco
    .prepare("SELECT versao, conteudo FROM versao_skill_conteudo WHERE skill_nome = ? ORDER BY versao")
    .all(nome)
    .map((linha) => ({ ...linha }));

const promptDaPersona = (banco: DatabaseSync, nome: string): string =>
  String(banco.prepare("SELECT prompt_base FROM persona WHERE nome = ?").get(nome)?.prompt_base);

test("a skill que ainda tem o texto semeado ganha a versão 2 com o SKILL.md atual, e a versão 1 fica no histórico", () => {
  const banco = bancoComOsTextosSubstituidos();

  migrarBancoDaFabriquinha(banco, VERSAO_DAS_INSTRUCOES_REVISADAS);

  for (const [caminho] of CAMINHOS_DAS_SKILLS) {
    const textoAtual = readFileSync(
      new URL(`../../../modulos/sessoes/skills/${caminho}/SKILL.md`, import.meta.url),
      "utf8",
    );
    assert.deepEqual(versoesDaSkill(banco, basename(caminho)), [
      { versao: 1, conteudo: "texto antigo" },
      { versao: 2, conteudo: textoAtual },
    ]);
  }
  banco.close();
});

test("a skill que o operador editou fica como está", () => {
  const banco = bancoComOsTextosSubstituidos();
  banco.exec(
    `INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em)
       VALUES ('revisar-rodada', 2, 'texto do operador', '${"a".repeat(64)}', '2026-12-20T00:00:00.000Z')`,
  );

  migrarBancoDaFabriquinha(banco, VERSAO_DAS_INSTRUCOES_REVISADAS);

  assert.deepEqual(versoesDaSkill(banco, "revisar-rodada"), [
    { versao: 1, conteudo: "texto antigo" },
    { versao: 2, conteudo: "texto do operador" },
  ]);
  banco.close();
});

test("num banco novo a skill já nasce com o texto atual e continua na versão 1", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DAS_INSTRUCOES_REVISADAS);
  for (const [caminho] of CAMINHOS_DAS_SKILLS) assert.equal(versoesDaSkill(banco, basename(caminho)).length, 1);
  banco.close();
});

test("nas personas só a frase revista muda, e o que o operador acrescentou ao prompt permanece", () => {
  const banco = bancoComOsTextosSubstituidos();
  const promptAntigoDaRuth = promptDaPersona(banco, "Ruth Tech Lead");
  const promptAntigoDoMontesquieu = promptDaPersona(banco, "Montesquieu Revisor");
  banco.exec("UPDATE persona SET prompt_base = prompt_base || ' Regra do operador.' WHERE nome = 'Ruth Tech Lead'");

  migrarBancoDaFabriquinha(banco, VERSAO_DAS_INSTRUCOES_REVISADAS);

  assert.equal(
    promptDaPersona(banco, "Ruth Tech Lead"),
    `${promptAntigoDaRuth.replace(
      "Torne verificável todo critério vago.",
      "Os critérios chegam congelados: quando um for vago, escreva no ticket como comprová-lo.",
    )} Regra do operador.`,
  );
  assert.equal(
    promptDaPersona(banco, "Montesquieu Revisor"),
    promptAntigoDoMontesquieu.replace("leia o PR como", "leia o diff da demanda como"),
  );
  assert.notEqual(promptDaPersona(banco, "Montesquieu Revisor"), promptAntigoDoMontesquieu);
  banco.close();
});
