/**
 * A consolidação: arquiva com origem `consolidacao` o fato que ficou 14 demandas sem ser lembrado no trabalho (ou sem
 * ser lembrado desde a criação), só entre 21h00 e 23h59 em Brasília, sem apagar e sem mudar nada ao repetir.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { inserirReprocessamentoDaMemoria } from "../armazenamento/entradas.ts";
import { inserirFato, inserirLembrancaDoFato } from "../armazenamento/fatos.ts";
import { consolidarFatosDaMemoria } from "./consolidacao_da_memoria.ts";

const CRIACAO = "2026-10-01T12:00:00.000Z";
const LEMBRANCA = "2026-10-01T13:00:00.000Z";
const RELOGIO_AS_21H00 = relogioFixo("2026-10-02T00:00:00.000Z");
const RELOGIO_AS_21H30 = relogioFixo("2026-10-02T00:30:00.000Z");
const RELOGIO_AS_22H = relogioFixo("2026-10-02T01:00:00.000Z");
const RELOGIO_AS_20H59 = relogioFixo("2026-10-01T23:59:00.000Z");
const RELOGIO_AS_00H00 = relogioFixo("2026-10-02T03:00:00.000Z");

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const criarFato = (banco: DatabaseSync, personaId = 1, demandaId = "I-1"): number =>
  inserirFato(banco, {
    persona_id: personaId,
    fato: "a migração quebrou",
    resultado: "deu errado",
    conclusao: "faça diferente",
    justificativa: "aconteceu duas vezes",
    demanda_id: demandaId,
    em: CRIACAO,
  });
const lembrarFato = (banco: DatabaseSync, fatoId: number, demandaId = "I-2"): void => {
  inserirLembrancaDoFato(banco, {
    fato_id: fatoId,
    demanda_id: demandaId,
    execucao_id: "E-1",
    da_reflexao: false,
    em: LEMBRANCA,
  });
};
const reprocessarDemandas = (banco: DatabaseSync, quantidade: number, personaId = 1): void => {
  for (let n = 1; n <= quantidade; n++) {
    inserirReprocessamentoDaMemoria(banco, {
      persona_id: personaId,
      demanda_id: `I-${String(100 + n)}`,
      resultado: n % 2 === 0 ? "sucesso" : "falha",
      ...(n % 2 === 0 ? {} : { motivo: "caiu" }),
      em: `2026-10-01T14:${String(n).padStart(2, "0")}:00.000Z`,
    });
  }
};
const arquivamento = (banco: DatabaseSync, id: number) => ({
  ...banco.prepare("SELECT arquivado_em, arquivado_por FROM fato_memoria_persona WHERE id = ?").get(id),
});
const ATIVO = { arquivado_em: null, arquivado_por: null };

test("CA-12: o fato sem lembrança no trabalho nas últimas 14 demandas é arquivado às 21h, sem ser apagado", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  lembrarFato(banco, id);
  reprocessarDemandas(banco, 14);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H00);

  assert.deepEqual(arquivamento(banco, id), {
    arquivado_em: "2026-10-02T00:00:00.000Z",
    arquivado_por: "consolidacao",
  });
  banco.close();
});

test("CA-13: o fato sem lembrança no trabalho nas últimas 13 demandas continua ativo", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  lembrarFato(banco, id);
  reprocessarDemandas(banco, 13);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);

  assert.deepEqual(arquivamento(banco, id), ATIVO);
  banco.close();
});

test("a lembrança da reflexão não zera o prazo nem tira a demanda dela da conta", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  for (const [demanda_id, em] of [
    ["I-101", LEMBRANCA],
    ["I-114", "2026-10-01T15:00:00.000Z"],
  ] as const) {
    inserirLembrancaDoFato(banco, { fato_id: id, demanda_id, execucao_id: "E-9", da_reflexao: true, em });
  }
  reprocessarDemandas(banco, 14);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);

  assert.equal(arquivamento(banco, id).arquivado_por, "consolidacao");
  banco.close();
});

test("a demanda em que o fato foi lembrado não conta: 14 demandas com ela ainda é ativo, 15 arquiva", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  lembrarFato(banco, id, "I-101");
  reprocessarDemandas(banco, 14);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);
  assert.deepEqual(arquivamento(banco, id), ATIVO);

  reprocessarDemandas(banco, 15);
  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);
  assert.equal(arquivamento(banco, id).arquivado_por, "consolidacao");
  banco.close();
});

test("a demanda que criou o fato não conta: 14 demandas com ela ainda é ativo, 15 arquiva", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco, 1, "I-101");
  reprocessarDemandas(banco, 14);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_22H);
  assert.deepEqual(arquivamento(banco, id), ATIVO);

  reprocessarDemandas(banco, 15);
  consolidarFatosDaMemoria(banco, RELOGIO_AS_22H);
  assert.equal(arquivamento(banco, id).arquivado_por, "consolidacao");
  banco.close();
});

test("a demanda repetida no reprocessamento conta uma vez só", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  lembrarFato(banco, id);
  reprocessarDemandas(banco, 13);
  inserirReprocessamentoDaMemoria(banco, {
    persona_id: 1,
    demanda_id: "I-101",
    resultado: "sucesso",
    em: "2026-10-01T15:00:00.000Z",
  });

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);

  assert.deepEqual(arquivamento(banco, id), ATIVO);
  banco.close();
});

test("a última lembrança é a que conta, e as demandas de outra persona não contam", () => {
  const banco = bancoEmMemoria();
  const lembradoDepois = criarFato(banco);
  const deOutraPersona = criarFato(banco);
  lembrarFato(banco, lembradoDepois);
  inserirLembrancaDoFato(banco, {
    fato_id: lembradoDepois,
    demanda_id: "I-3",
    execucao_id: "E-2",
    da_reflexao: false,
    em: "2026-10-01T14:10:30.000Z",
  });
  reprocessarDemandas(banco, 20);
  banco.exec(`UPDATE fato_memoria_persona SET persona_id = 2 WHERE id = ${String(deOutraPersona)}`);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_21H30);

  assert.deepEqual(arquivamento(banco, lembradoDepois), ATIVO);
  assert.deepEqual(arquivamento(banco, deOutraPersona), ATIVO);
  banco.close();
});

test("o fato nunca lembrado, criado antes das 14 últimas demandas, é arquivado às 22h", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  reprocessarDemandas(banco, 14);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_22H);

  assert.equal(arquivamento(banco, id).arquivado_por, "consolidacao");
  banco.close();
});

test("o fato criado depois das demandas não é arquivado", () => {
  const banco = bancoEmMemoria();
  reprocessarDemandas(banco, 20);
  const id = inserirFato(banco, {
    persona_id: 1,
    fato: "a migração quebrou",
    resultado: "deu errado",
    conclusao: "faça diferente",
    justificativa: "aconteceu duas vezes",
    demanda_id: "I-1",
    em: "2026-10-01T16:00:00.000Z",
  });

  consolidarFatosDaMemoria(banco, RELOGIO_AS_22H);

  assert.deepEqual(arquivamento(banco, id), ATIVO);
  banco.close();
});

test("CA-4 e CA-5: às 20h59 e à 00h00 de Brasília o fato que cumpre o critério continua ativo", () => {
  const banco = bancoEmMemoria();
  const id = criarFato(banco);
  reprocessarDemandas(banco, 20);

  consolidarFatosDaMemoria(banco, RELOGIO_AS_20H59);
  consolidarFatosDaMemoria(banco, RELOGIO_AS_00H00);

  assert.deepEqual(arquivamento(banco, id), ATIVO);
  banco.close();
});

test("CA-6: repetir a consolidação mantém os mesmos fatos arquivados e não muda nenhum outro", () => {
  const banco = bancoEmMemoria();
  const arquivados = [criarFato(banco), criarFato(banco), criarFato(banco)];
  reprocessarDemandas(banco, 20);
  const recente = inserirFato(banco, {
    persona_id: 1,
    fato: "o deploy falhou",
    resultado: "deu errado",
    conclusao: "faça diferente",
    justificativa: "aconteceu duas vezes",
    demanda_id: "I-1",
    em: "2026-10-01T16:00:00.000Z",
  });
  consolidarFatosDaMemoria(banco, relogioFixo("2026-10-02T00:00:00.000Z"));

  consolidarFatosDaMemoria(banco, relogioFixo("2026-10-02T00:01:00.000Z"));

  for (const id of arquivados) {
    assert.deepEqual(arquivamento(banco, id), {
      arquivado_em: "2026-10-02T00:00:00.000Z",
      arquivado_por: "consolidacao",
    });
  }
  assert.deepEqual(arquivamento(banco, recente), ATIVO);
  banco.close();
});
