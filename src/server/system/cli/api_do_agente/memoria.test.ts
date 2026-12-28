/**
 * `memoria lembrar`, `refletir` e `aprender` contra o servidor de verdade e banco real: devolve os fatos da persona da execução, grava a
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
import { MODELO_INDISPONIVEL } from "../../../../modulos/sessoes/publico.ts";
import {
  ErroDaApiDoAgente,
  RespostaMemoriaAprender,
  RespostaMemoriaLembrar,
  RespostaMemoriaRefletir,
} from "../../api/contrato/agente/agente.ts";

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

test("CA-5: sem o modelo, lembrar sai com código 1 dizendo que a busca por semelhança está indisponível", async () => {
  const banco = cenarioComPersona();
  semearFato(banco, DESENVOLVIMENTO, "migração do banco quebrou");
  const pedir = await servirApiDoAgente(banco, MODELO_INDISPONIVEL);
  const antes = contagemDasTabelas(banco);
  const resposta = await pedir("POST", CAMINHO, {
    token: tokenDoTicket(TICKETS.corretivo),
    corpo: { situacao: "migração" },
  });
  const erro = ErroDaApiDoAgente.parse(resposta.json);
  assert.equal(erro.codigo_de_saida, 1);
  assert.match(erro.mensagem, /^a busca por semelhança está indisponível/);
  assert.deepEqual(contagemDasTabelas(banco), antes);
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

const REFLETIR = "/api/agente/memoria/refletir";
const APRENDER = "/api/agente/memoria/aprender";
const fato = {
  fato: "mock passou",
  resultado: "deploy quebrou",
  conclusao: "use o banco real",
  justificativa: "custou caro",
};
const aprendizado = { aprendizado: "evitar mock", justificativa: "o deploy quebrou", texto: "# Memória\n- [E 1] x\n" };

function cenarioDaReflexao() {
  const banco = cenarioComPersona();
  banco.prepare("UPDATE ticket_demanda SET etapa = 'encerrar_demanda' WHERE ticket_id = 9").run();
  return banco;
}

test("CA-2: refletir o fato semelhante sai com código 1, o pedido de compilar e nada gravado", async () => {
  const banco = cenarioDaReflexao();
  const id = semearFato(banco, DESENVOLVIMENTO, "mock passou");
  const pedir = await servirApiDoAgente(banco);
  const resposta = await pedir("POST", REFLETIR, { token: tokenDoTicket(TICKETS.corretivo), corpo: fato });
  const erro = ErroDaApiDoAgente.parse(resposta.json);
  assert.equal(erro.codigo_de_saida, 1);
  assert.ok(erro.mensagem.includes(`#${String(id)} mock passou | conclusão: faça diferente`), erro.mensagem);
  assert.match(erro.mensagem, /--substitui/);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM fato_memoria_persona").get()?.n, 1);
  banco.close();
});

test("CA-1 e CA-4: na reflexão, refletir grava o fato e aprender grava o memoria.md novo", async () => {
  const banco = cenarioDaReflexao();
  const pedir = await servirApiDoAgente(banco);
  const token = tokenDoTicket(TICKETS.corretivo);
  const refletido = await pedir("POST", REFLETIR, { token, corpo: fato });
  assert.equal(refletido.status, 200);
  RespostaMemoriaRefletir.parse(refletido.json);
  const aprendido = await pedir("POST", APRENDER, { token, corpo: aprendizado });
  assert.deepEqual(RespostaMemoriaAprender.parse(aprendido.json), { versao: 1 });
  assert.equal(banco.prepare("SELECT COUNT(*) AS n FROM fato_memoria_persona").get()?.n, 1);
  banco.close();
});

test("CA-8 e CA-9: fora da reflexão, refletir e aprender saem com código 1 e não gravam nada", async () => {
  const banco = cenarioComPersona();
  const pedir = await servirApiDoAgente(banco);
  const antes = contagemDasTabelas(banco);
  const token = tokenDoTicket(TICKETS.corretivo);
  const refletido = await pedir("POST", REFLETIR, { token, corpo: fato });
  assert.deepEqual(ErroDaApiDoAgente.parse(refletido.json).codigo_de_saida, 1);
  assert.match(ErroDaApiDoAgente.parse(refletido.json).mensagem, /refletir só vale na reflexão/);
  const aprendido = await pedir("POST", APRENDER, { token, corpo: aprendizado });
  assert.equal(ErroDaApiDoAgente.parse(aprendido.json).codigo_de_saida, 1);
  assert.match(ErroDaApiDoAgente.parse(aprendido.json).mensagem, /aprender só vale na reflexão/);
  assert.deepEqual(contagemDasTabelas(banco), antes);
  banco.close();
});
