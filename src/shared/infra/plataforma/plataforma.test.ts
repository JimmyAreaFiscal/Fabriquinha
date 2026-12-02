import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../nucleo/erros.ts";
import { plataformaDoSistema } from "./plataforma.ts";
import { windows } from "./windows.ts";

test("plataformaDoSistema: linux e darwin são posix, cada um com o seu abridor de URL", () => {
  assert.equal(plataformaDoSistema("linux").comandoDoShell("x").programa, "/bin/sh");
  assert.equal(plataformaDoSistema("linux").comandoQueAbreUrl("u").programa, "xdg-open");
  assert.equal(plataformaDoSistema("darwin").comandoDoShell("x").programa, "/bin/sh");
  assert.equal(plataformaDoSistema("darwin").comandoQueAbreUrl("u").programa, "open");
});

test("plataformaDoSistema: win32 é a do Windows", () => {
  assert.equal(plataformaDoSistema("win32"), windows);
});

test("plataformaDoSistema: sem argumento escolhe pelo sistema em que roda, e o aix não é suportado", () => {
  assert.ok(plataformaDoSistema());
  assert.throws(() => plataformaDoSistema("aix"), new ErroDeRegra("a Fabriquinha não suporta o sistema aix"));
});
