/**
 * A rota que abre a conversa com a persona: a sessão nasce nova, sem demanda nem ticket, e a persona que não existe é 404
 * sem abrir sessão.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { instalarPiFalso } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { montarSessoesDeAgente } from "../../../../modulos/sessoes/publico.ts";
import { ConversaComPersonaAberta } from "../contrato/personas.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const DESENVOLVIMENTO = 1;

test("CA-1: POST /api/personas/:id/conversas abre uma sessão nova da persona, sem demanda nem ticket", async () => {
  const { banco, raiz } = abrirBancoTemporario();
  const piFalso = instalarPiFalso(raiz).roteirizar([{ resposta: "", usuario: false }]);
  const { pedir } = await servir(banco);

  const resposta = await pedir(`/api/personas/${String(DESENVOLVIMENTO)}/conversas`, { metodo: "POST", corpo: {} });

  assert.equal(resposta.status, 200);
  const { sessao_id } = ConversaComPersonaAberta.parse(resposta.json());
  const sessoes = banco.prepare("SELECT id, demanda_id, ticket_id FROM trabalho_agentico").all();
  assert.deepEqual(
    sessoes.map(({ id, demanda_id, ticket_id }) => [id, demanda_id, ticket_id]),
    [[sessao_id, null, null]],
  );
  assert.deepEqual(
    banco
      .prepare("SELECT persona_id FROM conversa_com_persona WHERE trabalho_id = ?")
      .all(sessao_id)
      .map((l) => l.persona_id),
    [DESENVOLVIMENTO],
  );
  await esperarCondicaoOuFalhar(() => piFalso.prompts().length > 0, "o prompt da conversa chegar ao pi");
  const execucao = String(banco.prepare("SELECT id FROM processo_do_trabalho").get()?.id);
  await montarSessoesDeAgente({ banco }).encerrar(execucao);
});

test("CA-7: a persona que não existe responde 404, com a mensagem, e nenhuma sessão é criada", async () => {
  const { banco } = abrirBancoTemporario();
  const { pedir } = await servir(banco);

  const resposta = await pedir("/api/personas/999/conversas", { metodo: "POST", corpo: {} });

  assert.equal(resposta.status, 404);
  assert.match(resposta.json().erro ?? "", /a persona não existe/);
  assert.deepEqual(banco.prepare("SELECT id FROM trabalho_agentico").all(), []);
});
