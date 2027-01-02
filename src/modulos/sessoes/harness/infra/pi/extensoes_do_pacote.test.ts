import assert from "node:assert/strict";
import { basename } from "node:path";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { arquivosDasExtensoes, exigirExtensoesDoPacote } from "./extensoes_do_pacote.ts";

const SEMPRE_LIGADAS = ["guarda.ts", "tempo_limite.ts", "protecoes_dos_subagentes.ts", "uso_dos_subagentes.ts"];
const nomesCarregados = (declaradas: string[]): string[] =>
  arquivosDasExtensoes(declaradas).map((arquivo) => basename(arquivo));

test("as proteções e o Uso dos subagentes sobem sem ninguém declarar, e a declarada se soma a eles sem repetir", () => {
  assert.deepEqual(nomesCarregados([]), SEMPRE_LIGADAS);
  assert.deepEqual(nomesCarregados(["pergunta.ts", "guarda.ts"]), [...SEMPRE_LIGADAS, "pergunta.ts"]);
});

test("a extensão fora do pacote é recusada com as que existem, e o arquivo de teste não conta como extensão", () => {
  exigirExtensoesDoPacote([]);
  exigirExtensoesDoPacote(["pergunta.ts"]);
  for (const inexistente of ["plantao.ts", "guarda.test.ts", "../skills/x.ts"])
    assert.throws(
      () => {
        exigirExtensoesDoPacote([inexistente]);
      },
      (erro: unknown) =>
        erro instanceof ErroDeRegra &&
        erro.message.includes(`"${inexistente}"`) &&
        erro.message.includes("uma destas: guarda.ts, pergunta.ts"),
    );
});
