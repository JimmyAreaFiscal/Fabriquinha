/**
 * O cadastro das personas: criar com a validação do e-mail e do nome, alterar mantendo id e nome com o histórico por
 * campo, e ler com o histórico.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ZodError } from "zod";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { listarPersonas } from "../armazenamento/personas.ts";
import {
  alterarPersona,
  criarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  sementeDoRostoDaPersona,
} from "./cadastro_de_personas.ts";

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const entrada = {
  nome: "Auditoria",
  papel: "Audita",
  autor_git: { nome: "Auditoria", email: "auditoria@fabriquinha.local" },
  prompt_base: "Audite.",
  modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
  effort: "high",
};

test("a persona nova entra na lista; e-mail inválido e nome repetido são recusados sem gravar nada", () => {
  const banco = bancoEmMemoria();
  assert.equal(criarPersona(banco, entrada).id, 9);
  assert.throws(
    () => criarPersona(banco, { ...entrada, nome: "Outra", autor_git: { nome: "x", email: "sem-arroba" } }),
    ZodError,
  );
  assert.throws(
    () => criarPersona(banco, { ...entrada, nome: "Revisão" }),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("Revisão") && erro.message.includes("repetido"),
  );
  assert.deepEqual(
    listarPersonas(banco).map(({ nome }) => nome),
    [
      "Desenvolvimento",
      "Revisão",
      "Encerramento",
      "Johnny Dev",
      "Ruth Tech Lead",
      "Amanda QA",
      "Montesquieu Revisor",
      "Fátima",
      "Auditoria",
    ],
  );
  banco.close();
});

test("trocar o modelo mantém o id e o nome e registra campo, valor anterior, valor novo e instante", () => {
  const banco = bancoEmMemoria();
  const instante = "2026-12-08T10:00:00.000Z";
  const alterada = alterarPersona(
    banco,
    1,
    { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } },
    instante,
  );
  assert.deepEqual([alterada.id, alterada.nome, alterada.modelo.nome], [1, "Desenvolvimento", "claude-opus-5-5"]);
  assert.deepEqual(lerPersona(banco, 1).historico, [
    {
      campo: "modelo",
      valor_anterior: "claude-bridge/claude-sonnet-5-5",
      valor_novo: "claude-bridge/claude-opus-5-5",
      alterada_em: instante,
    },
  ]);
  alterarPersona(banco, 1, { effort: "medium" }, instante);
  assert.equal(lerPersona(banco, 1).historico.length, 1, "o mesmo valor não gera histórico");
  banco.close();
});

test("alterar ou ler a persona que não existe é ErroDeInexistente, e o nome não é alterável", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => alterarPersona(banco, 99, { effort: "low" }, "2026-12-08T10:00:00.000Z"), ErroDeInexistente);
  assert.throws(() => lerPersona(banco, 99), ErroDeInexistente);
  assert.throws(() => alterarPersona(banco, 1, { nome: "Outro" }, "2026-12-08T10:00:00.000Z"), ZodError);
  banco.close();
});

test("a persona criada ganha uma semente aleatória, e gerar outro rosto a troca sem gravar histórico", () => {
  const banco = bancoEmMemoria();
  const { id } = criarPersona(banco, entrada);
  const outra = criarPersona(banco, { ...entrada, nome: "Outra" });
  const primeira = sementeDoRostoDaPersona(banco, id);
  assert.notEqual(primeira, sementeDoRostoDaPersona(banco, outra.id));
  gerarOutroRostoDaPersona(banco, id);
  assert.notEqual(sementeDoRostoDaPersona(banco, id), primeira);
  assert.deepEqual(lerPersona(banco, id).historico, []);
  banco.close();
});

test("o rosto da persona que não existe é ErroDeInexistente, e nenhuma semente muda", () => {
  const banco = bancoEmMemoria();
  const antes = [1, 2, 3].map((id) => sementeDoRostoDaPersona(banco, id));
  assert.throws(() => sementeDoRostoDaPersona(banco, 999), ErroDeInexistente);
  assert.throws(() => {
    gerarOutroRostoDaPersona(banco, 999);
  }, ErroDeInexistente);
  assert.deepEqual(
    [1, 2, 3].map((id) => sementeDoRostoDaPersona(banco, id)),
    antes,
  );
  banco.close();
});
