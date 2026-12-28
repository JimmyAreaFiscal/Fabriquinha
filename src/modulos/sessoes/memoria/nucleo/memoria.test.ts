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
  textoDentroDosLimitesDaMemoria,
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

const textoDeLinhas = (linhas: number): string =>
  Array.from({ length: linhas }, (_, i) => `linha ${String(i)}`).join("\n");

test("as linhas contam títulos e linhas em branco, e a quebra final não abre linha a mais", () => {
  const cemLinhas = textoDeLinhas(100);
  assert.equal(textoDentroDosLimitesDaMemoria(`${cemLinhas}\n`), `${cemLinhas}\n`);
  assert.throws(() => textoDentroDosLimitesDaMemoria(`${cemLinhas}\n\n`), /passou 1 linha do limite/);
  assert.throws(() => textoDentroDosLimitesDaMemoria(`${cemLinhas}\n# Título`), /passou 1 linha do limite/);
});

test("o texto de até 100 linhas é aceito e o de 101 é recusado dizendo o excesso e mandando converter em fatos", () => {
  assert.equal(textoDentroDosLimitesDaMemoria(textoDeLinhas(100)), textoDeLinhas(100));
  assert.throws(
    () => textoDentroDosLimitesDaMemoria(textoDeLinhas(101)),
    (erro) =>
      erro instanceof ErroDeRegra &&
      erro.message.includes("passou 1 linha do limite de 100") &&
      erro.message.includes("refletir"),
  );
  assert.throws(() => textoDentroDosLimitesDaMemoria(textoDeLinhas(103)), /passou 3 linhas do limite de 100/);
});

const secaoComCaracteres = (titulo: string, caracteres: number): string =>
  `${titulo}\n${"a".repeat(caracteres - titulo.length - 1)}`;

test("cada seção aceita 2.000 caracteres do título ao próximo, sem os brancos das pontas", () => {
  const texto = [
    `# Memória\n${"p".repeat(2001)}`,
    secaoComCaracteres("## Erros a evitar", 2000),
    secaoComCaracteres("## Estratégias que funcionaram", 2000),
    `${secaoComCaracteres("## Atalhos e eficiência", 2000)}\n\n  \n`,
  ].join("\n\n");
  assert.equal(textoDentroDosLimitesDaMemoria(texto), texto);
});

test("a seção de 2.001 caracteres é recusada com o nome dela e o excesso, mandando compilar ou converter", () => {
  assert.throws(
    () => textoDentroDosLimitesDaMemoria(secaoComCaracteres("## Erros a evitar", 2001)),
    (erro) =>
      erro instanceof ErroDeRegra &&
      erro.message.includes('"## Erros a evitar" em 1 caractere (') &&
      erro.message.includes("compile") &&
      erro.message.includes("refletir"),
  );
});

test("todas as seções que passam do limite aparecem no mesmo erro", () => {
  const texto = [
    secaoComCaracteres("## Erros a evitar", 2003),
    secaoComCaracteres("## Estratégias que funcionaram", 100),
    secaoComCaracteres("## Atalhos e eficiência", 2001),
  ].join("\n");
  assert.throws(
    () => textoDentroDosLimitesDaMemoria(texto),
    /"## Erros a evitar" em 3 caracteres; "## Atalhos e eficiência" em 1 caractere \(/,
  );
});

test("o subtítulo ### faz parte da seção, o fim de linha do Windows conta 1 e o emoji conta 1", () => {
  const comSubtitulo = `## Erros a evitar\n### a\n${"a".repeat(1977)}`;
  assert.equal(Array.from(comSubtitulo).length, 2001);
  assert.throws(() => textoDentroDosLimitesDaMemoria(comSubtitulo), /em 1 caractere /);
  const doWindows = secaoComCaracteres("## Erros a evitar", 2000).replace("\n", "\r\n");
  assert.equal(textoDentroDosLimitesDaMemoria(doWindows), doWindows);
  const comEmoji = `## Erros a evitar\n${"🙂".repeat(1982)}`;
  assert.equal(textoDentroDosLimitesDaMemoria(comEmoji), comEmoji);
});

test("a quarta seção, a repetida e a recuada são recusadas citando as três aceitas", () => {
  for (const texto of [
    "## Erros a evitar\n## Outra",
    "## Erros a evitar\n## Erros a evitar",
    "   ## Outra",
    "## Erros a evitar\n##\n",
  ]) {
    assert.throws(
      () => textoDentroDosLimitesDaMemoria(texto),
      (erro) =>
        erro instanceof ErroDeRegra &&
        ["## Erros a evitar", "## Estratégias que funcionaram", "## Atalhos e eficiência"].every((titulo) =>
          erro.message.includes(titulo),
        ),
      texto,
    );
  }
});

test("a seção ausente é aceita, e o título recusado vem antes do tamanho e o tamanho antes das linhas", () => {
  assert.equal(textoDentroDosLimitesDaMemoria("## Atalhos e eficiência"), "## Atalhos e eficiência");
  const grande = secaoComCaracteres("## Erros a evitar", 2001);
  assert.throws(() => textoDentroDosLimitesDaMemoria(`${grande}\n## Outra`), /sem repetir/);
  assert.throws(() => textoDentroDosLimitesDaMemoria(`${grande}${"\nb".repeat(100)}`), /por seção/);
});
