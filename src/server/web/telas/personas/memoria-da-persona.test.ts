import assert from "node:assert/strict";
import { test } from "node:test";
import type { ListaDaMemoriaDaPersona } from "../../../system/api/contrato/personas.ts";
import { abaDaMemoria, type EdicaoDaMemoria } from "./memoria-da-persona.ts";

const texto = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

type EstadoDaMemoria = Partial<EdicaoDaMemoria> & { persona: string; arquivos: ListaDaMemoriaDaPersona };

const secaoDaMemoria = ({ persona, arquivos, ...resto }: EstadoDaMemoria): string =>
  abaDaMemoria(persona, arquivos, {
    entradas: [],
    reprocessamentos: [],
    ...resto,
  });

const EM_MEMORIA = "2026-12-10T12:30:00.000Z";
const versao = (numero: number, resto: Partial<ListaDaMemoriaDaPersona[number]> = {}) => ({
  persona_id: 1,
  arquivo: "memoria.md",
  versao: numero,
  conteudo: `texto ${String(numero)}`,
  origem: "usuario" as const,
  em: EM_MEMORIA,
  ...resto,
});
const memoria = (resto: Partial<EstadoDaMemoria> = {}): EstadoDaMemoria => ({
  persona: "Desenvolvimento",
  arquivos: [],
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
  assert.match(html, /data-abrir="memoria.md"/);
  assert.match(texto(html), /memoria.md Rodar o &#60;check&#62; 2 usuario \d\d\/\d\d \d\d:\d\d/);
  assert.match(html, /<time datetime="2026-12-10T12:30:00.000Z">/);
  assert.doesNotMatch(html, /segunda linha/);
  assert.match(texto(html), /commits.md texto 1 1 reversao \(versão 1\)/);
  assert.match(texto(html), /sem.md 4 usuario/);
  assert.doesNotMatch(html, /Nenhum arquivo na memória/);
});

test("sem arquivo a memória diz que não há e oferece o editor do memoria.md vazio, sem arquivo novo", () => {
  const html = secaoDaMemoria(memoria());
  assert.match(html, /Nenhum arquivo na memória\./);
  assert.match(html, /data-memoria-editar="memoria.md"/);
  assert.doesNotMatch(html, /data-memoria-novo|Novo arquivo|Criar arquivo/);
});

test("a origem reprocessamento leva link para a demanda (CA-6)", () => {
  const html = secaoDaMemoria(memoria({ arquivos: [versao(3, { origem: "reprocessamento", referencia: "I-12" })] }));
  assert.match(html, /reprocessamento <a href="\/demandas\/I-12">I-12<\/a>/);
});

test("o arquivo aberto mostra o conteúdo editável, Salvar, sem Apagar, e as versões com Reverter nas anteriores (CA-2, CA-4, CA-5)", () => {
  const html = secaoDaMemoria(
    memoria({
      arquivos: [versao(3)],
      aberto: {
        arquivo: "memoria.md",
        conteudo: "texto 3 <b>",
        historico: [versao(1), versao(2, { conteudo: undefined }), versao(3, { origem: "reversao", referencia: "1" })],
      },
    }),
  );
  assert.match(html, /<form class="form" data-memoria-editar="memoria.md"/);
  assert.match(html, /<textarea[^>]*name="conteudo"[^>]*>texto 3 &#60;b&#62;<\/textarea>/);
  assert.doesNotMatch(html, /data-apagar|Apagar|Novo arquivo/);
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
        arquivo: "memoria.md",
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

test("em leitura, o arquivo aberto mostra o conteúdo e o histórico, sem editor nem Reverter (CA-12)", () => {
  const aberto = {
    arquivo: "memoria.md",
    historico: [versao(1), versao(2)],
    conteudo: "texto <2>",
  };
  const html = abaDaMemoria(
    "Desenvolvimento",
    [versao(2)],
    { entradas: [], reprocessamentos: [], aberto },
    "somente-leitura",
  );
  assert.match(html, /<pre class="prompt-da-persona">texto &#60;2&#62;<\/pre>/);
  assert.match(html, /data-abrir="memoria.md"/);
  assert.match(html, /Histórico de memoria\.md[\s\S]*versão 1/);
  assert.doesNotMatch(html, /<textarea|data-memoria-editar|data-reverter|type="submit"/);
});

test("em leitura, sem arquivo não há editor de memoria.md novo (CA-12)", () => {
  const html = abaDaMemoria("Desenvolvimento", [], { entradas: [], reprocessamentos: [] }, "somente-leitura");
  assert.match(html, /Nenhum arquivo na memória\./);
  assert.doesNotMatch(html, /<textarea|data-memoria-editar/);
});
