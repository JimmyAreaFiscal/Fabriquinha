import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
import { Persona } from "../../../../modulos/sessoes/publico.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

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

test("PATCH /api/personas/:id recusa o nome no corpo (400) e a persona inexistente (404)", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  assert.equal((await pedir("/api/personas/1", { metodo: "PATCH", corpo: { nome: "Outro" } })).status, 400);
  assert.equal((await pedir("/api/personas/999", { metodo: "PATCH", corpo: { effort: "low" } })).status, 404);
  assert.equal((await pedir("/api/personas/999")).status, 404);
});
