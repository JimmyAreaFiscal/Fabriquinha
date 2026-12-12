/**
 * O schema da persona e as regras do nome e do histórico: e-mail válido, nome único sem distinguir maiúsculas, e só o
 * campo que realmente mudou vira diferença.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ZodError } from "zod";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  AlteracaoDaPersona,
  diferencasDaAlteracao,
  NovaPersona,
  type Persona,
  recusarNomeRepetido,
} from "./persona.ts";

const entrada = {
  nome: "Revisão",
  papel: "Revisa",
  autor_git: { nome: "Revisão", email: "revisao@fabriquinha.local" },
  prompt_base: "Revise.",
  modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  effort: "medium",
};
const persona: Persona = NovaPersona.transform((nova) => ({ ...nova, id: 1 })).parse(entrada);

test("o e-mail do autor Git sem arroba é recusado com uma mensagem que cita o e-mail", () => {
  const resultado = NovaPersona.safeParse({ ...entrada, autor_git: { nome: "Revisão", email: "sem-arroba" } });
  assert.ok(resultado.error instanceof ZodError);
  assert.match(resultado.error.issues.map(({ message }) => message).join(), /e-mail/);
});

test("a alteração não aceita o nome nem campo desconhecido, e aceita só parte dos campos", () => {
  assert.throws(() => AlteracaoDaPersona.parse({ nome: "Outro" }), ZodError);
  assert.deepEqual(AlteracaoDaPersona.parse({ effort: "high" }), { effort: "high" });
});

test("o nome repetido é recusado sem distinguir maiúsculas de minúsculas, e o nome novo passa", () => {
  assert.throws(
    () => {
      recusarNomeRepetido("REVISÃO", [persona]);
    },
    (erro) => erro instanceof ErroDeRegra && /Revisão|REVISÃO/.test(erro.message),
  );
  assert.doesNotThrow(() => {
    recusarNomeRepetido("Auditoria", [persona]);
  });
});

test("só o campo com valor diferente vira diferença, com o valor como texto", () => {
  const diferencas = diferencasDaAlteracao(
    persona,
    AlteracaoDaPersona.parse({
      modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" },
      effort: "medium",
      autor_git: { nome: "Revisão", email: "outro@fabriquinha.local" },
    }),
  );
  assert.deepEqual(diferencas, [
    {
      campo: "autor_git",
      valor_anterior: "Revisão <revisao@fabriquinha.local>",
      valor_novo: "Revisão <outro@fabriquinha.local>",
    },
    { campo: "modelo", valor_anterior: "claude-bridge/claude-opus-5-5", valor_novo: "claude-bridge/claude-sonnet-5-5" },
  ]);
});
