import assert from "node:assert/strict";
import { once } from "node:events";
import { existsSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { Readable } from "node:stream";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { registrarEntradaDaMemoria } from "../../../../modulos/sessoes/publico.ts";
import { executarFabriquinha } from "../../executar_fabriquinha.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

async function cli(env: NodeJS.ProcessEnv, args: string[]) {
  let out = "";
  let err = "";
  const codigo = await executarFabriquinha(args, {
    env,
    stdin: Readable.from([""]),
    stdout: { write: (t: string) => (out += t) },
    stderr: { write: (t: string) => (err += t) },
    parada: () => Promise.resolve(),
  });
  return { codigo, out, err };
}

async function noAr() {
  const { banco, raiz } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  await servir(banco);
  return { FABRIQUINHA_ROOT: raiz, FABRIQUINHA_FERRAMENTA: "claude", FABRIQUINHA_SESSAO: "S1" };
}

test("CA-14: sem web.url, o comando sai com código 1 e orienta a subir o serviço", async () => {
  const { raiz } = abrirBancoTemporario();
  assert.deepEqual(await cli({ FABRIQUINHA_ROOT: raiz }, ["projeto", "listar"]), {
    codigo: 1,
    out: "",
    err: `o serviço não está rodando: falta ${join(raiz, "web.url")} (suba-o com fabriquinha servidor)\n`,
  });
});

test("CA-14: com web.url de um serviço que já caiu, o comando orienta a subi-lo", async () => {
  const { raiz } = abrirBancoTemporario();
  const ocupante = createServer().listen(0, "127.0.0.1");
  await once(ocupante, "listening");
  const { port } = ocupante.address() as { port: number };
  ocupante.close();
  await once(ocupante, "close");
  writeFileSync(join(raiz, "web.url"), `http://127.0.0.1:${String(port)}/entrar?token=abc`);

  assert.deepEqual(await cli({ FABRIQUINHA_ROOT: raiz }, ["operacoes"]), {
    codigo: 1,
    out: "",
    err: `o serviço não respondeu em http://127.0.0.1:${String(port)} (suba-o com fabriquinha servidor)\n`,
  });
});

test("a recusa da API sai com código 1 e o erro dela; o token errado é recusado", async () => {
  const env = await noAr();
  assert.deepEqual(await cli(env, ["projeto", "ver", "nao-existe"]), {
    codigo: 1,
    out: "",
    err: "o projeto nao-existe não existe (confira o nome do projeto)\n",
  });

  const { raiz } = abrirBancoTemporario();
  const outro = await noAr();
  const { porta } = await servir(abrirBancoTemporario().banco);
  writeFileSync(join(raiz, "web.url"), `http://127.0.0.1:${String(porta)}/entrar?token=errado`);
  const recusado = await cli({ ...outro, FABRIQUINHA_ROOT: raiz }, ["projeto", "listar"]);
  assert.deepEqual([recusado.codigo, recusado.err], [1, "o token do Authorization: Bearer não é o do web.url\n"]);
});

test("CA-11 e CA-12: remover sem --confirmar diz o que sairia e pede o aval; confirmado, o projeto sai", async () => {
  const env = await noAr();
  const nomes = async () => (JSON.parse((await cli(env, ["projeto", "listar"])).out) as { nome: string }[]).length;

  assert.deepEqual(await cli(env, ["projeto", "remover", "loja"]), {
    codigo: 1,
    out: "",
    err: "o projeto loja será removido, com estas demandas: nenhuma (repita com --confirmar depois do aval do usuário)\n",
  });
  assert.equal(await nomes(), 1);

  const confirmado = await cli(env, ["projeto", "remover", "loja", "--confirmar"]);
  assert.deepEqual([confirmado.codigo, confirmado.err], [0, ""]);
  assert.equal(await nomes(), 0);
});

test("a resposta sem corpo (204) não imprime nada, mesmo com --saida", async () => {
  const { banco, raiz } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-1", "planejar"));
  const { id } = registrarEntradaDaMemoria(banco, {
    persona_id: 1,
    fonte: "feedback",
    texto: "commits no imperativo",
    demanda_id: "I-1",
    artefato_tipo: "commit",
    artefato_id: "a".repeat(40),
    em: "2026-01-01T00:00:00.000Z",
  });
  await servir(banco);
  const saida = join(raiz, "saida.json");
  const apagar = ["feedback", "apagar", String(id), "--confirmar", "--saida", saida];
  const identidade = ["--ferramenta", "claude", "--sessao", "S1"];

  assert.deepEqual(await cli({ FABRIQUINHA_ROOT: raiz }, [...apagar, ...identidade]), { codigo: 0, out: "", err: "" });
  assert.equal(existsSync(saida), false);
});

test("uma identidade que não cabe num cabeçalho é recusada como tal, não como serviço parado", async () => {
  const env = await noAr();
  const s = await cli({ ...env, FABRIQUINHA_SESSAO: "✓" }, ["projeto", "remover", "loja"]);
  assert.equal(s.codigo, 1);
  assert.doesNotMatch(s.err, /suba-o/);
});
