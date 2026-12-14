/**
 * O `lembrar` do agente contra banco real: devolve os fatos da persona da execução e recusa a execução sem persona e a
 * situação vazia.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  abrirTrabalhoDoAgente,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  INSTANTE_DO_CENARIO,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { inserirFato } from "../../../../sessoes/memoria/armazenamento/fatos.ts";
import { escopoDoProcessoAberto } from "./escopo.ts";
import { lembrarFatosDaPersona } from "./memoria_do_agente.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const DESENVOLVIMENTO = 1;

function cenario(persona_id?: number) {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-206", "em_execucao", {
      rodadas: [montarRodada("I-206", 2, "implementar")],
      tickets: [montarTicket("I-206", 9, "implementar", { rodada_id: 2, estado: "em_execucao" })],
    }),
  );
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-206", ticket_id: 9 });
  if (persona_id !== undefined) {
    banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(persona_id, trabalho_id);
  }
  return { banco, agente: escopoDoProcessoAberto(banco, { id: trabalho_id }), modulos: modulosDoCicloDeTeste(banco) };
}

const lembrancas = (banco: ReturnType<typeof cenario>["banco"]) =>
  banco
    .prepare("SELECT fato_id, demanda_id, execucao_id FROM lembranca_memoria_persona")
    .all()
    .map((linha) => ({ ...linha }));

test("devolve o fato da persona da execução e grava a lembrança com a demanda e a execução", () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO);
  const id = inserirFato(banco, {
    persona_id: DESENVOLVIMENTO,
    fato: "migração quebrou",
    resultado: "banco travou",
    conclusao: "teste a migração",
    justificativa: "aconteceu",
    demanda_id: "I-1",
    em: INSTANTE_DO_CENARIO,
  });
  const fatos = lembrarFatosDaPersona(modulos, agente, "migração", relogioFixo(INSTANTE_DO_CENARIO));
  assert.deepEqual(fatos, [{ id, fato: "migração quebrou", resultado: "banco travou", conclusao: "teste a migração" }]);
  assert.deepEqual(lembrancas(banco), [{ fato_id: id, demanda_id: "I-206", execucao_id: "e-I-206-T9" }]);
});

test("CA-7: a execução sem persona é recusada dizendo que a memória é da persona", () => {
  const { agente, modulos } = cenario();
  assert.throws(
    () => lembrarFatosDaPersona(modulos, agente, "qualquer", relogioFixo(INSTANTE_DO_CENARIO)),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("a memória é da persona"),
  );
});

test("a situação vazia é recusada", () => {
  const { agente, modulos } = cenario(DESENVOLVIMENTO);
  assert.throws(
    () => lembrarFatosDaPersona(modulos, agente, "  ", relogioFixo(INSTANTE_DO_CENARIO)),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("falta a situação"),
  );
});
