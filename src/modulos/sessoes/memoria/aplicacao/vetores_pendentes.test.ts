import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { modeloFalso } from "../../../../../apoio-testes/falsos/modelo_falso.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { VERSAO_DA_BUSCA_POR_SEMELHANCA } from "../../../../shared/armazenamento/migracoes/migracoes_de_sessoes.ts";
import { arquivarFato, inserirFato } from "../armazenamento/fatos.ts";
import { MODELO_INDISPONIVEL, type ModeloDeSemelhanca } from "../nucleo/semelhanca.ts";
import { lembrarFatos } from "./fatos_da_persona.ts";
import { calcularVetoresPendentes } from "./vetores_pendentes.ts";

const T = "2026-10-01T12:00:00.000Z";

function bancoEmMemoria(versao?: number): DatabaseSync {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, versao);
  return banco;
}

const semear = (banco: DatabaseSync, fato: string, persona_id = 1): number =>
  inserirFato(banco, {
    persona_id,
    fato,
    resultado: "r",
    conclusao: "c",
    justificativa: "j",
    demanda_id: "I-1",
    em: T,
  });

const vetores = (banco: DatabaseSync) =>
  banco
    .prepare("SELECT fato_id, modelo FROM vetor_memoria_persona ORDER BY fato_id")
    .all()
    .map(({ fato_id, modelo }) => [fato_id, modelo]);

function modeloQueAnotaOsLotes(nome = "modelo-falso") {
  const lotes: string[][] = [];
  const falso = modeloFalso({}, nome);
  const modelo: ModeloDeSemelhanca = {
    nome,
    vetorizar: (papel, textos) => {
      lotes.push([...textos]);
      return falso.vetorizar(papel, textos);
    },
  };
  return { modelo, lotes };
}

test("calcula em lotes de 4 o que falta nos fatos ativos, e recalcula quando o modelo muda", async () => {
  const banco = bancoEmMemoria();
  const ids = [1, 2, 3, 4, 5, 6].map((n) => semear(banco, `fato ${String(n)}`));
  arquivarFato(banco, 1, semear(banco, "arquivado"), T);
  const primeiro = modeloQueAnotaOsLotes();

  await calcularVetoresPendentes(banco, primeiro.modelo);

  assert.deepEqual(primeiro.lotes, [
    ["fato 1 c", "fato 2 c", "fato 3 c", "fato 4 c"],
    ["fato 5 c", "fato 6 c"],
  ]);
  assert.deepEqual(
    vetores(banco),
    ids.map((id) => [id, "modelo-falso"]),
  );

  await calcularVetoresPendentes(banco, { ...MODELO_INDISPONIVEL, nome: "modelo-falso" });

  await calcularVetoresPendentes(banco, modeloQueAnotaOsLotes("outro").modelo);
  assert.deepEqual(
    vetores(banco),
    ids.map((id) => [id, "outro"]),
  );
  banco.close();
});

test("com a persona, calcula só os fatos dela", async () => {
  const banco = bancoEmMemoria();
  const daPrimeira = semear(banco, "um", 1);
  semear(banco, "dois", 2);

  await calcularVetoresPendentes(banco, modeloFalso(), { persona_id: 1 });

  assert.deepEqual(vetores(banco), [[daPrimeira, "modelo-falso"]]);
  banco.close();
});

test("interrompido, não grava o lote em andamento nem começa outro", async () => {
  const banco = bancoEmMemoria();
  for (let n = 1; n <= 6; n++) semear(banco, `fato ${String(n)}`);
  const interrupcao = new AbortController();
  const { modelo, lotes } = modeloQueAnotaOsLotes();

  const calculo = calcularVetoresPendentes(banco, modelo, { sinal: interrupcao.signal });
  interrupcao.abort();
  await calculo;

  assert.equal(lotes.length, 1);
  assert.deepEqual(vetores(banco), []);
  banco.close();
});

test("CA-8: o fato gravado antes da busca por semelhança é lembrado depois que os vetores são calculados", async () => {
  const banco = bancoEmMemoria(VERSAO_DA_BUSCA_POR_SEMELHANCA - 1);
  banco.exec(`INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
    VALUES (1, 'antigo', 'r', 'c', 'j', 'I-1', '${T}')`);
  migrarBancoDaFabriquinha(banco);

  await calcularVetoresPendentes(banco, modeloFalso());
  const lembrados = await lembrarFatos(banco, modeloFalso(), {
    persona_id: 1,
    situacao: "s",
    demanda_id: "I-2",
    execucao_id: "E-1",
    da_reflexao: false,
    em: T,
  });

  assert.deepEqual(
    lembrados.map(({ fato }) => fato),
    ["antigo"],
  );
  banco.close();
});
