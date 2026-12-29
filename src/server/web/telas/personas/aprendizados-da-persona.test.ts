import assert from "node:assert/strict";
import { test } from "node:test";
import type { ListaDaMemoriaDaPersona } from "../../../system/api/contrato/personas.ts";
import { abaDeAprendizados, APRENDIZADOS_SEM_CARGA, type AprendizadosCarregados } from "./aprendizados-da-persona.ts";

const texto = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

const memoriaNaVersao = (versao: number): ListaDaMemoriaDaPersona => [
  { persona_id: 1, arquivo: "memoria.md", versao, conteudo: "x", origem: "usuario", em: "2026-12-14T10:00:00.000Z" },
];

const aprender = (versao: number, resto: Record<string, unknown> = {}) => ({
  tipo: "aprender" as const,
  id: versao,
  versao,
  aprendizado: "rodar só os testes afetados",
  justificativa: "o ciclo ficou mais rápido",
  demanda_id: "I-10",
  ticket_id: 3,
  execucao_id: "E-1",
  em: "2026-12-14T10:00:00.000Z",
  conteudo: "linha mantida\nregra <nova>",
  conteudo_anterior: "linha mantida\nregra antiga",
  ...resto,
});

const refletir = (id: number, resto: Record<string, unknown> = {}) => ({
  tipo: "refletir" as const,
  id,
  fato: "o teste lento travou",
  resultado: "perdi 10 minutos",
  conclusao: "rodar só os afetados",
  justificativa: "o log mostrou o gargalo",
  demanda_id: "I-10",
  em: "2026-12-13T10:00:00.000Z",
  lembrancas: 2,
  ...resto,
});

const aba = (itens: AprendizadosCarregados["itens"], resto: Partial<AprendizadosCarregados> = {}, versaoAtual = 4) =>
  abaDeAprendizados({ itens, pagina: 0, tem_mais: false, ...resto }, memoriaNaVersao(versaoAtual));

test("o aprender mostra o aprendizado, a justificativa, a origem com ticket e execução, o instante e a diferença para a versão anterior (CA-1)", () => {
  const html = aba([aprender(4)]);
  assert.match(texto(html), /Aprendizado: rodar só os testes afetados Justificativa: o ciclo ficou mais rápido/);
  assert.match(html, /<a href="\/demandas\/I-10">I-10\.T3<\/a> · execução E-1/);
  assert.match(html, /<time datetime="2026-12-14T10:00:00.000Z">/);
  assert.match(html, /<del>- regra antiga<\/del>\n<ins>\+ regra &#60;nova&#62;<\/ins>/);
  assert.doesNotMatch(html, /linha mantida<\/(del|ins)>/);
});

test("o aprender sem ticket, execução nem versão anterior mostra só a demanda", () => {
  const html = aba([
    aprender(4, { ticket_id: undefined, execucao_id: undefined, conteudo: undefined, conteudo_anterior: undefined }),
  ]);
  assert.match(html, /<a href="\/demandas\/I-10">I-10<\/a>/);
  assert.doesNotMatch(html, /execução|Diferença/);
  assert.match(aba([aprender(4, { conteudo_anterior: undefined })]), /<ins>\+ linha mantida<\/ins>/);
});

test("o refletir mostra o fato, o resultado, a conclusão, a justificativa, a origem, o instante e as lembranças (CA-2)", () => {
  const html = aba([refletir(7)]);
  assert.match(
    texto(html),
    /Fato: o teste lento travou Resultado: perdi 10 minutos Conclusão: rodar só os afetados Justificativa: o log mostrou o gargalo Lembrado 2 vezes/,
  );
  assert.match(html, /<a href="\/demandas\/I-10">I-10<\/a>/);
  assert.match(texto(aba([refletir(7, { lembrancas: 1 })])), /Lembrado 1 vez /);
});

test("a ordem recebida da API é mantida: o aprender de hoje antes do refletir de ontem (CA-3)", () => {
  const html = aba([aprender(4), refletir(7)]);
  assert.ok(html.indexOf("Aprendizado:") < html.indexOf("Fato:"));
});

test("o fato ativo tem Desfazer; o arquivado pelo usuário ou pela consolidação mostra a marca e perde o botão (CA-4, CA-7)", () => {
  assert.match(aba([refletir(7)]), /data-aprendizado="desfazer-fato" data-id="7">Desfazer</);
  const pelaConsolidacao = aba([refletir(7, { arquivado_por: "consolidacao" })]);
  assert.match(pelaConsolidacao, /arquivado pela consolidação/);
  assert.doesNotMatch(pelaConsolidacao, /desfazer-fato/);
  const peloUsuario = aba([refletir(7, { arquivado_por: "usuario" })]);
  assert.match(peloUsuario, /arquivado pelo usuário/);
  assert.doesNotMatch(peloUsuario, /desfazer-fato/);
});

test("o fato arquivado por compilação mostra a marca e perde o botão, e o compilado segue ativo (CA-3)", () => {
  const html = aba([refletir(8), refletir(7, { arquivado_por: "compilacao" })]);
  assert.match(html, /arquivado por compilação/);
  assert.match(html, /data-aprendizado="desfazer-fato" data-id="8">Desfazer</);
  assert.doesNotMatch(html, /data-id="7"/);
});

test("só o aprender que gerou a versão atual do memoria.md tem Desfazer (CA-5, CA-6)", () => {
  assert.match(aba([aprender(4)], {}, 4), /data-aprendizado="desfazer-aprendizado" data-id="4">Desfazer</);
  assert.doesNotMatch(aba([aprender(4)], {}, 5), /desfazer-aprendizado/);
  assert.doesNotMatch(
    abaDeAprendizados({ ...APRENDIZADOS_SEM_CARGA, itens: [aprender(4)] }, []),
    /desfazer-aprendizado/,
  );
});

test("o aprender sem versão anterior não tem Desfazer", () => {
  assert.doesNotMatch(aba([aprender(1, { conteudo_anterior: undefined })], {}, 1), /desfazer-aprendizado/);
});

test("sem aprender nem refletir, a aba diz que não há (CA-8)", () => {
  assert.match(abaDeAprendizados(APRENDIZADOS_SEM_CARGA, []), /Nenhum aprendizado ainda\./);
});

test("o Mostrar mais só aparece quando há mais itens (CA-9, CA-10)", () => {
  assert.match(aba([aprender(4)], { tem_mais: true }), /data-aprendizado="mais">Mostrar mais</);
  assert.doesNotMatch(aba([aprender(4)]), /Mostrar mais/);
});

test("o erro da última ação aparece, com ou sem itens (CA-11)", () => {
  assert.match(aba([refletir(7)], { erro: "o fato já está arquivado" }), /role="alert">o fato já está arquivado</);
  assert.match(aba([], { erro: "falhou" }), /role="alert">falhou<[\s\S]*Nenhum aprendizado ainda\./);
});

test("o aprender da conversa mostra a origem conversa e o id da sessão com link para a sessão, sem link de demanda (CA-3)", () => {
  const html = aba([aprender(4, { demanda_id: undefined, ticket_id: undefined, sessao_da_conversa: "S-9" })]);
  assert.match(html, /<a href="\/sessions\/S-9">conversa S-9<\/a> · execução E-1/);
  assert.doesNotMatch(html, /\/demandas\//);
});

test("o refletir da conversa mostra a origem conversa e o id da sessão com link para a sessão (CA-4)", () => {
  const html = aba([refletir(7, { demanda_id: undefined, sessao_da_conversa: "S-9" })]);
  assert.match(html, /<a href="\/sessions\/S-9">conversa S-9<\/a>/);
  assert.doesNotMatch(html, /\/demandas\//);
});

test("em leitura, os aprendizados não têm Desfazer e mantêm o Mostrar mais (CA-12)", () => {
  const html = abaDeAprendizados(
    { itens: [aprender(4), refletir(7)], pagina: 0, tem_mais: true },
    memoriaNaVersao(4),
    "somente-leitura",
  );
  assert.doesNotMatch(html, /data-aprendizado="desfazer|desfazer arquiva/);
  assert.match(html, /data-aprendizado="mais">Mostrar mais</);
});
