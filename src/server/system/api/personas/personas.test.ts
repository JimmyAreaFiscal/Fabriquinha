import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { instalarPiFalso, type PassoPi } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
import { Persona } from "../../../../modulos/sessoes/publico.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const dirDoPiFalso = mkdtempSync(join(tmpdir(), "fabriquinha-personas-"));
after(() => {
  rmSync(dirDoPiFalso, { recursive: true, force: true });
});
const piFalso = instalarPiFalso(dirDoPiFalso);
const PI_COM_OS_MODELOS: PassoPi[] = [
  {
    listaDeModelos: {
      tabela:
        "provider       model              context  max-out  thinking  images\n" +
        "claude-bridge  claude-opus-5-5    200K     64K      yes       yes\n" +
        "claude-bridge  claude-sonnet-5-5  200K     64K      yes       yes\n",
    },
  },
];
piFalso.roteirizar(PI_COM_OS_MODELOS);

const personaNova = {
  nome: "Testes",
  papel: "escreve os testes",
  autor_git: { nome: "Testes", email: "testes@fabriquinha.local" },
  prompt_base: "Você escreve testes.",
  modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
  effort: "low",
};

test("GET /api/personas lista as personas padrão com modelo e effort", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas");
  assert.equal(r.status, 200);
  const personas = ListaDePersonas.parse(r.json());
  assert.deepEqual(
    personas.map(({ nome, modelo, effort }) => [nome, `${modelo.provedor}/${modelo.nome}`, effort]),
    [
      ["Desenvolvimento", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Revisão", "claude-bridge/claude-opus-5-5", "medium"],
      ["Encerramento", "claude-bridge/claude-sonnet-5-5", "low"],
      ["Johnny Dev", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Ruth Tech Lead", "claude-bridge/claude-sonnet-5-5", "medium"],
      ["Amanda QA", "claude-bridge/claude-opus-5-5", "medium"],
      ["Montesquieu Revisor", "claude-bridge/claude-opus-5-5", "medium"],
      ["Fátima", "claude-bridge/claude-sonnet-5-5", "low"],
    ],
  );
  assert.equal((await pedir("/api/personas", { cookie: false })).status, 401);
});

test("POST /api/personas cadastra a persona, que passa a constar na lista e no GET por id", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const criada = await pedir("/api/personas", { metodo: "POST", corpo: personaNova });
  assert.equal(criada.status, 200);
  const persona = Persona.parse(criada.json());
  assert.equal(persona.nome, "Testes");
  const lida = PersonaComHistorico.parse((await pedir(`/api/personas/${String(persona.id)}`)).json());
  assert.deepEqual(lida, { ...persona, historico: [] });
  const nomes = ListaDePersonas.parse((await pedir("/api/personas")).json()).map(({ nome }) => nome);
  assert.ok(nomes.includes("Testes"));
});

test("CA-12: POST /api/personas com e-mail sem arroba responde 400 citando o e-mail e não cadastra", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas", {
    metodo: "POST",
    corpo: { ...personaNova, autor_git: { nome: "Testes", email: "sem-arroba" } },
  });
  assert.equal(r.status, 400);
  assert.match(r.json<{ erro: string }>().erro, /e-mail/);
  const nomes = ListaDePersonas.parse((await pedir("/api/personas")).json()).map(({ nome }) => nome);
  assert.ok(!nomes.includes("Testes"));
});

test("CA-13: POST /api/personas com o nome de uma persona existente é recusado citando o nome repetido", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas", { metodo: "POST", corpo: { ...personaNova, nome: "Revisão" } });
  assert.equal(r.status, 409);
  assert.match(r.json<{ erro: string }>().erro, /nome repetido/);
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
});

test("CA-7: PATCH /api/personas/:id troca o modelo mantendo id e nome, e o GET traz a troca no histórico", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const [desenvolvimento] = ListaDePersonas.parse((await pedir("/api/personas")).json());
  assert.ok(desenvolvimento);
  const alterada = await pedir(`/api/personas/${String(desenvolvimento.id)}`, {
    metodo: "PATCH",
    corpo: { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } },
  });
  assert.equal(alterada.status, 200);
  const persona = Persona.parse(alterada.json());
  assert.deepEqual([persona.id, persona.nome], [desenvolvimento.id, "Desenvolvimento"]);
  const { historico, modelo } = PersonaComHistorico.parse(
    (await pedir(`/api/personas/${String(desenvolvimento.id)}`)).json(),
  );
  assert.equal(modelo.nome, "claude-opus-5-5");
  assert.equal(historico.length, 1);
  assert.deepEqual(
    { ...historico[0], alterada_em: undefined },
    {
      campo: "modelo",
      valor_anterior: "claude-bridge/claude-sonnet-5-5",
      valor_novo: "claude-bridge/claude-opus-5-5",
      alterada_em: undefined,
    },
  );
  assert.ok(!Number.isNaN(Date.parse(String(historico[0]?.alterada_em))));
});

test("I-437 CA-7: POST e PATCH com um par fora de pi --list-models dão 400 'o modelo <provedor>/<nome> não existe no pi' e nada muda", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const inexistente = { provedor: "claude-bridge", nome: "nao-existe" };
  const criada = await pedir("/api/personas", { metodo: "POST", corpo: { ...personaNova, modelo: inexistente } });
  assert.equal(criada.status, 400);
  assert.match(criada.json<{ erro: string }>().erro, /o modelo claude-bridge\/nao-existe não existe no pi/);
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
  const alterada = await pedir("/api/personas/1", { metodo: "PATCH", corpo: { modelo: inexistente } });
  assert.equal(alterada.status, 400);
  assert.match(alterada.json<{ erro: string }>().erro, /o modelo claude-bridge\/nao-existe não existe no pi/);
  assert.equal(PersonaComHistorico.parse((await pedir("/api/personas/1")).json()).modelo.nome, "claude-sonnet-5-5");
  assert.equal((await pedir("/api/personas/1", { metodo: "PATCH", corpo: { effort: "low" } })).status, 200);
});

test("I-437: com o pi fora do ar, POST /api/personas não diz que o modelo não existe: a falha é do pi, e nada é criado", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  piFalso.roteirizar([{ listaDeModelos: { codigo: 1, stderr: "pi fora do ar" } }]);
  try {
    const r = await pedir("/api/personas", { metodo: "POST", corpo: personaNova });
    assert.equal(r.status, 409);
    assert.doesNotMatch(r.json<{ erro: string }>().erro, /não existe no pi/);
  } finally {
    piFalso.roteirizar(PI_COM_OS_MODELOS);
  }
  assert.equal(ListaDePersonas.parse((await pedir("/api/personas")).json()).length, 8);
});

test("PATCH /api/personas/:id recusa o nome no corpo (400) e a persona inexistente (404)", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  assert.equal((await pedir("/api/personas/1", { metodo: "PATCH", corpo: { nome: "Outro" } })).status, 400);
  assert.equal((await pedir("/api/personas/999", { metodo: "PATCH", corpo: { effort: "low" } })).status, 404);
  assert.equal((await pedir("/api/personas/999")).status, 404);
});

test("CA-4, CA-8: GET /api/personas/:id/rosto.svg devolve o mesmo SVG a cada pedido, com ETag e fundo claro", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const r = await pedir("/api/personas/1/rosto.svg");
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-type"], "image/svg+xml");
  assert.equal(r.headers["cache-control"], "no-cache");
  assert.match(String(r.headers.etag), /^"[0-9a-f]{32}"$/);
  assert.match(r.corpo.toString("utf8"), /<rect width="980" height="980" fill="#[0-9a-f]{6}"\/>/);
  assert.deepEqual((await pedir("/api/personas/1/rosto.svg")).corpo, r.corpo);
  assert.notDeepEqual((await pedir("/api/personas/2/rosto.svg")).corpo, r.corpo);
});

test("GET /api/personas/:id/rosto.svg responde 304 com o ETag igual e o rosto novo depois de gerar outro", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const antes = await pedir("/api/personas/1/rosto.svg");
  const igual = await pedir("/api/personas/1/rosto.svg", { headers: { "if-none-match": String(antes.headers.etag) } });
  assert.deepEqual([igual.status, igual.corpo.length], [304, 0]);
  assert.equal((await pedir("/api/personas/1/rosto", { metodo: "POST" })).status, 204);
  const depois = await pedir("/api/personas/1/rosto.svg", { headers: { "if-none-match": String(antes.headers.etag) } });
  assert.equal(depois.status, 200);
  assert.notEqual(depois.headers.etag, antes.headers.etag);
  assert.notDeepEqual(depois.corpo, antes.corpo);
});

test("CA-5, CA-7: gerar outro rosto não grava histórico e a persona nova nasce com rosto", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const { id } = Persona.parse((await pedir("/api/personas", { metodo: "POST", corpo: personaNova })).json());
  assert.equal((await pedir(`/api/personas/${String(id)}/rosto.svg`)).status, 200);
  await pedir(`/api/personas/${String(id)}/rosto`, { metodo: "POST" });
  assert.deepEqual(PersonaComHistorico.parse((await pedir(`/api/personas/${String(id)}`)).json()).historico, []);
});

test("CA-11, CA-12: o rosto da persona 999 é 404 'não existe a persona 999' e nenhuma persona muda", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const etags = await Promise.all(
    [1, 2, 3].map(async (id) => (await pedir(`/api/personas/${String(id)}/rosto.svg`)).headers.etag),
  );
  for (const [metodo, caminho] of [
    ["GET", "/api/personas/999/rosto.svg"],
    ["POST", "/api/personas/999/rosto"],
  ] as const) {
    const r = await pedir(caminho, { metodo });
    assert.equal(r.status, 404);
    assert.match(r.json<{ erro: string }>().erro, /^não existe a persona 999/);
  }
  assert.deepEqual(
    await Promise.all([1, 2, 3].map(async (id) => (await pedir(`/api/personas/${String(id)}/rosto.svg`)).headers.etag)),
    etags,
  );
  assert.equal((await pedir("/api/personas/1/rosto.svg", { cookie: false })).status, 401);
});
