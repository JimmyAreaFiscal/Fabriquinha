import assert from "node:assert/strict";
import { test } from "node:test";
import type { Modelo, Persona } from "../../../../modulos/sessoes/publico.ts";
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

const MODELOS: Modelo[] = [
  { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  { provedor: "github-copilot", nome: "gpt-5" },
];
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
  const html = paginaDePersonas([desenvolvimento, revisao], NOVA, MODELOS);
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
  const html = paginaDePersonas([desenvolvimento, revisao], NOVA, MODELOS);
  assert.doesNotMatch(html, /aria-current/);
  assert.match(html, /<h2 id="titulo-do-formulario-da-persona">Nova persona<\/h2>/);
  assert.match(html, /Cadastrar persona/);
  assert.match(html, /data-cancelar/);
});

test("no detalhe, a persona aberta fica marcada na lista e o painel mostra a aba escolhida", () => {
  const html = paginaDePersonas(
    [desenvolvimento, revisao],
    { modo: "detalhe", dados: DADOS_DA_REVISAO, aba: "prompt" },
    MODELOS,
  );
  assert.match(html, /href="\/personas\/2" aria-current="true"/);
  assert.doesNotMatch(html, /href="\/personas\/1" aria-current/);
  assert.match(html, /<h2 id="titulo-da-persona">Revisão<\/h2>/);
  assert.match(html, /aria-selected="true" data-aba="prompt"/);
  assert.doesNotMatch(html, /data-persona novalidate/);
});

test("sem persona cadastrada a lista diz que não há, e o formulário continua", () => {
  const html = paginaDePersonas([], NOVA, MODELOS);
  assert.match(html, /Nenhuma persona cadastrada\./);
  assert.match(html, /name="prompt_base"/);
});

test("o formulário traz nome, papel, autor Git, modelo, effort e prompt base (CA-2)", () => {
  const html = paginaDePersonas(
    [],
    {
      modo: "formulario",
      rascunho: {
        nome: "Arquiteta",
        papel: "Desenha",
        autor_nome: "Arquiteta",
        autor_email: "arquiteta@fabriquinha.local",
        prompt_base: "Prompt <b>",
        modelo_provedor: "claude-bridge",
        modelo_nome: "claude-opus-5-5",
        effort: "high",
      },
      erros: SEM_ERROS,
    },
    MODELOS,
  );
  for (const campo of ["nome", "papel", "autor_nome", "autor_email"]) {
    assert.match(html, new RegExp(`<input type="text" id="[^"]+" name="${campo}"`));
  }
  assert.match(html, /name="nome" value="Arquiteta"/);
  assert.match(html, /name="autor_email" value="arquiteta@fabriquinha.local"/);
  assert.match(html, /<option value="claude-bridge" selected>/);
  assert.match(html, /<option value="claude-opus-5-5" selected>/);
  assert.doesNotMatch(html, /name="modelo"/);
  assert.doesNotMatch(html, /type="submit"[^>]*disabled/);
  assert.match(html, /<option value="high" selected>high<\/option>/);
  assert.match(html, /<option value="off">off<\/option>/);
  assert.match(html, />Prompt &#60;b&#62;<\/textarea>/);
});

test("editar uma persona preenche o formulário, trava o nome, marca a persona e oferece cancelar", () => {
  const html = paginaDePersonas(
    [desenvolvimento],
    {
      modo: "formulario",
      rascunho: rascunhoDaPersona(desenvolvimento),
      erros: SEM_ERROS,
      editando: desenvolvimento,
    },
    MODELOS,
  );
  assert.match(html, /<h2 id="titulo-do-formulario-da-persona">Editar Desenvolvimento<\/h2>/);
  assert.match(html, /href="\/personas\/1" aria-current="true"/);
  assert.match(html, /name="nome" value="Desenvolvimento" readonly/);
  assert.match(html, /<option value="claude-sonnet-5-5" selected>/);
  assert.match(html, /<option value="medium" selected>/);
  assert.match(html, /data-cancelar/);
  assert.match(html, /Salvar persona/);
});

test("o erro da API aparece ao lado do campo de e-mail, e só dele (CA-4)", () => {
  const erros = errosDoZod("✖ e-mail do autor Git inválido, use o formato nome@dominio\n  → at autor_git.email");
  const html = paginaDePersonas(
    [],
    { modo: "formulario", rascunho: { ...RASCUNHO_VAZIO, autor_email: "sem-arroba" }, erros },
    MODELOS,
  );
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
  const html = paginaDePersonas([], { modo: "formulario", rascunho: RASCUNHO_VAZIO, erros }, MODELOS);
  assert.match(html, /name="modelo_nome"[^>]*aria-invalid="true"/);
  assert.match(html, />Too small<\/span>/);
  assert.match(html, /name="effort" aria-invalid="true"/);
});

test("a persona com o par fora da lista mostra o modelo indisponível, com o erro do campo (CA-5, CA-6)", () => {
  const gravada: Persona = { ...desenvolvimento, modelo: { provedor: "claude-bridge", nome: "claude-antigo" } };
  const erros = errosDoZod("✖ escolha um modelo disponível\n  → at modelo");
  const html = paginaDePersonas(
    [gravada],
    { modo: "formulario", rascunho: rascunhoDaPersona(gravada), erros, editando: gravada },
    MODELOS,
  );
  assert.match(html, /<option value="claude-antigo" selected>claude-antigo \(indisponível\)<\/option>/);
  assert.match(html, />escolha um modelo disponível<\/span>/);
});

test("sem a lista de modelos do pi, o formulário avisa e o salvar fica desabilitado (CA-13)", () => {
  const html = paginaDePersonas([], NOVA, undefined);
  assert.match(html, />não foi possível listar os modelos do pi<\/span>/);
  assert.match(html, /type="submit" class="btn btn-primario" disabled>Cadastrar persona/);
});

test("o corpo da API leva o modelo em provedor e nome e o autor Git aninhado", () => {
  const corpo = corpoDaPersona({ ...rascunhoDaPersona(desenvolvimento), modelo_nome: "ns/modelo" });
  assert.deepEqual(corpo, {
    nome: "Desenvolvimento",
    papel: "Planeja e implementa",
    autor_git: { nome: "Desenvolvimento", email: "desenvolvimento@fabriquinha.local" },
    prompt_base: "Você <desenvolve>.",
    modelo: { provedor: "claude-bridge", nome: "ns/modelo" },
    effort: "medium",
  });
});

test("o rascunho do formulário lê cada campo e trata o ausente como vazio", () => {
  const dados = new FormData();
  dados.set("nome", "Arquiteta");
  dados.set("effort", "high");
  assert.deepEqual(rascunhoDoFormulario(dados), { ...RASCUNHO_VAZIO, nome: "Arquiteta", effort: "high" });
  assert.equal(rascunhoDoFormulario(dados).papel, "");
});

const revisaoDeletada: Persona = { ...revisao, deletada_em: "2026-12-29T12:00:00.000Z" };

test("a lista das ativas oferece ver as deletadas (CA-9)", () => {
  const html = paginaDePersonas([desenvolvimento], NOVA, MODELOS);
  assert.match(html, /<a class="btn" href="\/personas\?situacao=deletadas">Ver Personas Deletadas<\/a>/);
  assert.doesNotMatch(html, /Deletada em|Ver Personas Ativas/);
});

test("a lista das deletadas mostra a data de cada uma e oferece voltar às ativas (CA-9, CA-11)", () => {
  const html = paginaDePersonas([revisaoDeletada], undefined, undefined, "deletadas");
  assert.match(html, /<h1>Personas deletadas<\/h1>/);
  assert.match(html, /<a class="btn" href="\/personas">Ver Personas Ativas<\/a>/);
  assert.match(texto(html), /Revisão Deletada em 29\/12/);
  assert.doesNotMatch(html, /Ver Personas Deletadas|papel-da-persona/);
});

test("sem persona deletada, a página diz que não há e não mostra painel (CA-10)", () => {
  const html = paginaDePersonas([], undefined, undefined, "deletadas");
  assert.match(html, /Nenhuma persona deletada\./);
  assert.doesNotMatch(html, /painel-da-persona|Nenhuma persona cadastrada/);
});
