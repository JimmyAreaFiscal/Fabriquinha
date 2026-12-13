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
  secaoDaMemoria,
  type EstadoDaMemoria,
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
  assert.match(texto(html), /Desenvolvimento Planeja e implementa 3,0 0 1 2 1 0 US\$ 0,00/);
  assert.match(html, /href="\/personas"/);
  assert.match(html, /<div data-memoria><\/div>/);
});

test("a persona sem troca nem métrica no período diz que não há", () => {
  const html = paginaDaPersona({ ...comHistorico, historico: [] }, undefined, PERIODO);
  assert.match(html, /Nenhuma alteração desde o cadastro\./);
  assert.match(html, /Sem métricas no período\./);
});

const EM_MEMORIA = "2026-12-10T12:30:00.000Z";
const versao = (numero: number, resto: Partial<EstadoDaMemoria["arquivos"][number]> = {}) => ({
  persona_id: 1,
  arquivo: "testes.md",
  versao: numero,
  conteudo: `texto ${String(numero)}`,
  origem: "usuario" as const,
  em: EM_MEMORIA,
  ...resto,
});
const memoria = (resto: Partial<EstadoDaMemoria> = {}): EstadoDaMemoria => ({
  persona: "Desenvolvimento",
  arquivos: [],
  entradas: [],
  reprocessamentos: [],
  novo: { arquivo: "", conteudo: "" },
  ...resto,
});

test("a lista da memória traz nome, primeira linha, versão, origem e instante (CA-1)", () => {
  const html = secaoDaMemoria(
    memoria({
      arquivos: [
        versao(2, { conteudo: "Rodar o <check>\nsegunda linha" }),
        versao(1, { arquivo: "commits.md", origem: "reversao", referencia: "1" }),
        versao(4, { arquivo: "sem.md", conteudo: undefined }),
      ],
    }),
  );
  assert.match(html, /data-abrir="testes.md"/);
  assert.match(texto(html), /testes.md Rodar o &#60;check&#62; 2 usuario \d\d\/\d\d \d\d:\d\d/);
  assert.match(html, /<time datetime="2026-12-10T12:30:00.000Z">/);
  assert.doesNotMatch(html, /segunda linha/);
  assert.match(texto(html), /commits.md texto 1 1 reversao \(versão 1\)/);
  assert.match(texto(html), /sem.md 4 usuario/);
  assert.doesNotMatch(html, /Nenhum arquivo na memória/);
});

test("sem arquivo a memória diz que não há, e o formulário de arquivo novo continua", () => {
  const html = secaoDaMemoria(memoria());
  assert.match(html, /Nenhum arquivo na memória\./);
  assert.match(html, /data-memoria-novo/);
  assert.doesNotMatch(html, /data-memoria-editar/);
});

test("a origem reprocessamento leva link para a demanda (CA-6)", () => {
  const html = secaoDaMemoria(memoria({ arquivos: [versao(3, { origem: "reprocessamento", referencia: "I-12" })] }));
  assert.match(html, /reprocessamento <a href="\/demandas\/I-12">I-12<\/a>/);
});

test("o arquivo aberto mostra o conteúdo editável, Salvar, Apagar e as versões com Reverter nas anteriores (CA-2, CA-4, CA-5)", () => {
  const html = secaoDaMemoria(
    memoria({
      arquivos: [versao(3)],
      aberto: {
        arquivo: "testes.md",
        conteudo: "texto 3 <b>",
        historico: [versao(1), versao(2, { conteudo: undefined }), versao(3, { origem: "reversao", referencia: "1" })],
      },
    }),
  );
  assert.match(html, /<form class="form" data-memoria-editar="testes.md"/);
  assert.match(html, /<textarea[^>]*name="conteudo"[^>]*>texto 3 &#60;b&#62;<\/textarea>/);
  assert.match(html, /data-apagar="testes.md">Apagar</);
  assert.match(html, />Salvar</);
  assert.match(html, /data-reverter="1">Reverter</);
  assert.match(html, /data-reverter="2">Reverter</);
  assert.doesNotMatch(html, /data-reverter="3"/);
  assert.match(texto(html), /versão 3 reversao \(versão 1\)/);
  assert.match(html, /<pre>texto 1<\/pre>/);
  assert.match(html, /<pre>apagado<\/pre>/);
  assert.ok(html.indexOf("versão 3") < html.indexOf("versão 1"));
  assert.doesNotMatch(html, /msg-erro/);
});

test("o erro da API de salvar e o de reverter aparecem junto do que os causou", () => {
  const html = secaoDaMemoria(
    memoria({
      aberto: {
        arquivo: "testes.md",
        conteudo: "",
        historico: [versao(1)],
        erro: "o conteúdo não pode ser vazio",
        erroDaReversao: "a versão 9 não existe",
      },
    }),
  );
  assert.match(html, /id="memoria-editar-conteudo-erro">o conteúdo não pode ser vazio</);
  assert.match(html, /aria-describedby="memoria-editar-conteudo-erro"/);
  assert.match(html, /id="memoria-editar-reversao-erro">a versão 9 não existe</);
});

test("o nome inválido aparece ao lado do campo de nome, com o que foi digitado (CA-9)", () => {
  const html = secaoDaMemoria(
    memoria({ novo: { arquivo: "Notas Gerais.md", conteudo: "x", erro: "nome inválido: use letras minúsculas" } }),
  );
  assert.match(html, /name="arquivo" value="Notas Gerais.md"[^>]*aria-invalid="true"/);
  assert.match(
    html,
    /<span class="msg-erro" id="memoria-novo-arquivo-erro">nome inválido: use letras minúsculas<\/span>/,
  );
  assert.match(html, />x<\/textarea>/);
  assert.match(html, />Criar arquivo</);
});

const entrada = (id: number, resto: object = {}) => ({
  id,
  persona_id: 1,
  fonte: "aprendizado" as const,
  texto: `texto ${String(id)}`,
  demanda_id: "I-7",
  em: EM_MEMORIA,
  ...resto,
});

test("as pendentes mostram fonte, texto, instante e link para a rodada, o ticket ou a demanda; as incorporadas ficam recolhidas (CA-7)", () => {
  const html = secaoDaMemoria(
    memoria({
      entradas: [
        entrada(1, { fonte: "reprovacao_gate", rodada_id: 1, texto: "faltou <teste>" }),
        entrada(2, { rodada_id: 1, ticket_id: 3 }),
        entrada(3, { fonte: "reprovacao_gate" }),
        entrada(4, { reprocessamento_id: 9 }),
      ],
    }),
  );
  const [pendentes = "", incorporadas = ""] = html.split('<details class="entradas-incorporadas">');
  assert.match(
    pendentes,
    /<code>reprovacao_gate<\/code>.*<a href="\/demandas\/I-7#I-7.R1">I-7.R1<\/a><pre>faltou &#60;teste&#62;<\/pre>/,
  );
  assert.match(pendentes, /<code>aprendizado<\/code>.*<a href="\/demandas\/I-7#I-7.T3">I-7.T3<\/a><pre>texto 2<\/pre>/);
  assert.match(pendentes, /<a href="\/demandas\/I-7">I-7<\/a><pre>texto 3<\/pre>/);
  assert.match(pendentes, /<time datetime="2026-12-10T12:30:00.000Z">/);
  assert.doesNotMatch(pendentes, /texto 4/);
  assert.match(incorporadas, /Incorporadas \(1\).*texto 4/);
});

test("sem pendentes a seção diz que não há, e as incorporadas contam zero", () => {
  const html = secaoDaMemoria(memoria());
  assert.match(html, /Nenhuma entrada pendente\./);
  assert.match(html, /Incorporadas \(0\)/);
  assert.match(html, /Nenhum reprocessamento\./);
});

test("os reprocessamentos mostram persona, resultado, demanda e o motivo da falha (CA-8)", () => {
  const html = secaoDaMemoria(
    memoria({
      reprocessamentos: [
        { id: 1, persona_id: 1, demanda_id: "I-7", resultado: "sucesso", em: EM_MEMORIA },
        { id: 2, persona_id: 1, demanda_id: "I-8", resultado: "falha", motivo: "pi saiu com <1>", em: EM_MEMORIA },
      ],
    }),
  );
  assert.match(
    texto(html),
    /Desenvolvimento Sucesso I-7 \d\d\/\d\d \d\d:\d\d Desenvolvimento Falhou I-8 pi saiu com &#60;1&#62;/,
  );
  assert.match(html, /<a href="\/demandas\/I-8">I-8<\/a>/);
});
