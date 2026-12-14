import assert from "node:assert/strict";
import { test } from "node:test";
import { rostoDaPersona, usarVersaoDosRostos } from "./rosto_da_persona.ts";

test("o rosto é o img da rota da persona, no tamanho da tela", () => {
  assert.equal(
    rostoDaPersona(4, "Arquiteta", "na-lista"),
    '<img class="avatar-persona avatar-na-lista" src="/api/personas/4/rosto.svg" alt="Rosto de Arquiteta">',
  );
});

test("o nome da persona é escapado no texto alternativo", () => {
  assert.match(rostoDaPersona(5, 'A "<x>"', "no-selo"), /alt="Rosto de A &#34;&#60;x&#62;&#34;"/);
});

test("depois de trocar um rosto, o img pede a versão nova na URL", () => {
  usarVersaoDosRostos("123");
  try {
    assert.match(rostoDaPersona(4, "Arquiteta", "na-lista"), /src="\/api\/personas\/4\/rosto\.svg\?v=123"/);
  } finally {
    usarVersaoDosRostos("");
  }
});
