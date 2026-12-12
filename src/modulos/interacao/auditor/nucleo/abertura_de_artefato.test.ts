import assert from "node:assert/strict";
import { test } from "node:test";
import { type IdentidadeDoArtefato, problemaNoEventoDeArtefato } from "./abertura_de_artefato.ts";

const SHA = "a".repeat(64);

const problema = (
  tipo: "abertura_de_artefato" | "fim_de_artefato",
  artefato: Partial<IdentidadeDoArtefato> = {},
): string | undefined =>
  problemaNoEventoDeArtefato({ tipo, tipoDeArtefato: "desenho_solucao", classe: "html", anexo: SHA, ...artefato });

test("o anexo da classe com arquivo, os dados da evidência e o PR só com abertura valem", () => {
  assert.equal(problema("abertura_de_artefato"), undefined);
  assert.equal(problema("fim_de_artefato", { rodada: "I-1.R1" }), undefined);
  assert.equal(problema("fim_de_artefato", { ticket: "I-1.T1", classe: "dados", anexo: undefined }), undefined);
  assert.equal(problema("abertura_de_artefato", { tipoDeArtefato: "pr", classe: "pr", anexo: undefined }), undefined);
});

test("o artefato de um ticket e de uma rodada ao mesmo tempo é recusado", () => {
  assert.match(
    String(problema("abertura_de_artefato", { ticket: "I-1.T1", rodada: "I-1.R1" })),
    /ticket ou de uma rodada/,
  );
});

test("o tipo pr e a classe pr andam juntos, e o PR não tem fim", () => {
  const pr = { tipoDeArtefato: "pr", classe: "pr", anexo: undefined } as const;
  assert.match(String(problema("abertura_de_artefato", { tipoDeArtefato: "pr" })), /só o PR/);
  assert.match(String(problema("abertura_de_artefato", { classe: "pr", anexo: undefined })), /só o PR/);
  assert.match(String(problema("fim_de_artefato", pr)), /só tem abertura/);
});

test("o anexo falta na classe com arquivo e sobra nos dados e no PR", () => {
  assert.match(String(problema("abertura_de_artefato", { anexo: undefined })), /anexo existe só/);
  assert.match(String(problema("abertura_de_artefato", { classe: "dados" })), /anexo existe só/);
  assert.match(String(problema("abertura_de_artefato", { tipoDeArtefato: "pr", classe: "pr" })), /anexo existe só/);
});
