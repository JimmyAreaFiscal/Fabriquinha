/**
 * A memória da persona de ponta a ponta sobre o banco migrado: editar (a primeira edição cria) e reverter só o
 * `memoria.md`, ler o histórico, inclusive o de arquivo de tema antigo, e as recusas de outro arquivo, versão
 * inexistente e persona inexistente.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { inserirVersaoDaMemoria } from "../armazenamento/memoria.ts";
import {
  aprenderNaMemoria,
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

test("a primeira edição cria o memoria.md na versão 1 com origem usuário, e a segunda acrescenta a versão 2", () => {
  const banco = bancoEmMemoria();
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Memória\n- uma regra", T1);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(resumo), [
    ["memoria.md", 1, "# Memória\n- uma regra", "usuario"],
  ]);

  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "# Memória\n- outra regra", T2);

  assert.deepEqual(
    lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").map((v) => [...resumo(v), v.em]),
    [
      ["memoria.md", 1, "# Memória\n- uma regra", "usuario", T1],
      ["memoria.md", 2, "# Memória\n- outra regra", "usuario", T2],
    ],
  );
  assert.equal(lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").conteudo, "# Memória\n- outra regra");
  banco.close();
});

test("reverter para a versão 1 grava a versão 3 com o conteúdo antigo e origem reversão", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "a", T1);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "b", T2);

  const revertida = reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", 1, T3);

  assert.deepEqual(
    [revertida.versao, revertida.conteudo, revertida.origem, revertida.referencia],
    [3, "a", "reversao", "1"],
  );
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(resumo), [["memoria.md", 3, "a", "reversao"]]);
  banco.close();
});

test("reverter para a versão que não existe é 404 citando a versão, e nada é gravado", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "a", T1);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "b", T2);
  assert.throws(
    () => reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", 9, T3),
    (erro) => erro instanceof ErroDeInexistente && erro.message.includes("versão 9"),
  );
  assert.equal(lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").length, 2);
  banco.close();
});

test("editar ou reverter outro arquivo é recusado e nada é gravado", () => {
  const banco = bancoEmMemoria();
  for (const nome of ["testes.md", "../segredo.md"]) {
    assert.throws(
      () => editarArquivoDaMemoria(banco, DESENVOLVIMENTO, nome, "x", T1),
      (erro) => erro instanceof ErroDeRegra && erro.message.includes("só tem o memoria.md"),
    );
    assert.throws(() => reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, nome, 1, T1), ErroDeRegra);
  }
  assert.equal(banco.prepare("SELECT COUNT(*) AS n FROM versao_memoria_persona").get()?.n, 0);
  banco.close();
});

test("o histórico de um arquivo de tema antigo continua legível, apagamento inclusive", () => {
  const banco = bancoEmMemoria();
  const tema = { persona_id: DESENVOLVIMENTO, arquivo: "testes.md", origem: "usuario", em: T1 } as const;
  inserirVersaoDaMemoria(banco, { ...tema, conteudo: "a" });
  inserirVersaoDaMemoria(banco, tema);
  assert.deepEqual(
    lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md").map((v) => [v.versao, v.conteudo]),
    [
      [1, "a"],
      [2, undefined],
    ],
  );
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.throws(() => lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md"), ErroDeInexistente);
  banco.close();
});

test("editar de novo o memoria.md apagado grava a versão seguinte", () => {
  const banco = bancoEmMemoria();
  const memoria = { persona_id: DESENVOLVIMENTO, arquivo: "memoria.md", origem: "usuario", em: T1 } as const;
  inserirVersaoDaMemoria(banco, { ...memoria, conteudo: "a" });
  inserirVersaoDaMemoria(banco, memoria);
  assert.equal(editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "c", T2).versao, 3);
  banco.close();
});

test("reverter para a versão apagada do memoria.md apaga de novo", () => {
  const banco = bancoEmMemoria();
  const memoria = { persona_id: DESENVOLVIMENTO, arquivo: "memoria.md", origem: "usuario", em: T1 } as const;
  inserirVersaoDaMemoria(banco, { ...memoria, conteudo: "a" });
  inserirVersaoDaMemoria(banco, memoria);
  inserirVersaoDaMemoria(banco, { ...memoria, conteudo: "c" });

  const revertida = reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", 2, T2);

  assert.deepEqual([revertida.versao, revertida.conteudo, revertida.origem], [4, undefined, "reversao"]);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  banco.close();
});

test("a persona inexistente, o conteúdo vazio e o histórico de arquivo que nunca existiu são recusados", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => editarArquivoDaMemoria(banco, 99, "memoria.md", "x", T1), ErroDeInexistente);
  assert.throws(() => listarMemoriaDaPersona(banco, 99), ErroDeInexistente);
  assert.throws(() => editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "", T1));
  assert.throws(() => lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md"), ErroDeInexistente);
  assert.throws(() => lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "notas.txt"), ErroDeRegra);
  banco.close();
});

test("a memória de uma persona não aparece na de outra", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "a", T1);
  assert.deepEqual(listarMemoriaDaPersona(banco, 2), []);
  banco.close();
});

const textoDeLinhas = (linhas: number): string =>
  Array.from({ length: linhas }, (_, i) => `linha ${String(i)}`).join("\n");
const pedidoDeAprendizado = (texto: string) => ({
  persona_id: DESENVOLVIMENTO,
  aprendizado: "rode a fitness antes de entregar",
  justificativa: "o gate reprovou duas vezes",
  texto,
  demanda_id: "I-50",
  execucao_id: "E-7",
  em: T2,
});

test("CA-4: o aprender grava o texto de 62 linhas numa versão nova com aprendizado, justificativa, demanda e execução", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", textoDeLinhas(60), T1);

  const nova = aprenderNaMemoria(banco, pedidoDeAprendizado(textoDeLinhas(62)));

  assert.equal(nova.versao, 2);
  const atual = lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md");
  assert.deepEqual(
    [
      atual.conteudo,
      atual.origem,
      atual.referencia,
      atual.aprendizado,
      atual.justificativa,
      atual.execucao_id,
      atual.em,
    ],
    [
      textoDeLinhas(62),
      "reprocessamento",
      "I-50",
      "rode a fitness antes de entregar",
      "o gate reprovou duas vezes",
      "E-7",
      T2,
    ],
  );
  banco.close();
});

test("CA-5: o texto de 101 linhas é recusado dizendo o excesso, sem mudar a versão atual", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", textoDeLinhas(60), T1);

  assert.throws(
    () => aprenderNaMemoria(banco, pedidoDeAprendizado(textoDeLinhas(101))),
    (erro) =>
      erro instanceof ErroDeRegra &&
      erro.message.includes("passou 1 linha do limite de 100") &&
      erro.message.includes("refletir"),
  );
  assert.equal(lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").length, 1);
  banco.close();
});

test("CA-6: a versão atual de 130 linhas encolhe para um texto de 95 linhas", () => {
  const banco = bancoEmMemoria();
  semearMemoriaForaDosLimites(banco, textoDeLinhas(130));

  aprenderNaMemoria(banco, pedidoDeAprendizado(textoDeLinhas(95)));

  assert.equal(lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").conteudo, textoDeLinhas(95));
  banco.close();
});

const secaoDeErrosCom = (caracteres: number): string => `## Erros a evitar\n${"a".repeat(caracteres - 18)}`;

const semearMemoriaForaDosLimites = (banco: DatabaseSync, conteudo: string): void => {
  inserirVersaoDaMemoria(banco, {
    persona_id: DESENVOLVIMENTO,
    arquivo: "memoria.md",
    conteudo,
    origem: "usuario",
    em: T1,
  });
};

test("CA-7 e CA-8: a seção de 2.000 caracteres publica e a de 2.001 é recusada sem mudar a versão atual", () => {
  const banco = bancoEmMemoria();

  assert.equal(aprenderNaMemoria(banco, pedidoDeAprendizado(secaoDeErrosCom(2000))).versao, 1);
  assert.throws(
    () => aprenderNaMemoria(banco, pedidoDeAprendizado(secaoDeErrosCom(2001))),
    /"## Erros a evitar" em 1 caractere /,
  );

  assert.equal(lerArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").conteudo, secaoDeErrosCom(2000));
  banco.close();
});

test("CA-11: o aprender e a edição recusam a quarta seção sem gravar", () => {
  const banco = bancoEmMemoria();
  const comQuartaSecao = "## Erros a evitar\n## Outra";

  assert.throws(() => aprenderNaMemoria(banco, pedidoDeAprendizado(comQuartaSecao)), ErroDeRegra);
  assert.throws(
    () => editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", comQuartaSecao, T1),
    /## Atalhos e eficiência/,
  );

  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  banco.close();
});

test("a reversão para uma versão acima dos limites continua aceita", () => {
  const banco = bancoEmMemoria();
  semearMemoriaForaDosLimites(banco, secaoDeErrosCom(2001));
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", "curta", T2);

  const revertida = reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md", 1, T2);

  assert.equal(revertida.conteudo, secaoDeErrosCom(2001));
  banco.close();
});

test("o aprender recusa aprendizado, justificativa ou texto vazios e persona inexistente, sem gravar", () => {
  const banco = bancoEmMemoria();
  for (const vazio of [{ aprendizado: " " }, { justificativa: "" }, { texto: "" }]) {
    assert.throws(() => aprenderNaMemoria(banco, { ...pedidoDeAprendizado("# M"), ...vazio }));
  }
  assert.throws(
    () => aprenderNaMemoria(banco, { ...pedidoDeAprendizado("# M"), persona_id: 99 }),
    (erro) => erro instanceof ErroDeInexistente,
  );
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  banco.close();
});
