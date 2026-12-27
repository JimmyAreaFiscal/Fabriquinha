import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { apagarDesenvolvimentoDasDemandas } from "./agregado_da_demanda.ts";
import { type ComentarioDoPR, gravarComentarioDoPR, lerComentariosDoPR } from "./comentarios_do_pr.ts";

const comentario = (campos: Partial<ComentarioDoPR> = {}): ComentarioDoPR => ({
  demanda_id: "I-1",
  pr: 7,
  thread: "t1",
  autor: "revisora",
  texto: "falta o caso vazio",
  url: "https://h/pr/7#t1",
  problema: 1,
  estado: "aberto",
  ...campos,
});

function bancoComProblema(): DatabaseSync {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, {
    ...agregadoNoEstado("I-1", "revisar_demanda"),
    problemas: [
      {
        demanda_id: "I-1",
        numero: 1,
        origem: "fabriquinha",
        passo: "check_final",
        descricao: "comentário aberto",
        registrado_em: "2026-01-01T00:00:00.000Z",
        ticket_id: 4,
      },
    ],
  });
  return banco;
}

test("o comentário volta como foi gravado, sem as colunas vazias, só no PR dele e na ordem de gravação", () => {
  const banco = bancoComProblema();
  const completo = comentario({
    thread: "t2",
    arquivo: "src/app.py",
    linha: 12,
    resposta: "Corrigido no commit abc1234",
    desfecho: "corrigido",
    indicacao: "cite o teste",
    estado: "proposta",
  });
  gravarComentarioDoPR(banco, completo);
  gravarComentarioDoPR(banco, comentario());
  gravarComentarioDoPR(banco, comentario({ pr: 8 }));

  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 7), [completo, comentario()]);
  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 8), [comentario({ pr: 8 })]);
});

test("gravar de novo a mesma thread substitui o comentário sem mudar a ordem", () => {
  const banco = bancoComProblema();
  gravarComentarioDoPR(banco, comentario());
  gravarComentarioDoPR(banco, comentario({ thread: "t2" }));
  const aceita = comentario({ resposta: "não vale", desfecho: "nao_corrigido", estado: "aceita" });

  gravarComentarioDoPR(banco, aceita);

  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 7), [aceita, comentario({ thread: "t2" })]);
});

test("o comentário da rodada volta sem problema e a mesma thread gravada de novo passa ao ticket novo", () => {
  const banco = bancoComProblema();
  const daRodada = comentario({ problema: undefined, rodada_id: 2, ticket_id: 5 });
  gravarComentarioDoPR(banco, daRodada);
  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 7), [JSON.parse(JSON.stringify(daRodada))]);

  gravarComentarioDoPR(banco, { ...daRodada, rodada_id: 3, ticket_id: 8, ticket_da_reprovacao_id: 9 });

  assert.deepEqual(
    lerComentariosDoPR(banco, "I-1", 7).map((c) => [c.rodada_id, c.ticket_id, c.ticket_da_reprovacao_id]),
    [[3, 8, 9]],
  );
});

test("recusa proposta sem resposta ou desfecho e comentário de um problema que não existe", () => {
  const banco = bancoComProblema();

  for (const estado of ["proposta", "aceita", "respondida", "postada"] as const) {
    assert.throws(() => {
      gravarComentarioDoPR(banco, comentario({ estado }));
    }, /CHECK/);
  }
  assert.throws(() => {
    gravarComentarioDoPR(banco, comentario({ problema: 9 }));
  }, /FOREIGN KEY/);
  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 7), []);
});

test("a remoção do desenvolvimento da demanda leva os comentários junto", () => {
  const banco = bancoComProblema();
  gravarComentarioDoPR(banco, comentario());

  apagarDesenvolvimentoDasDemandas(banco, ["I-1"]);

  assert.deepEqual(lerComentariosDoPR(banco, "I-1", 7), []);
});
