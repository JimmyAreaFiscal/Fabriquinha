import assert from "node:assert/strict";
import { test } from "node:test";
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasPorPersona } from "../../../system/api/contrato/metricas.ts";
import type { PersonaComHistorico } from "../../../system/api/contrato/personas.ts";
import { errosDoZod } from "../configuracao/configuracao.ts";
import {
  corpoDaPersona,
  paginaDaPersona,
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

test("a lista traz nome com link, papel, autor Git, modelo e effort de cada persona (CA-1)", () => {
  const html = paginaDePersonas([desenvolvimento, revisao], { rascunho: RASCUNHO_VAZIO, erros: SEM_ERROS });
  assert.match(html, /href="\/personas\/1">Desenvolvimento</);
  assert.match(html, /href="\/personas\/2">Revisão</);
  assert.match(
    texto(html),
    /Nome Papel Autor Git Modelo Effort Desenvolvimento Planeja e implementa Desenvolvimento &lt;desenvolvimento@fabriquinha.local&gt; claude-bridge\/claude-sonnet-5-5 medium Editar/,
  );
  assert.match(html, /data-editar="2"/);
  assert.match(html, /<h2>Nova persona<\/h2>/);
  assert.match(html, /Cadastrar persona/);
  assert.doesNotMatch(html, /data-cancelar/);
});

test("sem persona cadastrada a lista diz que não há, e o formulário continua", () => {
  const html = paginaDePersonas([], { rascunho: RASCUNHO_VAZIO, erros: SEM_ERROS });
  assert.match(html, /Nenhuma persona cadastrada\./);
  assert.match(html, /name="prompt_base"/);
});

test("o formulário traz nome, papel, autor Git, modelo, effort e prompt base (CA-2)", () => {
  const html = paginaDePersonas([], {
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

test("editar uma persona preenche o formulário, trava o nome e oferece cancelar", () => {
  const html = paginaDePersonas([desenvolvimento], {
    rascunho: rascunhoDaPersona(desenvolvimento),
    erros: SEM_ERROS,
    editando: desenvolvimento,
  });
  assert.match(html, /<h2>Editar Desenvolvimento<\/h2>/);
  assert.match(html, /name="nome" value="Desenvolvimento" readonly/);
  assert.match(html, /name="modelo" value="claude-bridge\/claude-sonnet-5-5"/);
  assert.match(html, /<option value="medium" selected>/);
  assert.match(html, /data-cancelar/);
  assert.match(html, /Salvar persona/);
});

test("o erro da API aparece ao lado do campo de e-mail, e só dele (CA-4)", () => {
  const erros = errosDoZod("✖ e-mail do autor Git inválido, use o formato nome@dominio\n  → at autor_git.email");
  const html = paginaDePersonas([], { rascunho: { ...RASCUNHO_VAZIO, autor_email: "sem-arroba" }, erros });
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
  const html = paginaDePersonas([], { rascunho: RASCUNHO_VAZIO, erros });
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

const comHistorico: PersonaComHistorico = {
  ...desenvolvimento,
  historico: [
    { campo: "effort", valor_anterior: "medium", valor_novo: "high", alterada_em: "2026-12-10T12:30:00.000Z" },
  ],
};
const uso: MetricasPorPersona[number]["uso"] = {
  execucoes: 0,
  falhas: 0,
  duracaoMs: 0,
  tokens: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, total: 0 },
  custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
  textoDoCusto: "US$ 0,00",
};
const metricas: MetricasPorPersona[number] = {
  persona_id: 1,
  nome: "Desenvolvimento",
  papel: "Planeja e implementa",
  media_das_notas_do_pr: 3,
  prs_reprovados: 0,
  reprovacoes_no_planejamento: 1,
  reprovacoes_tecnicas: 2,
  devolucoes_do_auditor: 1,
  uso,
};
const PERIODO = { de: "2026-01", ate: "2026-12" };

test("a persona mostra o histórico campo antigo → novo com o instante, e as métricas dela (CA-3)", () => {
  const html = paginaDaPersona(comHistorico, metricas, PERIODO);
  assert.match(html, /<time datetime="2026-12-10T12:30:00.000Z">/);
  assert.match(texto(html), /effort medium → high/);
  assert.match(texto(html), /Autor Git Desenvolvimento &lt;desenvolvimento@fabriquinha.local&gt;/);
  assert.match(
    texto(html),
    /Modelo claude-bridge \/ claude-sonnet-5-5 Effort medium Prompt base Você &#60;desenvolve&#62;\./,
  );
  assert.match(texto(html), /2026-01 a 2026-12/);
  assert.match(
    texto(html),
    /Nota média do PR PRs reprovados Reprovações no planejamento Reprovações técnicas Devoluções do Auditor Tokens Custo 3,0 0 1 2 1 0 US\$ 0,00/,
  );
  assert.doesNotMatch(texto(html), /Persona Papel/);
  assert.match(html, /href="\/personas"/);
});

test("a persona sem troca nem métrica no período diz que não há", () => {
  const html = paginaDaPersona({ ...comHistorico, historico: [] }, undefined, PERIODO);
  assert.match(html, /Nenhuma alteração desde o cadastro\./);
  assert.match(html, /Sem métricas no período\./);
});
