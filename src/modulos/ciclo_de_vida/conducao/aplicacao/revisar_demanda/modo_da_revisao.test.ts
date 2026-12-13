import assert from "node:assert/strict";
import { test } from "node:test";
import type { AgregadoDemanda } from "../../../processo/publico.ts";
import { decidirModoDaRevisao, reprovacaoDaRevisaoIntegralAnterior } from "./modo_da_revisao.ts";

const ARQUIVOS_DA_DEMANDA = ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts"];
const SEM_ACHADO_GRAVE = { commitRevisado: "a".repeat(40), severidadesDosAchadosDeSeguranca: ["baixa", "media"] };

test("CA-1: sem revisão anterior a revisão é completa pelo motivo da primeira revisão", () => {
  assert.deepEqual(decidirModoDaRevisao({ arquivosDaDemanda: ARQUIVOS_DA_DEMANDA, arquivosDaCorrecao: [] }), {
    tipo: "completo",
    motivo: "primeira revisão integral da demanda",
  });
});

test("revisão anterior que não registrou o commit revisado deixa a revisão completa", () => {
  const modo = decidirModoDaRevisao({
    revisaoAnterior: { commitRevisado: undefined, severidadesDosAchadosDeSeguranca: [] },
    arquivosDaDemanda: ARQUIVOS_DA_DEMANDA,
    arquivosDaCorrecao: ["src/a.ts"],
  });
  assert.deepEqual(modo, { tipo: "completo", motivo: "a revisão anterior não registrou o commit revisado" });
});

test("CA-2: correção de no máximo metade dos arquivos da demanda, sem achado grave, é incremental", () => {
  const modo = decidirModoDaRevisao({
    revisaoAnterior: SEM_ACHADO_GRAVE,
    arquivosDaDemanda: ARQUIVOS_DA_DEMANDA,
    arquivosDaCorrecao: ["src/a.ts", "src/b.ts"],
  });
  assert.deepEqual(modo, { tipo: "incremental", rodarEstresseDeNovo: false });
});

test("CA-3: correção que toca mais da metade dos arquivos da demanda deixa a revisão completa", () => {
  const modo = decidirModoDaRevisao({
    revisaoAnterior: SEM_ACHADO_GRAVE,
    arquivosDaDemanda: ARQUIVOS_DA_DEMANDA,
    arquivosDaCorrecao: ["src/a.ts", "src/b.ts", "src/c.ts"],
  });
  assert.deepEqual(modo, { tipo: "completo", motivo: "correção grande" });
});

test("a correção conta cada arquivo uma vez, e a demanda sem arquivos com correção vazia é incremental", () => {
  const repetidos = decidirModoDaRevisao({
    revisaoAnterior: SEM_ACHADO_GRAVE,
    arquivosDaDemanda: ARQUIVOS_DA_DEMANDA,
    arquivosDaCorrecao: ["src/a.ts", "src/a.ts", "src/a.ts"],
  });
  const vazia = decidirModoDaRevisao({
    revisaoAnterior: SEM_ACHADO_GRAVE,
    arquivosDaDemanda: [],
    arquivosDaCorrecao: [],
  });
  assert.equal(repetidos.tipo, "incremental");
  assert.equal(vazia.tipo, "incremental");
});

for (const severidade of ["alta", "critica"]) {
  test(`CA-4: achado de segurança ${severidade} na revisão anterior deixa a revisão completa`, () => {
    const modo = decidirModoDaRevisao({
      revisaoAnterior: { commitRevisado: "a".repeat(40), severidadesDosAchadosDeSeguranca: ["baixa", severidade] },
      arquivosDaDemanda: ARQUIVOS_DA_DEMANDA,
      arquivosDaCorrecao: ["src/a.ts"],
    });
    assert.deepEqual(modo, { tipo: "completo", motivo: "achado de segurança alto ou crítico na revisão anterior" });
  });
}

for (const [arquivo, rodaDeNovo] of [
  ["estresse/grupos/etapas.ts", true],
  ["src/server/system/montagem.ts", true],
  ["src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts", true],
  ["src/modulos/repositorio/espaco_de_trabalho/infra/worktree-demanda.ts", true],
  ["src/modulos/ciclo_de_vida/despacho/aplicacao/agendador.ts", true],
  ["src/modulos/ciclo_de_vida/conducao/aplicacao/execucao/execucao_demanda.ts", true],
  ["src/modulos/ciclo_de_vida/conducao/aplicacao/chat_do_auditor/acoes.ts", true],
  ["src/modulos/sessoes/execucao/aplicacao/motor_das_sessoes.ts", true],
  ["src/modulos/ciclo_de_vida/conducao/aplicacao/revisar_demanda/secao_do_prompt.ts", false],
  ["README.md", false],
] as const) {
  test(`CA-8: correção que toca ${arquivo} ${rodaDeNovo ? "manda" : "não manda"} rodar o estresse de novo`, () => {
    const modo = decidirModoDaRevisao({
      revisaoAnterior: SEM_ACHADO_GRAVE,
      arquivosDaDemanda: [...ARQUIVOS_DA_DEMANDA, arquivo],
      arquivosDaCorrecao: [arquivo],
    });
    assert.deepEqual(modo, { tipo: "incremental", rodarEstresseDeNovo: rodaDeNovo });
  });
}

test("reprovacaoDaRevisaoIntegralAnterior devolve a última reprovação da revisão integral antes do ticket", () => {
  const decisao = (ticket_id: number, resultado: string, gate = "gate_revisao_demanda") => ({
    ticket_id,
    resultado,
    gate,
  });
  const ag = {
    decisoes: [
      decisao(3, "reprovado"),
      decisao(5, "reprovado", "gate_revisao_rodada"),
      decisao(7, "reprovado"),
      decisao(8, "aprovado"),
      decisao(9, "reprovado"),
    ],
  } as unknown as AgregadoDemanda;
  assert.equal(reprovacaoDaRevisaoIntegralAnterior(ag, 3), undefined);
  assert.equal(reprovacaoDaRevisaoIntegralAnterior(ag, 6)?.ticket_id, 3);
  assert.equal(reprovacaoDaRevisaoIntegralAnterior(ag, 12)?.ticket_id, 9);
});
