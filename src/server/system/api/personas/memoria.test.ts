/**
 * As rotas da memória da persona: criar, listar, editar, apagar, histórico e reversão, e as recusas de nome inválido
 * (400) e de versão inexistente (404), e a leitura das entradas e dos reprocessamentos.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import {
  HistoricoDoArquivoDaMemoria,
  ListaDaMemoriaDaPersona,
  ListaDeEntradasDaMemoria,
  ListaDeReprocessamentosDaMemoria,
  VersaoDoArquivoDaMemoria,
} from "../contrato/personas.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const MEMORIA = "/api/personas/1/memoria";

async function servidorComTestes() {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const criado = await pedir(MEMORIA, {
    metodo: "POST",
    corpo: { arquivo: "testes.md", conteudo: "# Testes\n- regra" },
  });
  return { pedir, criado };
}

test("CA-1: POST cria o arquivo e o GET o lista na versão 1 com origem usuario", async () => {
  const { pedir, criado } = await servidorComTestes();
  assert.equal(criado.status, 200);
  assert.equal(VersaoDoArquivoDaMemoria.parse(criado.json()).versao, 1);
  const lista = ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json());
  assert.deepEqual(
    lista.map(({ arquivo, versao, origem, conteudo }) => [arquivo, versao, origem, conteudo]),
    [["testes.md", 1, "usuario", "# Testes\n- regra"]],
  );
  const lido = VersaoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/testes.md`)).json());
  assert.equal(lido.conteudo, "# Testes\n- regra");
  assert.equal((await pedir(MEMORIA, { cookie: false })).status, 401);
});

test("CA-2: PUT edita e o histórico mostra as versões 1 e 2 com origem, instante e conteúdo", async () => {
  const { pedir } = await servidorComTestes();
  const editado = await pedir(`${MEMORIA}/testes.md`, { metodo: "PUT", corpo: { conteudo: "# Testes v2" } });
  assert.equal(editado.status, 200);
  assert.equal(VersaoDoArquivoDaMemoria.parse(editado.json()).versao, 2);
  const historico = HistoricoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/testes.md/historico`)).json());
  assert.deepEqual(
    historico.map(({ versao, origem, conteudo, em }) => [versao, origem, conteudo, typeof em]),
    [
      [1, "usuario", "# Testes\n- regra", "string"],
      [2, "usuario", "# Testes v2", "string"],
    ],
  );
});

test("CA-8 e CA-9: DELETE grava a versão 3 sem conteúdo e reverter para a 1 grava a 4 com origem reversao", async () => {
  const { pedir } = await servidorComTestes();
  await pedir(`${MEMORIA}/testes.md`, { metodo: "PUT", corpo: { conteudo: "# Testes v2" } });
  const apagado = await pedir(`${MEMORIA}/testes.md`, { metodo: "DELETE" });
  assert.equal(apagado.status, 200);
  assert.deepEqual(
    [VersaoDoArquivoDaMemoria.parse(apagado.json()).versao, VersaoDoArquivoDaMemoria.parse(apagado.json()).conteudo],
    [3, undefined],
  );
  assert.deepEqual(ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json()), []);
  assert.equal((await pedir(`${MEMORIA}/testes.md`)).status, 404);
  const revertido = await pedir(`${MEMORIA}/testes.md/reverter`, { metodo: "POST", corpo: { versao: 1 } });
  const versao = VersaoDoArquivoDaMemoria.parse(revertido.json());
  assert.deepEqual([versao.versao, versao.conteudo, versao.origem], [4, "# Testes\n- regra", "reversao"]);
  const historico = HistoricoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/testes.md/historico`)).json());
  assert.deepEqual(
    historico.map(({ versao: v }) => v),
    [1, 2, 3, 4],
  );
});

test("CA-11: nome fora do formato responde 400 citando o nome e o formato, e nada é gravado", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  for (const arquivo of ["../segredo.md", "notas.txt"]) {
    const r = await pedir(MEMORIA, { metodo: "POST", corpo: { arquivo, conteudo: "x" } });
    assert.equal(r.status, 400);
    const { erro } = r.json<{ erro: string }>();
    assert.ok(erro.includes(arquivo) && erro.includes("[a-z0-9-]+.md"), erro);
  }
  assert.equal((await pedir(`${MEMORIA}/notas.txt`)).status, 400);
  assert.deepEqual(ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json()), []);
});

test("corpo inválido responde 400: conteúdo vazio e corpo sem arquivo", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  assert.equal((await pedir(MEMORIA, { metodo: "POST", corpo: { arquivo: "a.md", conteudo: "" } })).status, 400);
  assert.equal((await pedir(MEMORIA, { metodo: "POST", corpo: { conteudo: "x" } })).status, 400);
});

test("CA-12: reverter para versão inexistente responde 404 citando a versão", async () => {
  const { pedir } = await servidorComTestes();
  await pedir(`${MEMORIA}/testes.md`, { metodo: "PUT", corpo: { conteudo: "# Testes v2" } });
  const r = await pedir(`${MEMORIA}/testes.md/reverter`, { metodo: "POST", corpo: { versao: 9 } });
  assert.equal(r.status, 404);
  assert.match(r.json<{ erro: string }>().erro, /versão 9/);
});

test("criar arquivo repetido responde 409 e persona inexistente responde 404", async () => {
  const { pedir } = await servidorComTestes();
  const repetido = await pedir(MEMORIA, { metodo: "POST", corpo: { arquivo: "testes.md", conteudo: "x" } });
  assert.equal(repetido.status, 409);
  assert.equal((await pedir("/api/personas/99/memoria")).status, 404);
});

test("GET entradas e reprocessamentos listam o que a persona registrou; persona inexistente é 404", async () => {
  const { banco } = abrirBancoTemporario();
  const { pedir } = await servir(banco);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, rodada_id, em)
    VALUES (1, 'reprovacao_gate', 'faltou teste de borda', 'I-9', 1, '${T}')`);
  banco.exec(`INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, motivo, em)
    VALUES (1, 'I-9', 'falha', 'nome inválido', '${T}')`);
  banco.exec(`INSERT INTO reprocessamento_memoria (persona_id, demanda_id, execucao_id, resultado, em)
    VALUES (1, 'I-10', 'e-1', 'sucesso', '${T}')`);
  const entradas = ListaDeEntradasDaMemoria.parse((await pedir(`${MEMORIA}/entradas`)).json());
  assert.deepEqual(
    entradas.map(({ fonte, texto, demanda_id, rodada_id, reprocessamento_id }) => [
      fonte,
      texto,
      demanda_id,
      rodada_id,
      reprocessamento_id,
    ]),
    [["reprovacao_gate", "faltou teste de borda", "I-9", 1, undefined]],
  );
  const reprocessamentos = ListaDeReprocessamentosDaMemoria.parse((await pedir(`${MEMORIA}/reprocessamentos`)).json());
  assert.deepEqual(
    reprocessamentos.map(({ resultado, motivo, demanda_id, execucao_id }) => [
      resultado,
      motivo,
      demanda_id,
      execucao_id,
    ]),
    [
      ["falha", "nome inválido", "I-9", undefined],
      ["sucesso", undefined, "I-10", "e-1"],
    ],
  );
  assert.equal((await pedir("/api/personas/999/memoria/entradas")).status, 404);
  assert.equal((await pedir("/api/personas/999/memoria/reprocessamentos")).status, 404);
  assert.equal((await pedir(`${MEMORIA}/entradas`, { cookie: false })).status, 401);
});
