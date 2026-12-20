import assert from "node:assert/strict";
import { test } from "node:test";
import type { Modelo } from "../../../modulos/sessoes/publico.ts";
import { modeloDisponivel, opcoesDeModelo, seletorDeModelo } from "./seletor_de_modelo.ts";

const MODELOS: Modelo[] = [
  { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  { provedor: "github-copilot", nome: "gpt-5" },
];
const NADA = { provedor: "", nome: "" };

const opcoes = (html: string, nomeDoCampo: string): string[] => {
  const select = new RegExp(`<select[^>]*name="${nomeDoCampo}"[^>]*>(.*?)</select>`).exec(html)?.[1] ?? "";
  return [...select.matchAll(/<option value="[^"]*"[^>]*>(.*?)<\/option>/g)].map(([, rotulo = ""]) => rotulo);
};

test("sem provedor escolhido, o provedor lista só os provedores do pi e o modelo fica desabilitado (CA-1)", () => {
  const html = seletorDeModelo({ modelos: MODELOS, escolhido: NADA });
  assert.deepEqual(opcoes(html, "modelo_provedor"), ["Escolha o provedor", "claude-bridge", "github-copilot"]);
  assert.deepEqual(opcoes(html, "modelo_nome"), ["Escolha o modelo"]);
  assert.match(html, /name="modelo_nome" disabled>/);
  assert.doesNotMatch(html, /name="modelo_provedor"[^>]*disabled/);
  assert.doesNotMatch(html, /msg-erro/);
});

test("com o provedor escolhido, o modelo lista só os modelos dele e marca o escolhido (CA-2)", () => {
  const html = seletorDeModelo({
    modelos: MODELOS,
    escolhido: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  });
  assert.deepEqual(opcoes(html, "modelo_nome"), ["Escolha o modelo", "claude-opus-5-5", "claude-sonnet-5-5"]);
  assert.match(html, /<option value="claude-bridge" selected>/);
  assert.match(html, /<option value="claude-opus-5-5" selected>/);
  assert.doesNotMatch(html, /name="modelo_nome" disabled/);
});

test("trocar o provedor refaz as opções do modelo, sem nenhum escolhido (CA-3)", () => {
  const html = opcoesDeModelo(MODELOS, { provedor: "github-copilot", nome: "" });
  assert.equal(html, '<option value="" selected>Escolha o modelo</option><option value="gpt-5">gpt-5</option>');
});

test("o par gravado fora da lista aparece como opção marcada indisponível (CA-5)", () => {
  const html = seletorDeModelo({
    modelos: MODELOS,
    escolhido: { provedor: "claude-bridge", nome: "claude-antigo" },
    mensagem: "escolha um modelo disponível",
  });
  assert.deepEqual(opcoes(html, "modelo_nome"), [
    "Escolha o modelo",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
    "claude-antigo (indisponível)",
  ]);
  assert.match(html, /<option value="claude-antigo" selected>/);
  assert.match(html, /name="modelo_nome" aria-invalid="true" aria-describedby="campo-modelo-erro"/);
  assert.match(html, /<span class="msg-erro" id="campo-modelo-erro">escolha um modelo disponível<\/span>/);
});

test("o provedor gravado que o pi não lista continua escolhido", () => {
  const html = seletorDeModelo({ modelos: MODELOS, escolhido: { provedor: "antigo", nome: "m" } });
  assert.deepEqual(opcoes(html, "modelo_provedor"), [
    "Escolha o provedor",
    "claude-bridge",
    "github-copilot",
    "antigo",
  ]);
  assert.match(html, /<option value="antigo" selected>/);
  assert.deepEqual(opcoes(html, "modelo_nome"), ["Escolha o modelo", "m (indisponível)"]);
});

test("com a lista em falha, os dois campos ficam desabilitados e o modelo mostra a mensagem (CA-13)", () => {
  const html = seletorDeModelo({ modelos: undefined, escolhido: NADA, mensagem: "outra mensagem" });
  assert.match(html, /name="modelo_provedor" data-provedor-do-modelo disabled>/);
  assert.match(html, /name="modelo_nome" disabled aria-invalid="true"/);
  assert.match(html, /<span class="msg-erro" id="campo-modelo-erro">não foi possível listar os modelos do pi<\/span>/);
  assert.doesNotMatch(html, /outra mensagem/);
});

test("o nome do modelo é escapado", () => {
  const html = opcoesDeModelo([], { provedor: "p", nome: '"><b>' });
  assert.match(html, /value="&#34;&#62;&#60;b&#62;"/);
});

test("o par só está disponível quando provedor e nome estão na lista", () => {
  assert.equal(modeloDisponivel(MODELOS, { provedor: "github-copilot", nome: "gpt-5" }), true);
  assert.equal(modeloDisponivel(MODELOS, { provedor: "github-copilot", nome: "claude-opus-5-5" }), false);
  assert.equal(modeloDisponivel(MODELOS, NADA), false);
});
