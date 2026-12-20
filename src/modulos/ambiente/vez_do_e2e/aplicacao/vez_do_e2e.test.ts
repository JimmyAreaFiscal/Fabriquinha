import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as esperar } from "node:timers/promises";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import type { OcupanteDaVez } from "../armazenamento/fila_do_e2e.ts";
import { comAVezDoE2E, VezDoE2E } from "./vez_do_e2e.ts";

const DOIS_MINUTOS_MS = 2 * 60 * 1000;
const TEMPOS_CURTOS = { esperaMs: 5, renovacaoMs: 10 };

const verificacao: OcupanteDaVez = { ocupante: "I-1.T1", origem: "verificacao" };
const agente: OcupanteDaVez = { ocupante: "I-2.T1", origem: "agente" };

function vezComRelogio() {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  const relogio = {
    milissegundos: Date.parse("2026-01-01T00:00:00.000Z"),
    agora: () => new Date(relogio.milissegundos).toISOString(),
  };
  return { vez: new VezDoE2E(banco, relogio), relogio };
}

test("a primeira chamada tem a vez e a segunda espera, sabendo quem a ocupa", () => {
  const { vez } = vezComRelogio();
  assert.deepEqual(vez.pedir("loja", verificacao), { temAVez: true, ocupante: verificacao });
  assert.deepEqual(vez.pedir("loja", agente), { temAVez: false, ocupante: verificacao });
  assert.equal(vez.pedir("outra", agente).temAVez, true);
});

test("liberar passa a vez a quem chegou primeiro entre os que esperam", () => {
  const { vez } = vezComRelogio();
  const terceiro: OcupanteDaVez = { ocupante: "I-3.T1", origem: "verificacao" };
  vez.pedir("loja", verificacao);
  vez.pedir("loja", agente);
  vez.pedir("loja", terceiro);
  vez.liberar("loja", verificacao);
  assert.equal(vez.pedir("loja", terceiro).temAVez, false);
  assert.equal(vez.pedir("loja", agente).temAVez, true);
});

test("CA-8: a vez do ocupante que parou de renovar passa ao próximo em 2 minutos", () => {
  const { vez, relogio } = vezComRelogio();
  vez.pedir("loja", verificacao);
  relogio.milissegundos += DOIS_MINUTOS_MS;
  assert.equal(vez.pedir("loja", agente).temAVez, false);
  relogio.milissegundos += 1;
  assert.deepEqual(vez.pedir("loja", agente), { temAVez: true, ocupante: agente });
});

test("quem espera e continua perguntando não expira, e quem renova mantém a vez", () => {
  const { vez, relogio } = vezComRelogio();
  vez.pedir("loja", verificacao);
  vez.pedir("loja", agente);
  relogio.milissegundos += DOIS_MINUTOS_MS - 1;
  vez.pedir("loja", verificacao);
  vez.pedir("loja", agente);
  relogio.milissegundos += DOIS_MINUTOS_MS - 1;
  assert.equal(vez.pedir("loja", verificacao).temAVez, true);
});

test("quemOcupaAVezDeQuemEspera diz, de cada um que espera, quem ocupa a vez, sem entrar na fila", () => {
  const { vez, relogio } = vezComRelogio();
  assert.deepEqual(vez.quemOcupaAVezDeQuemEspera("loja"), new Map());
  vez.pedir("loja", verificacao);
  vez.pedir("loja", agente);
  vez.pedir("outra", { ocupante: "I-3.T1", origem: "verificacao" });
  assert.deepEqual(vez.quemOcupaAVezDeQuemEspera("loja"), new Map([[agente.ocupante, verificacao.ocupante]]));
  assert.deepEqual(vez.quemOcupaAVezDeQuemEspera("vazio"), new Map());
  relogio.milissegundos += DOIS_MINUTOS_MS + 1;
  assert.deepEqual(vez.quemOcupaAVezDeQuemEspera("loja"), new Map());
  assert.equal(vez.pedir("loja", agente).temAVez, true);
});

test("quemOcupaAVezDeQuemEspera ignora o mesmo ticket que espera por outra origem", () => {
  const { vez } = vezComRelogio();
  vez.pedir("loja", verificacao);
  vez.pedir("loja", { ...verificacao, origem: "agente" });
  assert.deepEqual(vez.quemOcupaAVezDeQuemEspera("loja"), new Map());
});

test("comAVezDoE2E devolve o resultado e libera a vez", async () => {
  const { vez } = vezComRelogio();
  const resultado = await comAVezDoE2E(vez, "loja", verificacao, () => Promise.resolve("feito"), TEMPOS_CURTOS);
  assert.equal(resultado, "feito");
  assert.equal(vez.pedir("loja", agente).temAVez, true);
});

test("CA-7: comAVezDoE2E libera a vez quando o trabalho falha, e o próximo da fila a recebe", async () => {
  const { vez } = vezComRelogio();
  const falha = comAVezDoE2E(
    vez,
    "loja",
    verificacao,
    async () => {
      await esperar(30);
      throw new Error("e2e quebrou");
    },
    TEMPOS_CURTOS,
  );
  await esperar(5);
  const seguinte = comAVezDoE2E(vez, "loja", agente, () => Promise.resolve("rodou"), TEMPOS_CURTOS);
  await assert.rejects(falha, /e2e quebrou/);
  assert.equal(await seguinte, "rodou");
});

test("CA-1: o segundo só começa depois que o primeiro termina; projetos diferentes rodam juntos", async () => {
  const { vez } = vezComRelogio();
  const eventos: string[] = [];
  const rodar = (projeto: string, quem: OcupanteDaVez) =>
    comAVezDoE2E(
      vez,
      projeto,
      quem,
      async () => {
        eventos.push(`${quem.ocupante}:inicio`);
        await esperar(40);
        eventos.push(`${quem.ocupante}:fim`);
      },
      TEMPOS_CURTOS,
    );
  const primeiro = rodar("loja", verificacao);
  await esperar(5);
  await Promise.all([primeiro, rodar("loja", agente)]);
  assert.deepEqual(eventos, ["I-1.T1:inicio", "I-1.T1:fim", "I-2.T1:inicio", "I-2.T1:fim"]);

  eventos.length = 0;
  const naLoja = rodar("loja", verificacao);
  await esperar(5);
  await Promise.all([naLoja, rodar("outra", agente)]);
  assert.deepEqual(eventos.slice(0, 2), ["I-1.T1:inicio", "I-2.T1:inicio"]);
});

test("a vez é renovada enquanto o trabalho roda, e quem espera não a toma", async () => {
  const { vez, relogio } = vezComRelogio();
  let outroTeveAVez = true;
  await comAVezDoE2E(
    vez,
    "loja",
    verificacao,
    async () => {
      relogio.milissegundos += DOIS_MINUTOS_MS - 1000;
      await esperar(40);
      relogio.milissegundos += DOIS_MINUTOS_MS - 1000;
      await esperar(40);
      outroTeveAVez = vez.pedir("loja", agente).temAVez;
    },
    TEMPOS_CURTOS,
  );
  assert.equal(outroTeveAVez, false);
});
