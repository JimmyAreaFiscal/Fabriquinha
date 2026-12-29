/**
 * O reprocessamento da memória no encerramento da demanda: no sucesso da execução as entradas pendentes ficam
 * incorporadas; toda persona que atuou roda, com ou sem pendentes; na falha as entradas seguem pendentes e o que as
 * ferramentas gravaram durante a execução continua gravado.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { deletarPersona } from "../../personas/publico.ts";
import { modeloFalso } from "../../../../../apoio-testes/falsos/modelo_falso.ts";
import { lembrarFatos, refletirFato } from "./fatos_da_persona.ts";
import { aprenderNaMemoria, lerHistoricoDoArquivoDaMemoria } from "./memoria_da_persona.ts";
import { reprocessarMemoriasDaDemanda } from "./reprocessamento.ts";
import {
  listarEntradasDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
} from "./registro_de_entradas.ts";

type Executar = Parameters<typeof reprocessarMemoriasDaDemanda>[1]["executar"];

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ANTES = "2026-10-01T12:00:00.000Z";
const DEPOIS = "2026-10-02T12:00:00.000Z";

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

const registrarPendente = (banco: DatabaseSync, persona_id: number, demanda_id: string, texto: string) =>
  registrarEntradaDaMemoria(banco, { persona_id, fonte: "reprovacao_gate", texto, demanda_id, em: ANTES });

const reprocessar = (banco: DatabaseSync, demanda_id: string, personasQueAtuaram: number[], executar: Executar) =>
  reprocessarMemoriasDaDemanda(banco, { demanda_id, personasQueAtuaram, relogio: relogioFixo(DEPOIS), executar });

const pendentesDa = (banco: DatabaseSync, personaId: number) =>
  listarEntradasDaPersona(banco, personaId).filter((entrada) => entrada.reprocessamento_id === undefined);

const refletirNaExecucao = (banco: DatabaseSync, persona_id: number, fato: string) =>
  refletirFato(banco, modeloFalso(), {
    persona_id,
    fato,
    resultado: "r",
    conclusao: "c",
    justificativa: "j",
    demanda_id: "I-7",
    execucao_id: "E-1",
    em: ANTES,
  });

test("CA-12: no sucesso da execução, as entradas pendentes ficam incorporadas ao reprocessamento da demanda", async () => {
  const banco = bancoEmMemoria();
  for (const texto of ["a", "b"]) registrarPendente(banco, DESENVOLVIMENTO, "I-7", texto);

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () => Promise.resolve({ execucao_id: "E-1" }));

  assert.deepEqual(pendentesDa(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(
    listarEntradasDaPersona(banco, DESENVOLVIMENTO).map((entrada) => entrada.reprocessamento_id),
    [1, 1],
  );
  assert.deepEqual(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO), [
    { id: 1, persona_id: DESENVOLVIMENTO, demanda_id: "I-7", execucao_id: "E-1", resultado: "sucesso", em: DEPOIS },
  ]);
  banco.close();
});

test("o reprocessamento não grava versão do memoria.md: as versões são do aprender", async () => {
  const banco = bancoEmMemoria();

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () => {
    aprenderNaMemoria(banco, {
      persona_id: DESENVOLVIMENTO,
      aprendizado: "rode a fitness",
      justificativa: "reprovou",
      texto: "# Memória\n",
      demanda_id: "I-7",
      execucao_id: "E-1",
      em: ANTES,
    });
    return Promise.resolve({ execucao_id: "E-1" });
  });

  assert.equal(lerHistoricoDoArquivoDaMemoria(banco, DESENVOLVIMENTO, "memoria.md").length, 1);
  banco.close();
});

test("a persona que atuou sem nenhuma entrada pendente também é reprocessada, uma vez", async () => {
  const banco = bancoEmMemoria();
  const rodadas: number[] = [];

  await reprocessar(banco, "I-7", [REVISAO, REVISAO], (persona) => {
    rodadas.push(persona.id);
    return Promise.resolve({ execucao_id: "E-2" });
  });

  assert.deepEqual(rodadas, [REVISAO]);
  assert.deepEqual(
    listarReprocessamentosDaPersona(banco, REVISAO).map(({ demanda_id, resultado }) => [demanda_id, resultado]),
    [["I-7", "sucesso"]],
  );
  banco.close();
});

test("só roda a persona que atuou na demanda", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, 3, "I-7", "de quem não atuou");
  const rodadas: number[] = [];

  await reprocessar(banco, "I-7", [], (persona) => {
    rodadas.push(persona.id);
    return Promise.resolve({ falha: "não deveria rodar" });
  });

  assert.deepEqual(rodadas, []);
  assert.deepEqual(listarReprocessamentosDaPersona(banco, 3), []);
  assert.equal(pendentesDa(banco, 3).length, 1);
  banco.close();
});

test("CA-13: a falha depois de um fato refletido registra a falha, mantém as pendentes e mantém o fato no lembrar", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], async () => {
    await refletirNaExecucao(banco, DESENVOLVIMENTO, "teste de integração com mock passou e o deploy quebrou");
    return { execucao_id: "E-9", falha: "o agente passou do tempo" };
  });

  assert.deepEqual(listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO), [
    {
      id: 1,
      persona_id: DESENVOLVIMENTO,
      demanda_id: "I-7",
      execucao_id: "E-9",
      resultado: "falha",
      motivo: "o agente passou do tempo",
      em: DEPOIS,
    },
  ]);
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  const lembrados = await lembrarFatos(banco, modeloFalso(), {
    persona_id: DESENVOLVIMENTO,
    situacao: "mock em teste de integração",
    demanda_id: "I-8",
    execucao_id: "E-10",
    da_reflexao: false,
    em: DEPOIS,
  });
  assert.deepEqual(
    lembrados.map(({ fato }) => fato),
    ["teste de integração com mock passou e o deploy quebrou"],
  );
  banco.close();
});

test("a execução que lança erro é falha sem execução, e a falha de uma persona não impede a outra", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "a");
  registrarPendente(banco, REVISAO, "I-7", "b");

  await reprocessar(banco, "I-7", [DESENVOLVIMENTO, REVISAO], (persona) =>
    persona.id === DESENVOLVIMENTO
      ? Promise.reject(new Error("o serviço está parando"))
      : Promise.resolve({ execucao_id: "E-2" }),
  );

  const [falha] = listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO);
  assert.deepEqual(
    [falha?.resultado, falha?.motivo, falha?.execucao_id],
    ["falha", "o serviço está parando", undefined],
  );
  assert.equal(pendentesDa(banco, DESENVOLVIMENTO).length, 1);
  assert.equal(listarReprocessamentosDaPersona(banco, REVISAO)[0]?.resultado, "sucesso");
  assert.deepEqual(pendentesDa(banco, REVISAO), []);
  banco.close();
});

test("CA-17: só a memória da ativa é reprocessada; a deletada não roda nem registra falha e segue com as pendentes", async () => {
  const banco = bancoEmMemoria();
  for (const persona_id of [DESENVOLVIMENTO, REVISAO]) registrarPendente(banco, persona_id, "I-7", "a");
  deletarPersona(banco, REVISAO, ANTES);
  const executadas: number[] = [];

  await reprocessar(banco, "I-7", [REVISAO, DESENVOLVIMENTO], (persona) => {
    executadas.push(persona.id);
    return Promise.resolve({ execucao_id: "E-1" });
  });

  assert.deepEqual(executadas, [DESENVOLVIMENTO]);
  assert.deepEqual(listarReprocessamentosDaPersona(banco, REVISAO), []);
  assert.equal(pendentesDa(banco, REVISAO).length, 1);
  banco.close();
});

test("depois da falha, o reprocessamento da demanda seguinte incorpora as entradas das duas demandas", async () => {
  const banco = bancoEmMemoria();
  registrarPendente(banco, DESENVOLVIMENTO, "I-7", "da primeira");
  await reprocessar(banco, "I-7", [DESENVOLVIMENTO], () => Promise.resolve({ falha: "caiu" }));
  registrarPendente(banco, DESENVOLVIMENTO, "I-8", "da segunda");

  await reprocessar(banco, "I-8", [DESENVOLVIMENTO], () => Promise.resolve({ execucao_id: "E-3" }));

  assert.deepEqual(pendentesDa(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(
    listarEntradasDaPersona(banco, DESENVOLVIMENTO).map((entrada) => [entrada.demanda_id, entrada.reprocessamento_id]),
    [
      ["I-7", 2],
      ["I-8", 2],
    ],
  );
  assert.deepEqual(
    listarReprocessamentosDaPersona(banco, DESENVOLVIMENTO).map(({ demanda_id, resultado }) => [demanda_id, resultado]),
    [
      ["I-7", "falha"],
      ["I-8", "sucesso"],
    ],
  );
  banco.close();
});
