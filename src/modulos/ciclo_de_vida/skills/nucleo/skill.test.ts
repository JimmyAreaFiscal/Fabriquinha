import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { descreverOrigemDaSkill, ErroDeSkillInacessivel, lerCabecalhoDoSkillMd, type Skill } from "./skill.ts";

const skillMd = (cabecalho: string) => `---\n${cabecalho}\n---\n\n# Corpo\n`;

test("lê name e description do cabeçalho", () => {
  assert.deepEqual(lerCabecalhoDoSkillMd(skillMd("name: revisao-sql\ndescription: Use ao revisar SQL.")), {
    name: "revisao-sql",
    description: "Use ao revisar SQL.",
  });
});

test("aceita valores entre aspas, CRLF e BOM", () => {
  const conteudo = `\uFEFF---\r\nname: "estilo-da-casa"\r\ndescription: 'Estilo: da casa'\r\n---\r\ncorpo`;
  assert.deepEqual(lerCabecalhoDoSkillMd(conteudo), { name: "estilo-da-casa", description: "Estilo: da casa" });
});

test("recusa SKILL.md sem name", () => {
  assert.throws(() => lerCabecalhoDoSkillMd(skillMd("description: x")), new ErroDeRegra("SKILL.md sem name"));
});

test("recusa SKILL.md sem description", () => {
  assert.throws(() => lerCabecalhoDoSkillMd(skillMd("name: x")), new ErroDeRegra("SKILL.md sem description"));
  assert.throws(
    () => lerCabecalhoDoSkillMd(skillMd("name: x\ndescription:   ")),
    new ErroDeRegra("SKILL.md sem description"),
  );
});

test("recusa SKILL.md sem cabeçalho ou com name vazio", () => {
  assert.throws(() => lerCabecalhoDoSkillMd("# só corpo\nname: x"), new ErroDeRegra("SKILL.md sem name"));
  assert.throws(() => lerCabecalhoDoSkillMd(skillMd("name: ''\ndescription: x")), new ErroDeRegra("SKILL.md sem name"));
});

test("ErroDeSkillInacessivel nomeia a skill e a origem Git", () => {
  const erro = new ErroDeSkillInacessivel(
    "revisao-sql",
    { tipo: "git", url: "git@host:org/repo.git", ref: "main", caminho: "skills/revisao-sql" },
    new Error("repositório não encontrado"),
  );
  assert.equal(erro.message, "skill revisao-sql inacessível (git@host:org/repo.git): repositório não encontrado");
  assert.equal(erro.nomeDaSkill, "revisao-sql");
});

test("ErroDeSkillInacessivel nomeia a pasta", () => {
  const erro = new ErroDeSkillInacessivel("estilo-da-casa", { tipo: "pasta", caminho: "/opt/estilo" }, "sumiu");
  assert.equal(erro.message, "skill estilo-da-casa inacessível (/opt/estilo): sumiu");
});

test("descreve as origens sem endereço", () => {
  assert.equal(descreverOrigemDaSkill({ tipo: "embutida" }), "embutida");
  assert.equal(descreverOrigemDaSkill({ tipo: "conteudo" }), "conteúdo salvo");
});

test("a skill instalada por Git descreve a origem pela URL", () => {
  const skill: Skill = {
    nome: "revisao-sql",
    descricao: "Use ao revisar SQL.",
    origem: { tipo: "git", url: "git@host:org/repo.git", ref: "main", caminho: "skills/revisao-sql" },
  };
  assert.equal(descreverOrigemDaSkill(skill.origem), "git@host:org/repo.git");
});
