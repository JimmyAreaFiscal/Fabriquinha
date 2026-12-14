import assert from "node:assert/strict";
import { test } from "node:test";
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import { errosDoZod } from "../configuracao/configuracao.ts";
import type { DadosDaPersona } from "./detalhe-da-persona.ts";
import {
  corpoDaPersona,
  paginaDePersonas,
  RASCUNHO_VAZIO,
  rascunhoDaPersona,
  rascunhoDoFormulario,
} from "./personas.ts";

const texto = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

const desenvolvimento: Persona = {
  id: 1,
  nome: "Desenvolvimento",
  papel: "Planeja e implementa",
  autor_git: { nome: "Desenvolvimento", email: "desenvolvimento@fabriquinha.local" },
  prompt_base: "Você <desenvolve>.",
  modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  effort: "medium",
};
const revisao: Persona = { ...desenvolvimento, id: 2, nome: "Revisão", papel: "Revisa", effort: "high" };

const SEM_ERROS = new Map<string, string[]>();
const NOVA = { modo: "formulario", rascunho: RASCUNHO_VAZIO, erros: SEM_ERROS } as const;
const DADOS_DA_REVISAO: DadosDaPersona = {
  persona: { ...revisao, historico: [] },
  memoria: [],
  projetos: [],
  metricas: undefined,
  periodo: { de: "2026-01", ate: "2026-12" },
};

test("a lista traz o rosto, o nome e o papel de cada persona, com link para a página dela (CA-1)", () => {
  const html = paginaDePersonas([desenvolvimento, revisao], NOVA);
  assert.match(html, /<h1>Personas<\/h1>/);
  assert.match(html, /<ul class="lista-de-personas" aria-label="Personas">/);
  assert.match(html, /<a class="item-da-persona" href="\/personas\/1">/);
  assert.match(html, /<a class="item-da-persona" href="\/personas\/2">/);
  assert.match(texto(html), /Desenvolvimento Planeja e implementa Revisão Revisa/);
  assert.match(
    html,
    /<img class="avatar-persona avatar-na-lista" src="\/api\/personas\/1\/rosto.svg" alt="Rosto de Desenvolvimento">/,
  );
  assert.match(html, /class="papel-do-item" title="Planeja e implementa"/);
  assert.match(html, /data-nova-persona/);
});

test("ao cadastrar uma nova, nenhuma persona fica marcada e o painel é o formulário com cancelar", () => {
  const html = paginaDePersonas([desenvolvimento, revisao], NOVA);
  assert.doesNotMatch(html, /aria-current/);
  assert.match(html, /<h2 id="titulo-do-formulario-da-persona">Nova persona<\/h2>/);
  assert.match(html, /Cadastrar persona/);
  assert.match(html, /data-cancelar/);
});

test("no detalhe, a persona aberta fica marcada na lista e o painel mostra a aba escolhida", () => {
  const html = paginaDePersonas([desenvolvimento, revisao], {
    modo: "detalhe",
    dados: DADOS_DA_REVISAO,
    aba: "prompt",
  });
  assert.match(html, /href="\/personas\/2" aria-current="true"/);
  assert.doesNotMatch(html, /href="\/personas\/1" aria-current/);
  assert.match(html, /<h2 id="titulo-da-persona">Revisão<\/h2>/);
  assert.match(html, /aria-selected="true" data-aba="prompt"/);
  assert.doesNotMatch(html, /data-persona novalidate/);
});

test("sem persona cadastrada a lista diz que não há, e o formulário continua", () => {
  const html = paginaDePersonas([], NOVA);
  assert.match(html, /Nenhuma persona cadastrada\./);
  assert.match(html, /name="prompt_base"/);
});

test("o formulário traz nome, papel, autor Git, modelo, effort e prompt base (CA-2)", () => {
  const html = paginaDePersonas([], {
    modo: "formulario",
    rascunho: {
      nome: "Arquiteta",
      papel: "Desenha",
      autor_nome: "Arquiteta",
      autor_email: "arquiteta@fabriquinha.local",
      prompt_base: "Prompt <b>",
      modelo: "claude-bridge/claude-opus-5-5",
      effort: "high",
    },
    erros: SEM_ERROS,
  });
  for (const campo of ["nome", "papel", "autor_nome", "autor_email", "modelo"]) {
    assert.match(html, new RegExp(`<input type="text" id="[^"]+" name="${campo}"`));
  }
  assert.match(html, /name="nome" value="Arquiteta"/);
  assert.match(html, /name="autor_email" value="arquiteta@fabriquinha.local"/);
  assert.match(html, /name="modelo" value="claude-bridge\/claude-opus-5-5"/);
  assert.match(html, /<option value="high" selected>high<\/option>/);
  assert.match(html, /<option value="off">off<\/option>/);
  assert.match(html, />Prompt &#60;b&#62;<\/textarea>/);
});

test("editar uma persona preenche o formulário, trava o nome, marca a persona e oferece cancelar", () => {
  const html = paginaDePersonas([desenvolvimento], {
    modo: "formulario",
    rascunho: rascunhoDaPersona(desenvolvimento),
    erros: SEM_ERROS,
    editando: desenvolvimento,
  });
  assert.match(html, /<h2 id="titulo-do-formulario-da-persona">Editar Desenvolvimento<\/h2>/);
  assert.match(html, /href="\/personas\/1" aria-current="true"/);
  assert.match(html, /name="nome" value="Desenvolvimento" readonly/);
  assert.match(html, /name="modelo" value="claude-bridge\/claude-sonnet-5-5"/);
  assert.match(html, /<option value="medium" selected>/);
  assert.match(html, /data-cancelar/);
  assert.match(html, /Salvar persona/);
});

test("o erro da API aparece ao lado do campo de e-mail, e só dele (CA-4)", () => {
  const erros = errosDoZod("✖ e-mail do autor Git inválido, use o formato nome@dominio\n  → at autor_git.email");
  const html = paginaDePersonas([], {
    modo: "formulario",
    rascunho: { ...RASCUNHO_VAZIO, autor_email: "sem-arroba" },
    erros,
  });
  assert.match(html, /name="autor_email" value="sem-arroba" aria-invalid="true"/);
  assert.match(
    html,
    /<span class="msg-erro" id="[^"]+">e-mail do autor Git inválido, use o formato nome@dominio<\/span>/,
  );
  assert.equal(html.match(/msg-erro/g)?.length, 1);
  assert.doesNotMatch(html, /name="autor_nome"[^>]*aria-invalid/);
});

test("o erro do modelo e do effort aparecem nos campos deles", () => {
  const erros = errosDoZod("✖ Too small\n  → at modelo.nome\n✖ Invalid option\n  → at effort");
  const html = paginaDePersonas([], { modo: "formulario", rascunho: RASCUNHO_VAZIO, erros });
  assert.match(html, /name="modelo"[^>]*aria-invalid="true"/);
  assert.match(html, /name="effort" aria-invalid="true"/);
});

test("o corpo da API parte o modelo na primeira barra e leva o autor Git aninhado", () => {
  const corpo = corpoDaPersona({
    ...rascunhoDaPersona(desenvolvimento),
    modelo: " claude-bridge/ns/modelo ",
  });
  assert.deepEqual(corpo, {
    nome: "Desenvolvimento",
    papel: "Planeja e implementa",
    autor_git: { nome: "Desenvolvimento", email: "desenvolvimento@fabriquinha.local" },
    prompt_base: "Você <desenvolve>.",
    modelo: { provedor: "claude-bridge", nome: "ns/modelo" },
    effort: "medium",
  });
  assert.deepEqual(corpoDaPersona({ ...RASCUNHO_VAZIO, modelo: "sem-barra" }).modelo, {
    provedor: "sem-barra",
    nome: "",
  });
});

test("o rascunho do formulário lê cada campo e trata o ausente como vazio", () => {
  const dados = new FormData();
  dados.set("nome", "Arquiteta");
  dados.set("effort", "high");
  assert.deepEqual(rascunhoDoFormulario(dados), { ...RASCUNHO_VAZIO, nome: "Arquiteta", effort: "high" });
  assert.equal(rascunhoDoFormulario(dados).papel, "");
});
