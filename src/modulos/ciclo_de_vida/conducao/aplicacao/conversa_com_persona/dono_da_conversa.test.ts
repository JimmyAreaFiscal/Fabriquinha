import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirConversaDoAgente,
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { montarSessoesDeAgente } from "../../../../sessoes/publico.ts";
import { conversaComPersona, donoDaConversa, personaDoDono } from "./dono_da_conversa.ts";

test("a persona vira a dona da conversa e volta a mesma; outro tipo de dono não é persona", () => {
  assert.deepEqual(donoDaConversa(4), { tipo: "persona", id: "4" });
  assert.equal(personaDoDono(donoDaConversa(4)), 4);
  assert.equal(personaDoDono({ tipo: "ticket", id: "I-1.T1", grupo: "I-1" }), undefined);
});

test("conversaComPersona traz o resumo da conversa com a persona, e nada da sessão de ticket ou inexistente", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id: execucaoDoTicket } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const { trabalho_id, sessao } = abrirConversaDoAgente(banco, 2);
  const sessoes = montarSessoesDeAgente({ banco });

  const conversa = conversaComPersona(sessoes, sessao);
  assert.equal(conversa?.persona_id, 2);
  assert.deepEqual(
    conversa.execucoes.map(({ id }) => id),
    [trabalho_id],
  );
  assert.equal("situacao" in conversa, false);
  assert.equal(conversaComPersona(sessoes, `s-${execucaoDoTicket}`), undefined);
  assert.equal(conversaComPersona(sessoes, "nao-existe"), undefined);
  fechar();
});
