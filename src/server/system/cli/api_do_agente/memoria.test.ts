/**
 * `memoria lembrar` contra o servidor de verdade e banco real: devolve os fatos da persona da execução, grava a
 * lembrança, e a recusa (sem situação, sem persona, outro processo) não grava nada.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cenarioDaApiDoAgente,
  contagemDasTabelas,
  encerrarProcessoDoTicket,
  servirApiDoAgente,
  TICKETS_DA_API_DO_AGENTE as TICKETS,
  tokenDoTicket,
} from "../../../../../apoio-testes/cenarios/cenario_da_api_do_agente.ts";
import { inserirFato } from "../../../../modulos/sessoes/memoria/armazenamento/fatos.ts";
import { ErroDaApiDoAgente, RespostaMemoriaLembrar } from "../../api/contrato/agente/agente.ts";

const CAMINHO = "/api/agente/memoria/lembrar";
const DESENVOLVIMENTO = 1;

function cenarioComPersona() {
  const { banco } = cenarioDaApiDoAgente();
  banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = 'e-I-206-T9'").run(DESENVOLVIMENTO);
  return banco;
}

const lembrancas = (banco: ReturnType<typeof cenarioComPersona>) =>
  banco
    .prepare("SELECT fato_id, demanda_id, execucao_id FROM lembranca_memoria_persona")
    .all()
    .map((linha) => ({ ...linha }));

function semearFato(banco: ReturnType<typeof cenarioComPersona>, persona_id: number, fato: string): number {
  return inserirFato(banco, {
    persona_id,
    fato,
    resultado: "deu errado",
    conclusao: "faça diferente",
    justificativa: "aconteceu",
    demanda_id: "I-1",
    em: "2026-10-01T12:00:00.000Z",
  });
}

test("devolve os fatos da persona da execução, sem os de outra persona, e grava a lembrança", async () => {
  const banco = cenarioComPersona();
  const id = semearFato(banco, DESENVOLVIMENTO, "migração do banco quebrou");
  semearFato(banco, 2, "migração de outra persona");
  const pedir = await servirApiDoAgente(banco);
  const resposta = await pedir("POST", CAMINHO, {
    token: tokenDoTicket(TICKETS.corretivo),
    corpo: { situacao: "migracao" },
  });
  assert.equal(resposta.status, 200);
  assert.deepEqual(RespostaMemoriaLembrar.parse(resposta.json), {
    fatos: [{ id, fato: "migração do banco quebrou", resultado: "deu errado", conclusao: "faça diferente" }],
  });
  assert.deepEqual(lembrancas(banco), [{ fato_id: id, demanda_id: "I-206", execucao_id: "e-I-206-T9" }]);
  banco.close();
});

test("CA-7: sem situação a rota pede a situação; a execução sem persona é recusada; nada é gravado", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const antes = contagemDasTabelas(banco);
  const semSituacao = await pedir("POST", CAMINHO, { token: tokenDoTicket(TICKETS.corretivo), corpo: {} });
  assert.deepEqual(ErroDaApiDoAgente.parse(semSituacao.json), {
    mensagem: "falta a situação a lembrar (passe --situacao <a situação em que você está>)",
    codigo_de_saida: 1,
  });
  const semPersona = await pedir("POST", CAMINHO, {
    token: tokenDoTicket(TICKETS.estresse),
    corpo: { situacao: "qualquer" },
  });
  assert.match(ErroDaApiDoAgente.parse(semPersona.json).mensagem, /a memória é da persona/);
  assert.deepEqual(contagemDasTabelas(banco), antes);
  banco.close();
});

test("o token de processo encerrado ou ausente é recusado sem gravar", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const antes = contagemDasTabelas(banco);
  assert.equal((await pedir("POST", CAMINHO, { corpo: { situacao: "x" } })).status, 401);
  encerrarProcessoDoTicket(banco, TICKETS.corretivo);
  const encerrado = await pedir("POST", CAMINHO, { token: tokenDoTicket(TICKETS.corretivo), corpo: { situacao: "x" } });
  assert.equal(encerrado.status, 401);
  assert.deepEqual(contagemDasTabelas(banco), { ...antes });
  banco.close();
});
