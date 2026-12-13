/**
 * `memoria registrar` contra o servidor de verdade e banco real: grava o aprendizado na persona da execução, e a recusa
 * (sem texto, sem persona, outro processo) não grava nada.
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
import { ErroDaApiDoAgente, RespostaMemoriaRegistrar } from "../../api/contrato/agente/agente.ts";

const CAMINHO = "/api/agente/memoria";
const DESENVOLVIMENTO = 1;

function cenarioComPersona() {
  const { banco } = cenarioDaApiDoAgente();
  banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = 'e-I-206-T9'").run(DESENVOLVIMENTO);
  return banco;
}

const entradas = (banco: ReturnType<typeof cenarioComPersona>) =>
  banco.prepare("SELECT * FROM entrada_memoria_persona ORDER BY id").all();

test("CA-5: grava o aprendizado na persona da execução, com a demanda, a rodada, o ticket e a execução de origem", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const resposta = await pedir("POST", CAMINHO, {
    token: tokenDoTicket(TICKETS.corretivo),
    corpo: { texto: "rode a fitness antes de concluir" },
  });
  assert.equal(resposta.status, 200);
  assert.deepEqual(RespostaMemoriaRegistrar.parse(resposta.json), { registrado: true });
  const [entrada, ...outras] = entradas(banco);
  assert.equal(outras.length, 0);
  assert.deepEqual(
    { ...entrada, id: undefined, em: undefined },
    {
      id: undefined,
      persona_id: DESENVOLVIMENTO,
      fonte: "aprendizado",
      texto: "rode a fitness antes de concluir",
      demanda_id: "I-206",
      rodada_id: 2,
      ticket_id: 9,
      execucao_id: "e-I-206-T9",
      em: undefined,
      reprocessamento_id: null,
      artefato_tipo: null,
      artefato_id: null,
    },
  );
  banco.close();
});

test("CA-7: sem texto a rota pede o texto e nada é gravado; a execução sem persona é recusada", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const antes = contagemDasTabelas(banco);
  for (const corpo of [{}, { texto: "  " }]) {
    const semTexto = await pedir("POST", CAMINHO, { token: tokenDoTicket(TICKETS.corretivo), corpo });
    assert.deepEqual(ErroDaApiDoAgente.parse(semTexto.json), {
      mensagem: "falta o texto do aprendizado (passe --texto <o que você aprendeu>)",
      codigo_de_saida: 1,
    });
  }
  const semPersona = await pedir("POST", CAMINHO, { token: tokenDoTicket(TICKETS.estresse), corpo: { texto: "x" } });
  assert.match(ErroDaApiDoAgente.parse(semPersona.json).mensagem, /a execução e-I-206-T5 não tem persona/);
  assert.deepEqual(contagemDasTabelas(banco), antes);
  banco.close();
});

test("o token de processo encerrado ou ausente é recusado sem gravar", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const antes = contagemDasTabelas(banco);
  assert.equal((await pedir("POST", CAMINHO, { corpo: { texto: "x" } })).status, 401);
  encerrarProcessoDoTicket(banco, TICKETS.corretivo);
  const encerrado = await pedir("POST", CAMINHO, { token: tokenDoTicket(TICKETS.corretivo), corpo: { texto: "x" } });
  assert.equal(encerrado.status, 401);
  assert.deepEqual(contagemDasTabelas(banco), { ...antes });
  banco.close();
});
