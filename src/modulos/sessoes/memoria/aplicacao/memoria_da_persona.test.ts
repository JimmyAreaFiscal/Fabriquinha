/**
 * A memória da persona de ponta a ponta sobre o banco migrado: criar, editar, apagar e reverter com o histórico, e as
 * recusas de nome inválido, arquivo repetido ou inexistente, versão inexistente e persona inexistente.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  apagarArquivoDaMemoria,
  criarArquivoDaMemoria,
  editarArquivoDaMemoria,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarMemoriaDaPersona,
  reverterArquivoDaMemoria,
} from "./memoria_da_persona.ts";

const DESENVOLVIMENTO = 1;
const T1 = "2026-10-01T12:00:00.000Z";
const T2 = "2026-10-02T12:00:00.000Z";
const T3 = "2026-10-03T12:00:00.000Z";
const T4 = "2026-10-04T12:00:00.000Z";
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const resumo = (v: { arquivo: string; versao: number; conteudo?: string | undefined; origem: string }) => [
  v.arquivo,
  v.versao,
  v.conteudo,
  v.origem,
];

test("criar lista o arquivo na versão 1 com origem usuário, e editar acrescenta a versão 2 ao histórico", () => {
  const banco = bancoEmMemoria();
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes\n- uma regra", T1);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(resumo), [
    ["testes.md", 1, "# Testes\n- uma regra", "usuario"],
  ]);

  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes\n- outra regra", T2);

  assert.deepEqual(
    lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md").map((v) => [...resumo(v), v.em]),
    [
      ["testes.md", 1, "# Testes\n- uma regra", "usuario", T1],
      ["testes.md", 2, "# Testes\n- outra regra", "usuario", T2],
    ],
  );
  assert.equal(lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md").conteudo, "# Testes\n- outra regra");
  banco.close();
});

test("apagar grava a versão 3 sem conteúdo, tira o arquivo da lista e mantém o histórico", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "b", T2);

  apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T3);

  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(
    lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md").map((v) => v.versao),
    [1, 2, 3],
  );
  assert.throws(() => lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md"), ErroDeInexistente);
  assert.throws(() => apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T4), ErroDeInexistente);
  assert.throws(() => editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "c", T4), ErroDeInexistente);
  banco.close();
});

test("criar de novo o arquivo apagado grava a versão seguinte, e criar o que existe é recusado", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  assert.throws(() => criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "b", T2), ErroDeRegra);
  apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T2);
  assert.equal(criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "c", T3).versao, 3);
  banco.close();
});

test("reverter para a versão 1 grava a versão 4 com o conteúdo antigo e origem reversão", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "b", T2);
  apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T3);

  const revertida = reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", 1, T4);

  assert.deepEqual(
    [revertida.versao, revertida.conteudo, revertida.origem, revertida.referencia],
    [4, "a", "reversao", "1"],
  );
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(resumo), [["testes.md", 4, "a", "reversao"]]);
  banco.close();
});

test("reverter para a versão que não existe é 404 citando a versão, e nada é gravado", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "b", T2);
  assert.throws(
    () => reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", 9, T3),
    (erro) => erro instanceof ErroDeInexistente && erro.message.includes("versão 9"),
  );
  assert.equal(lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md").length, 2);
  banco.close();
});

test("o nome fora de [a-z0-9-]+.md é recusado e nada é gravado", () => {
  const banco = bancoEmMemoria();
  for (const nome of ["../segredo.md", "notas.txt"]) {
    assert.throws(
      () => criarArquivoDaMemoria(banco, DESENVOLVIMENTO, nome, "x", T1),
      (erro) => erro instanceof ErroDeRegra && erro.message.includes(nome) && erro.message.includes("[a-z0-9-]+.md"),
    );
  }
  assert.equal(banco.prepare("SELECT COUNT(*) AS n FROM versao_memoria_persona").get()?.n, 0);
  banco.close();
});

test("a persona inexistente, o conteúdo vazio e o histórico de arquivo que nunca existiu são recusados", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => criarArquivoDaMemoria(banco, 99, "testes.md", "x", T1), ErroDeInexistente);
  assert.throws(() => listarMemoriaDaPersona(banco, 99), ErroDeInexistente);
  assert.throws(() => criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "", T1));
  assert.throws(() => lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md"), ErroDeInexistente);
  banco.close();
});

test("a memória de uma persona não aparece na de outra", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  assert.deepEqual(listarMemoriaDaPersona(banco, 2), []);
  banco.close();
});

test("reverter para a versão apagada apaga de novo, e editar arquivo que nunca existiu é recusado", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "x", T1), ErroDeInexistente);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "a", T1);
  apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T2);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "b", T3);

  const revertida = reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", 2, T4);

  assert.deepEqual([revertida.versao, revertida.conteudo, revertida.origem], [4, undefined, "reversao"]);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  banco.close();
});
