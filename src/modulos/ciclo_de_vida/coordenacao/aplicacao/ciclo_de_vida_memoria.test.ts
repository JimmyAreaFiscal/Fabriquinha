/**
 * A montagem do Ciclo de Vida liga a memória das personas à condução: a reprovação decidida pelo Auditor chega como
 * entrada pendente na persona que fez o trabalho reprovado.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirConversaDoAgente,
  INSTANTE_DO_CENARIO,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { cenarioDePlanejamento } from "../../../../../apoio-testes/cenarios/cenario_de_planejamento.ts";
import { cicloDeVidaDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { gravarTokenDaExecucao } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import { listarEntradasDaPersona, listarMemoriaDaPersona } from "../../../sessoes/publico.ts";
import { AUDITOR } from "../../etapas/publico.ts";

test("a reprovação do gate do planejamento decidida pelo ciclo grava a entrada na persona do planejar", async () => {
  const { banco } = cenarioDePlanejamento({
    estado: "gate_planejamento",
    estadoDoTicket: "em_execucao",
    comPlano: true,
  });
  banco.exec(`INSERT INTO trabalho_agentico (id, dono_tipo, dono_id, dono_grupo, modo, conversa_referencia)
    VALUES ('s-1', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'c')`);
  banco.exec(`INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, persona_id)
    VALUES ('e-1', 's-1', '2026-01-01T00:00:00.000Z', 0, 1)`);

  await cicloDeVidaDeTeste(banco).decidir(
    {
      gate: "gate_planejamento",
      demanda: "I-1",
      entrada: { resultado: "reprovado", motivo: "falta o caso de erro" },
    },
    AUDITOR,
  );

  assert.deepEqual(
    listarEntradasDaPersona(banco, 1).map(({ fonte, texto, demanda_id }) => [fonte, texto, demanda_id]),
    [["reprovacao_gate", "falta o caso de erro", "I-1"]],
  );
});

test("o token da conversa com a persona alcança lembrar, refletir e aprender, e não o ticket; encerrada, perde o token", async () => {
  const { banco } = abrirBancoTemporario();
  const { trabalho_id, sessao } = abrirConversaDoAgente(banco, 1);
  gravarTokenDaExecucao(banco, trabalho_id, "token-da-conversa");
  const agente = cicloDeVidaDeTeste(banco).doAgente("token-da-conversa");
  assert.equal(agente?.escopo.ator.trabalho_id, trabalho_id);

  agente.aprenderNaMemoria({ aprendizado: "a", justificativa: "j", texto: "# Memória" });
  const [versao] = listarMemoriaDaPersona(banco, 1);
  assert.deepEqual([versao?.origem, versao?.referencia], ["conversa", sessao]);
  assert.equal(await agente.refletirFato({ fato: "f", resultado: "r", conclusao: "c", justificativa: "j" }), 1);
  assert.deepEqual(await agente.lembrarFatos("f"), [{ id: 1, fato: "f", resultado: "r", conclusao: "c" }]);

  assert.throws(() => agente.andamento({ de: "projeto" }), {
    name: "ErroDeEscopo",
    message: "a conversa com a persona não tem ticket (use só os comandos de memoria: lembrar, refletir e aprender)",
  });

  assert.throws(() => agente.pedirVezDoE2E(), { name: "ErroDeEscopo" });
  assert.throws(
    () => {
      agente.liberarVezDoE2E();
    },
    { name: "ErroDeEscopo" },
  );

  banco.prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = ?").run(INSTANTE_DO_CENARIO, trabalho_id);
  assert.equal(cicloDeVidaDeTeste(banco).doAgente("token-da-conversa"), undefined);
  assert.throws(() => agente.aprenderNaMemoria({ aprendizado: "a", justificativa: "j", texto: "# M" }), {
    name: "ErroDeEscopo",
  });
});

test("o ciclo recusa abrir conversa com persona que não existe", () => {
  const { banco } = abrirBancoTemporario();
  assert.throws(() => cicloDeVidaDeTeste(banco).conversarComPersona(999), { name: "ErroDeInexistente" });
});
