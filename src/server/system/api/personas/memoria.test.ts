/**
 * As rotas da memória da persona: listar, editar, histórico e reversão do memoria.md, as recusas de criar e apagar
 * (400), de nome inválido (400) e de versão inexistente (404), e a leitura das entradas e dos reprocessamentos.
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

async function servidorComMemoria() {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  const criado = await pedir(`${MEMORIA}/memoria.md`, { metodo: "PUT", corpo: { conteudo: "# Memória\n- regra" } });
  return { pedir, criado };
}

test("CA-9: PUT na primeira vez cria o memoria.md na versão 1 e o GET o lista com origem usuario", async () => {
  const { pedir, criado } = await servidorComMemoria();
  assert.equal(criado.status, 200);
  assert.equal(VersaoDoArquivoDaMemoria.parse(criado.json()).versao, 1);
  const lista = ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json());
  assert.deepEqual(
    lista.map(({ arquivo, versao, origem, conteudo }) => [arquivo, versao, origem, conteudo]),
    [["memoria.md", 1, "usuario", "# Memória\n- regra"]],
  );
  const lido = VersaoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/memoria.md`)).json());
  assert.equal(lido.conteudo, "# Memória\n- regra");
  assert.equal((await pedir(MEMORIA, { cookie: false })).status, 401);
});

test("CA-9: PUT edita, o histórico mostra as versões com origem, e reverter grava outra versão com o conteúdo antigo", async () => {
  const { pedir } = await servidorComMemoria();
  const editado = await pedir(`${MEMORIA}/memoria.md`, { metodo: "PUT", corpo: { conteudo: "# Memória v2" } });
  assert.equal(VersaoDoArquivoDaMemoria.parse(editado.json()).versao, 2);
  const revertido = await pedir(`${MEMORIA}/memoria.md/reverter`, { metodo: "POST", corpo: { versao: 1 } });
  const versao = VersaoDoArquivoDaMemoria.parse(revertido.json());
  assert.deepEqual([versao.versao, versao.conteudo, versao.origem], [3, "# Memória\n- regra", "reversao"]);
  const historico = HistoricoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/memoria.md/historico`)).json());
  assert.deepEqual(
    historico.map(({ versao: v, origem, em }) => [v, origem, typeof em]),
    [
      [1, "usuario", "string"],
      [2, "usuario", "string"],
      [3, "reversao", "string"],
    ],
  );
});

test("CA-10: POST de qualquer arquivo responde 400 dizendo que a memória só tem o memoria.md, e nada é gravado", async () => {
  const { pedir } = await servir(abrirBancoTemporario().banco);
  for (const arquivo of ["testes.md", "memoria.md", "../segredo.md"]) {
    const r = await pedir(MEMORIA, { metodo: "POST", corpo: { arquivo, conteudo: "x" } });
    assert.equal(r.status, 400);
    assert.match(r.json<{ erro: string }>().erro, /a memória só tem o memoria\.md/);
  }
  assert.deepEqual(ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json()), []);
});

test("CA-11: DELETE responde 400 e o memoria.md continua na memória atual", async () => {
  const { pedir } = await servidorComMemoria();
  for (const arquivo of ["memoria.md", "testes.md"]) {
    assert.equal((await pedir(`${MEMORIA}/${arquivo}`, { metodo: "DELETE" })).status, 400);
  }
  const lista = ListaDaMemoriaDaPersona.parse((await pedir(MEMORIA)).json());
  assert.deepEqual(
    lista.map(({ arquivo, versao }) => [arquivo, versao]),
    [["memoria.md", 1]],
  );
});

test("PUT e reversão de outro arquivo respondem 409, o nome fora do formato 400, e o conteúdo vazio 400", async () => {
  const { pedir } = await servidorComMemoria();
  const edicao = await pedir(`${MEMORIA}/testes.md`, { metodo: "PUT", corpo: { conteudo: "x" } });
  assert.equal(edicao.status, 409);
  assert.match(edicao.json<{ erro: string }>().erro, /só tem o memoria\.md/);
  assert.equal((await pedir(`${MEMORIA}/testes.md/reverter`, { metodo: "POST", corpo: { versao: 1 } })).status, 409);
  const nomeInvalido = await pedir(`${MEMORIA}/notas.txt`, { metodo: "PUT", corpo: { conteudo: "x" } });
  assert.equal(nomeInvalido.status, 400);
  assert.match(nomeInvalido.json<{ erro: string }>().erro, /\[a-z0-9-\]\+\.md/);
  assert.equal((await pedir(`${MEMORIA}/memoria.md`, { metodo: "PUT", corpo: { conteudo: "" } })).status, 400);
  assert.equal((await pedir(`${MEMORIA}/testes.md`)).status, 404);
});

test("reverter para versão inexistente responde 404 citando a versão, e persona inexistente responde 404", async () => {
  const { pedir } = await servidorComMemoria();
  const r = await pedir(`${MEMORIA}/memoria.md/reverter`, { metodo: "POST", corpo: { versao: 9 } });
  assert.equal(r.status, 404);
  assert.match(r.json<{ erro: string }>().erro, /versão 9/);
  assert.equal((await pedir("/api/personas/99/memoria")).status, 404);
});

test("CA-9 e CA-10: PUT acima dos limites responde 409 com o motivo e mantém a versão atual", async () => {
  const { pedir } = await servidorComMemoria();
  const recusas = [
    [`## Erros a evitar\n${"a".repeat(1983)}`, /"## Erros a evitar" em 1 caractere /],
    ["linha\n".repeat(101), /passou 1 linha do limite de 100/],
  ] as const;
  for (const [conteudo, motivo] of recusas) {
    const recusado = await pedir(`${MEMORIA}/memoria.md`, { metodo: "PUT", corpo: { conteudo } });
    assert.equal(recusado.status, 409);
    assert.match(recusado.json().erro ?? "", motivo);
  }
  const atual = VersaoDoArquivoDaMemoria.parse((await pedir(`${MEMORIA}/memoria.md`)).json());
  assert.deepEqual([atual.versao, atual.conteudo], [1, "# Memória\n- regra"]);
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
