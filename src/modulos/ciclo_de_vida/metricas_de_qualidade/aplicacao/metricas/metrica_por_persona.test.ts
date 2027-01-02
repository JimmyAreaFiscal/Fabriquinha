import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  bancoDaDemanda,
  gravarDecisao,
  gravarDecisaoEm,
  gravarTicket,
  origemDe,
} from "../../../../../../apoio-testes/banco/banco_de_metricas.ts";
import type { Recorte } from "../../nucleo/metrica.ts";
import { type MetricasDaPersona, metricasPorPersona } from "./metrica_por_persona.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ENCERRAMENTO = 3;
const INSTANTE = "2026-01-01T00:00:00.000Z";

/** Uma execução do ticket de `I-1`, da persona (ou sem ela), com o Uso de `entrada` tokens e `custo` dólares. */
const gravarExecucaoDaPersona = (
  b: DatabaseSync,
  {
    ticket,
    id,
    persona,
    inicio = INSTANTE,
    falha = 0,
  }: Record<"ticket" | "id", number | string> & {
    persona: number | null;
    inicio?: string;
    falha?: 0 | 1;
  },
  uso?: { entrada: number; custo: number },
) => {
  b.prepare(
    "INSERT OR IGNORE INTO trabalho_agentico VALUES (?, 'ticket', 'I-1.T' || CAST(? AS INTEGER), 'I-1', 'autonomo', 'conv')",
  ).run(`s${String(ticket)}`, Number(ticket));
  b.prepare(
    "INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, persona_id) VALUES (?, ?, ?, ?, ?, ?)",
  ).run(String(id), `s${String(ticket)}`, inicio, "2026-01-01T00:01:00.000Z", falha, persona);
  if (uso)
    b.prepare(
      "INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES (?, 'p', 'm', ?, 1, 0, 0, ?)",
    ).run(String(id), uso.entrada, uso.custo);
};

const gravarTentativa = (
  b: DatabaseSync,
  [ticket, numero, processo]: [number, number, string | null],
  { resultado, instrucao }: { resultado?: "reprovacao" | "sucesso"; instrucao?: string },
  inicio = INSTANTE,
) =>
  b
    .prepare(
      "INSERT INTO tentativa (demanda_id, ticket_id, numero, processo_id, inicio, resultado_tipo, motivo, instrucao) VALUES ('I-1', ?, ?, ?, ?, ?, ?, ?)",
    )
    .run(
      ticket,
      numero,
      processo,
      inicio,
      resultado ?? null,
      resultado === "reprovacao" ? "corrija" : null,
      instrucao ?? null,
    );

const daPersona = (metricas: MetricasDaPersona[], persona: number): MetricasDaPersona | undefined =>
  metricas.find(({ persona_id }) => persona_id === persona);

const verDaPersona = (b: DatabaseSync, persona: number, recorte: Recorte = {}): MetricasDaPersona => {
  const metricas = daPersona(metricasPorPersona(origemDe(b), recorte), persona);
  assert.ok(metricas, `a persona ${String(persona)} não tem métricas`);
  return metricas;
};

/** I-1 com as duas rodadas: implementar (2, 4), revisar_rodada (6, 7) e encerrar_rodada (3, 5) de cada uma. */
function bancoComAsDuasRodadasAtribuidas(): DatabaseSync {
  const b = bancoDaDemanda();
  gravarTicket(b, "I-1", 6, "revisar_rodada", 1);
  gravarTicket(b, "I-1", 7, "revisar_rodada", 2);
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x2", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x4", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 6, id: "x6", persona: REVISAO });
  gravarExecucaoDaPersona(b, { ticket: 7, id: "x7", persona: REVISAO });
  gravarExecucaoDaPersona(b, { ticket: 3, id: "x3", persona: ENCERRAMENTO });
  gravarExecucaoDaPersona(b, { ticket: 5, id: "x5", persona: ENCERRAMENTO });
  return b;
}

test("CA-9: a média das notas do PR vai a cada persona que atuou na rodada", () => {
  const b = bancoComAsDuasRodadasAtribuidas();
  gravarDecisao(b, 3, 1, "aprovado", 4);
  gravarDecisao(b, 5, 1, "aprovado", 2);
  const metricas = metricasPorPersona(origemDe(b), {});
  for (const persona of [DESENVOLVIMENTO, REVISAO, ENCERRAMENTO]) {
    assert.equal(daPersona(metricas, persona)?.media_das_notas_do_pr, 3);
    assert.equal(daPersona(metricas, persona)?.prs_reprovados, 0);
  }
});

test("o PR reprovado conta para as personas da rodada, sem virar nota; a rodada de outra persona fica de fora", () => {
  const b = bancoComAsDuasRodadasAtribuidas();
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x4b", persona: ENCERRAMENTO });
  gravarDecisao(b, 3, 1, "reprovado", 1);
  gravarDecisao(b, 3, 2, "aprovado", null);
  gravarDecisao(b, 5, 1, "aprovado", 5);
  gravarDecisao(b, 2, 1, "reprovado", 1);
  assert.deepEqual(
    [DESENVOLVIMENTO, REVISAO, ENCERRAMENTO].map((persona) => {
      const { prs_reprovados, media_das_notas_do_pr } = verDaPersona(b, persona);
      return [prs_reprovados, media_das_notas_do_pr];
    }),
    [
      [1, 5],
      [1, 5],
      [1, 5],
    ],
  );
});

test("o PR de uma rodada em que nenhuma persona atuou não atribui nada", () => {
  const b = bancoDaDemanda();
  gravarDecisao(b, 3, 1, "aprovado", 4);
  assert.deepEqual(metricasPorPersona(origemDe(b), {}), []);
});

test("CA-10: a reprovação técnica e a devolução do Auditor saem das Tentativas da execução da persona", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x1", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x2", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x3", persona: DESENVOLVIMENTO });
  gravarTentativa(b, [4, 1, "x1"], { resultado: "reprovacao" });
  gravarTentativa(b, [4, 2, "x2"], { resultado: "reprovacao" });
  gravarTentativa(b, [4, 3, "x3"], { instrucao: "refaça o teste" });
  const metricas = verDaPersona(b, DESENVOLVIMENTO);
  assert.equal(metricas.reprovacoes_tecnicas, 2);
  assert.equal(metricas.devolucoes_do_auditor, 1);
  assert.equal(metricas.reprovacoes_no_planejamento, 0);
});

test("CA-10: a reabertura do Auditor, sem execução, conta para a persona da última execução anterior do ticket", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x1", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x2", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x3", persona: REVISAO });
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x4", persona: null });
  gravarTentativa(b, [4, 1, "x1"], { resultado: "reprovacao" });
  gravarTentativa(b, [4, 2, "x2"], { resultado: "reprovacao" });
  gravarTentativa(b, [4, 3, null], { instrucao: "refaça o teste" });
  gravarTentativa(b, [4, 4, "x3"], { resultado: "sucesso" });
  gravarTentativa(b, [4, 5, "x4"], { resultado: "sucesso" });
  gravarTentativa(b, [4, 6, null], { instrucao: "de novo" });
  gravarTentativa(b, [5, 1, null], { instrucao: "outro ticket" });
  const desenvolvimento = verDaPersona(b, DESENVOLVIMENTO);
  assert.equal(desenvolvimento.reprovacoes_tecnicas, 2);
  assert.equal(desenvolvimento.devolucoes_do_auditor, 1);
  assert.equal(verDaPersona(b, REVISAO).devolucoes_do_auditor, 1);
});

test("a Tentativa de execução sem persona, ou a reabertura sem execução anterior com persona, não é de ninguém", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 4, id: "x1", persona: null });
  gravarTentativa(b, [4, 1, "x1"], { resultado: "reprovacao" });
  gravarTentativa(b, [4, 2, null], { instrucao: "refaça" });
  assert.deepEqual(metricasPorPersona(origemDe(b), {}), []);
});

test("CA-11: o planejamento reprovado conta para a persona do planejar, e não para a que revisou", () => {
  const b = bancoComAsDuasRodadasAtribuidas();
  gravarExecucaoDaPersona(b, { ticket: 1, id: "p1", persona: DESENVOLVIMENTO });
  gravarDecisaoEm(b, ["I-1", 1, 1], ["gate_planejamento", "reprovado", null], INSTANTE);
  gravarDecisaoEm(b, ["I-1", 1, 2], ["gate_planejamento", "aprovado", null], INSTANTE);
  const metricas = metricasPorPersona(origemDe(b), {});
  assert.equal(daPersona(metricas, DESENVOLVIMENTO)?.reprovacoes_no_planejamento, 1);
  assert.equal(daPersona(metricas, REVISAO)?.reprovacoes_no_planejamento, 0);
});

test("as execuções do período dão tokens, custo e falhas da persona, e a execução sem persona fica fora", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x1", persona: DESENVOLVIMENTO, falha: 1 }, { entrada: 10, custo: 1 });
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x2", persona: DESENVOLVIMENTO }, { entrada: 20, custo: 2 });
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x3", persona: DESENVOLVIMENTO });
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x4", persona: null }, { entrada: 1000, custo: 8 });
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x5", persona: DESENVOLVIMENTO, inicio: "2026-03-01T00:00:00.000Z" });
  const todas = metricasPorPersona(origemDe(b), {});
  assert.deepEqual(
    todas.map(({ persona_id }) => persona_id),
    [DESENVOLVIMENTO],
  );
  const { execucoes, falhas, duracaoMs, uso } = verDaPersona(b, DESENVOLVIMENTO);
  assert.deepEqual([execucoes, falhas, duracaoMs], [4, 1, 3 * 60_000]);
  assert.equal(uso.custo().conhecido, 3);
  assert.equal(uso.porModelo()[0]?.tokens_entrada, 30);
  const janeiro = verDaPersona(b, DESENVOLVIMENTO, { inicio: INSTANTE, fim: "2026-02-01T00:00:00.000Z" });
  assert.equal(janeiro.execucoes, 3);
});

test("o recorte limita as decisões e as Tentativas ao período, e a rodada olha as execuções de qualquer período", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 2, id: "x1", persona: DESENVOLVIMENTO });
  gravarTentativa(b, [2, 2, "x1"], { resultado: "reprovacao" }, "2026-03-10T00:00:00.000Z");
  gravarDecisaoEm(b, ["I-1", 3, 1], ["gate_pr", "aprovado", 5], "2026-03-10T00:00:00.000Z");
  const fevereiro = { inicio: "2026-02-01T00:00:00.000Z", fim: "2026-03-01T00:00:00.000Z" };
  const marco = { inicio: "2026-03-01T00:00:00.000Z", fim: "2026-04-01T00:00:00.000Z" };
  assert.deepEqual(metricasPorPersona(origemDe(b), fevereiro), []);
  const doMarco = verDaPersona(b, DESENVOLVIMENTO, marco);
  assert.equal(doMarco.reprovacoes_tecnicas, 1);
  assert.equal(doMarco.media_das_notas_do_pr, 5);
  assert.equal(doMarco.execucoes, 0);
});

test("o planejamento reprovado de um ticket sem execução de persona não atribui nada", () => {
  const b = bancoDaDemanda();
  gravarExecucaoDaPersona(b, { ticket: 1, id: "p1", persona: null });
  gravarDecisaoEm(b, ["I-1", 1, 1], ["gate_planejamento", "reprovado", null], INSTANTE);
  assert.deepEqual(metricasPorPersona(origemDe(b), {}), []);
});
