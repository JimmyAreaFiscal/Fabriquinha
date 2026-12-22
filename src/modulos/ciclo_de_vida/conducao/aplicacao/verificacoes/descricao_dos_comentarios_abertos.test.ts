import assert from "node:assert/strict";
import { test } from "node:test";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { descricaoDosComentariosAbertos } from "./descricao_dos_comentarios_abertos.ts";

const URL_DO_PR = "https://h/pr/7";
const comentario = (i: number, alteracoes: object = {}) => ({
  id: `T${String(i)}`,
  autor: `autor${String(i)}`,
  texto: `texto ${String(i)}`,
  arquivo: "src/app.py",
  linha: 12,
  url: `https://h/pr/7#c${String(i)}`,
  ...alteracoes,
});

test("cada comentário traz o autor, o arquivo:linha, o link e o texto", () => {
  assert.equal(
    descricaoDosComentariosAbertos(URL_DO_PR, [comentario(1), comentario(2, { texto: "linha 1\nlinha 2" })]),
    [
      `Comentários abertos no PR ${URL_DO_PR}:`,
      [
        "- autor1 em src/app.py:12 (https://h/pr/7#c1)",
        "  > texto 1",
        "- autor2 em src/app.py:12 (https://h/pr/7#c2)",
        "  > linha 1",
        "  > linha 2",
      ].join("\n"),
    ].join("\n\n"),
  );
});

test("sem a linha só o arquivo entra, e sem o arquivo o comentário não leva local", () => {
  const descricao = descricaoDosComentariosAbertos(URL_DO_PR, [
    comentario(1, { linha: undefined }),
    comentario(2, { arquivo: undefined, linha: undefined }),
  ]);

  assert.ok(descricao.includes("- autor1 em src/app.py (https://h/pr/7#c1)"));
  assert.ok(descricao.includes("- autor2 (https://h/pr/7#c2)"));
});

test("o texto que passa da parte do comentário é cortado, com a descrição dentro da metade do limite", () => {
  const textoLongo = Array.from({ length: 2000 }, (_, i) => `p${String(i)}`).join(" ");

  const descricao = descricaoDosComentariosAbertos(URL_DO_PR, [
    comentario(1, { texto: textoLongo }),
    comentario(2, { texto: textoLongo }),
  ]);

  assert.ok(palavras(descricao) <= 500);
  assert.ok(descricao.includes("  > p0 p1 p2"));
  assert.ok(descricao.includes(" …"));
  assert.ok(!descricao.includes("p1999"));
  assert.ok(descricao.includes("autor2 em src/app.py:12"));
});

test("a marca de citação de cada linha conta no limite, e o texto de muitas linhas vai numa só", () => {
  const linhas = Array.from({ length: 440 }, (_, i) => `p${String(i)}`);

  const descricao = descricaoDosComentariosAbertos(URL_DO_PR, [comentario(1, { texto: linhas.join("\n") })]);

  assert.ok(palavras(descricao) <= 500);
  assert.ok(descricao.includes("- autor1 em src/app.py:12 (https://h/pr/7#c1)"));
  assert.ok(descricao.endsWith(`  > ${linhas.join(" ")}`));
});

test("além de 30 comentários os demais ficam de fora, com o aviso de quantos", () => {
  const comentarios = Array.from({ length: 45 }, (_, i) => comentario(i + 1));

  const descricao = descricaoDosComentariosAbertos(URL_DO_PR, comentarios);

  assert.ok(descricao.includes("autor30 em"));
  assert.ok(!descricao.includes("autor31 em"));
  assert.ok(descricao.endsWith("(15 comentários omitidos: veja o PR)"));
  assert.ok(palavras(descricao) <= 500);
});
