import assert from "node:assert/strict";
import { test } from "node:test";
import { editorDaNovaSkill, instalacaoPorGit, instalacaoPorPasta, painelDaNovaSkill } from "./skills-nova.ts";

test("painelDaNovaSkill: o segmentado com Escrever aqui escolhido e um painel por jeito, só o primeiro à mostra", () => {
  const html = painelDaNovaSkill();
  assert.match(html, /aria-label="Nova skill"/);
  assert.match(html, /aria-selected="true" data-modo="conteudo">Escrever aqui/);
  assert.match(html, /aria-selected="false" data-modo="git">Do Git/);
  assert.match(html, /aria-selected="false" data-modo="pasta">De uma pasta/);
  assert.match(html, /data-painel-da-nova="conteudo"><form[^>]*data-editor="nova"/);
  assert.match(html, /data-painel-da-nova="git" hidden><form[^>]*data-instalar="git"/);
  assert.match(html, /data-painel-da-nova="pasta" hidden><form[^>]*data-instalar="pasta"/);
  assert.ok(html.includes(">---\nname: \ndescription: \n---\n</textarea>"));
});

test("editorDaNovaSkill: o texto escapado, Criar skill e o erro da API ao lado só quando há erro", () => {
  assert.doesNotMatch(editorDaNovaSkill("x"), /data-erro/);
  const html = editorDaNovaSkill("<b>", "SKILL.md sem description");
  assert.match(html, /<textarea[^>]*>&#60;b&#62;<\/textarea>/);
  assert.match(html, /data-erro>SKILL\.md sem description</);
  assert.match(html, /data-cancelar-nova>Cancelar.*type="submit"[^>]*>Criar skill/s);
});

test("instalacaoPorGit: URL, ref e caminho preenchidos e escapados, a mensagem da API ao lado só quando há erro", () => {
  const sem = instalacaoPorGit({ url: "", ref: "", caminho: "" });
  assert.match(sem, /data-instalar="git"/);
  assert.doesNotMatch(sem, /data-erro/);
  const com = instalacaoPorGit({ url: "u<", ref: "main", caminho: "skills/x" }, "SKILL.md sem description");
  assert.match(com, /value="u&#60;"/);
  assert.match(com, /value="main"/);
  assert.match(com, /value="skills\/x"/);
  assert.match(com, /<span[^>]*data-erro[^>]*>SKILL\.md sem description<\/span>/);
  assert.match(com, /type="submit"[^>]*>Instalar/);
});

test("instalacaoPorPasta: o caminho digitado continua no campo com o erro da API ao lado", () => {
  assert.doesNotMatch(instalacaoPorPasta(""), /data-erro/);
  const html = instalacaoPorPasta("/nao/existe", "pasta não encontrada: /nao/existe");
  assert.match(html, /data-instalar="pasta"/);
  assert.match(html, /value="\/nao\/existe"/);
  assert.match(html, /data-erro[^>]*>pasta não encontrada: \/nao\/existe</);
});
