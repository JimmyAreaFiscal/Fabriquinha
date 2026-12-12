import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { gravarRespostaAutomatica } from "./respostas_automaticas.ts";

test("a resposta automática grava a pergunta, a resposta, a execução que perguntou, a persona e o instante", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const registro = {
    pergunta: "Corrijo a issue?",
    resposta: "Sim",
    processo_id: trabalho_id,
    persona_id: 1,
    respondida_em: "2026-01-02T00:00:00.000Z",
  };

  gravarRespostaAutomatica(banco, registro);

  const { id: _id, ...gravada } = banco.prepare("SELECT * FROM resposta_automatica").get() ?? {};
  assert.deepEqual(gravada, registro);
  assert.throws(() => {
    gravarRespostaAutomatica(banco, { ...registro, persona_id: 999 });
  }, /FOREIGN KEY constraint failed/);
  fechar();
});
