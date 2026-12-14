/**
 * As regras da memória da persona: o formato do nome do arquivo, a versão atual e a busca de uma versão pelo número.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  ARQUIVO_DA_MEMORIA,
  modeloVazioDaMemoria,
  nomeValidoDoArquivoDaMemoria,
  versaoAtualDoArquivo,
  versaoExistenteDoArquivo,
  type VersaoDaMemoria,
} from "./memoria.ts";

const versao = (numero: number, conteudo?: string): VersaoDaMemoria => ({
  persona_id: 1,
  arquivo: "testes.md",
  versao: numero,
  ...(conteudo === undefined ? {} : { conteudo }),
  origem: "usuario",
  em: "2026-10-01T12:00:00.000Z",
});

test("o nome aceito é [a-z0-9-]+.md e o resto é recusado citando o nome e o formato", () => {
  assert.equal(nomeValidoDoArquivoDaMemoria("testes-2.md"), "testes-2.md");
  for (const nome of ["../segredo.md", "notas.txt", "Testes.md", ".md", "a/b.md", "a.md.md", "a.md\n"]) {
    assert.throws(
      () => nomeValidoDoArquivoDaMemoria(nome),
      (erro) =>
        erro instanceof ErroDeRegra &&
        erro.message.includes(JSON.stringify(nome)) &&
        erro.message.includes("[a-z0-9-]+.md"),
      nome,
    );
  }
});

test("a versão atual é a de maior número, e não há versão atual sem versões", () => {
  assert.equal(versaoAtualDoArquivo([versao(1, "a"), versao(3), versao(2, "b")])?.versao, 3);
  assert.equal(versaoAtualDoArquivo([]), undefined);
});

test("a versão inexistente é ErroDeInexistente citando o número", () => {
  assert.equal(versaoExistenteDoArquivo([versao(1, "a")], "testes.md", 1).conteudo, "a");
  assert.throws(
    () => versaoExistenteDoArquivo([versao(1, "a")], "testes.md", 9),
    (erro) => erro instanceof ErroDeInexistente && erro.message.includes("versão 9"),
  );
});

test("o modelo vazio traz o título da persona e as três seções, sem itens", () => {
  assert.equal(ARQUIVO_DA_MEMORIA, "memoria.md");
  assert.equal(
    modeloVazioDaMemoria("Desenvolvimento"),
    "# Memória da Desenvolvimento\n\n## Erros a evitar\n\n## Estratégias que funcionaram\n\n## Atalhos e eficiência\n",
  );
});
