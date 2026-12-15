/** A previsão dos gates no banco real: o total com o paralelismo, o tamanho, o cache de dez minutos e as exceções. */
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  AGORA_DA_PREVISAO,
  bancoDaPrevisao,
  gravarAmostraDoHistorico,
} from "../../../../../apoio-testes/cenarios/cenario_de_previsao.ts";
import {
  agregadoNoEstado,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { instanteAntes, instanteDepois } from "../../../../shared/nucleo/relogio.ts";
import { Endereco } from "../../etapas/publico.ts";
import { INTERVALO_DA_PREVISAO_MS, montarPrevisaoDosGates, type PrevisaoDosGates } from "./previsao_dos_gates.ts";

const MINUTO_MS = 60_000;
const concluido = { estado: "concluido" };

const comRelogio = (
  banco: DatabaseSync,
  instante = AGORA_DA_PREVISAO,
  predecessorasPendentes: Record<string, string[]> = {},
) => {
  const relogio = { instante, agora: () => relogio.instante };
  const pendentes = () => new Map(Object.entries(predecessorasPendentes));
  return { relogio, previsao: montarPrevisaoDosGates(banco, relogio, pendentes) };
};

const historico = (banco: DatabaseSync, etapa: string, minutos: number, vezes = 3, projeto = "loja") => {
  for (let i = 0; i < vezes; i++) gravarAmostraDoHistorico(banco, { projeto, etapa, minutos });
};

const gravarDemanda = (banco: DatabaseSync, agregado: ReturnType<typeof montarAgregadoDemanda>, projeto = "loja") =>
  gravarAgregadoPronto(banco, { ...agregado, demanda: { ...agregado.demanda, projeto } });

const demandaEmPlanejamento = (banco: DatabaseSync, id: string, extra: { projeto?: string; ticket?: object } = {}) => {
  const base = agregadoNoEstado(id, "planejar");
  gravarDemanda(
    banco,
    {
      ...base,
      tickets: [base.tickets[0], { ...base.tickets[1], ...extra.ticket }] as typeof base.tickets,
    },
    extra.projeto,
  );
};

const demandaEmExecucao = (banco: DatabaseSync, id: string, rodadas: number, arquivos = 0) => {
  const ticketsDasRodadas = Array.from({ length: rodadas }, (_, i) =>
    montarTicket(id, 3 + i, "implementar", { rodada_id: i + 1 }),
  );
  gravarDemanda(
    banco,
    montarAgregadoDemanda(id, "em_execucao", {
      rodadas: Array.from({ length: rodadas }, (_, i) => montarRodada(id, i + 1, "implementar")),
      tickets: [
        montarTicket(id, 1, "entender_e_desenhar", concluido),
        montarTicket(id, 2, "planejar", concluido),
        ...ticketsDasRodadas,
      ],
      arquivos_previstos_demanda: Array.from({ length: arquivos }, (_, i) => ({
        demanda_id: id,
        caminho: `a${String(i)}.ts`,
      })),
      criterios_citados: Array.from({ length: rodadas }, (_, i) => ({
        demanda_id: id,
        rodada_id: i + 1,
        criterio_id: `CA-${String(i + 1)}`,
      })),
    }),
  );
};

const demandaEmEncerramento = (banco: DatabaseSync, id: string) =>
  gravarDemanda(
    banco,
    montarAgregadoDemanda(id, "encerrar_demanda", { tickets: [montarTicket(id, 1, "encerrar_demanda")] }),
  );

const historicoAteOFim = (banco: DatabaseSync, esperaNoGateEmMinutos?: number) => {
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  for (let i = 0; i < 3; i++)
    gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5, esperaNoGateEmMinutos });
  historico(banco, "revisar_demanda", 7);
  historico(banco, "encerrar_demanda", 3);
};

const fimDe = (previsao: PrevisaoDosGates, demanda: string) => {
  const encontrada = previsao.demandas.find((d) => d.demanda === demanda);
  assert.ok(encontrada && "fim" in encontrada, `${demanda} sem fim`);
  return encontrada.fim;
};

const restanteDoFim = (previsao: PrevisaoDosGates, demanda: string) => {
  const fim = fimDe(previsao, demanda);
  assert.ok("restanteMs" in fim, `${demanda} sem previsão do fim`);
  return fim.restanteMs;
};

const chegadaDe = (previsao: PrevisaoDosGates, demanda: string) => {
  const encontrada = previsao.demandas.find((d) => d.demanda === demanda);
  assert.ok(encontrada && "chegada" in encontrada, `${demanda} sem chegada`);
  return encontrada.chegada;
};

test("cada demanda mostra o gate e o tempo até ele, e o total é o da última a chegar", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  demandaEmPlanejamento(banco, "I-1");
  demandaEmExecucao(banco, "I-2", 1);
  const { previsao } = comRelogio(banco);
  const calculada = previsao.ultima();
  assert.equal(calculada.calculadaEm, AGORA_DA_PREVISAO);
  assert.deepEqual(chegadaDe(calculada, "I-1"), {
    gate: "gate_planejamento",
    restanteMs: 30 * MINUTO_MS,
    chegaEm: instanteDepois(AGORA_DA_PREVISAO, 30 * MINUTO_MS),
  });
  assert.deepEqual(chegadaDe(calculada, "I-2"), {
    gate: "gate_pr",
    restanteMs: 35 * MINUTO_MS,
    chegaEm: instanteDepois(AGORA_DA_PREVISAO, 35 * MINUTO_MS),
  });
  assert.deepEqual(calculada.total, {
    restanteMs: 35 * MINUTO_MS,
    chegaEm: instanteDepois(AGORA_DA_PREVISAO, 35 * MINUTO_MS),
  });
  banco.close();
});

test("a demanda em execução com duas rodadas chega no primeiro gate do PR, e a maior leva mais tempo", () => {
  const banco = bancoDaPrevisao();
  for (const n of [1, 2, 3, 4]) {
    gravarAmostraDoHistorico(banco, {
      projeto: "loja",
      etapa: "implementar",
      minutos: 10 * n,
      arquivos: n,
      rodadas: n,
      criterios: n,
    });
  }
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  demandaEmExecucao(banco, "I-1", 1, 1);
  demandaEmExecucao(banco, "I-2", 2, 2);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").gate, "gate_pr");
  assert.ok(chegadaDe(calculada, "I-2").restanteMs > chegadaDe(calculada, "I-1").restanteMs);
  banco.close();
});

test("com o limite de paralelismo 1, três demandas de 30 min juntas levam 1 h 30 min", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 1");
  historico(banco, "planejar", 30);
  for (const id of ["I-1", "I-2", "I-3"]) demandaEmPlanejamento(banco, id);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(
    ["I-1", "I-2", "I-3"].map((id) => chegadaDe(calculada, id).restanteMs / MINUTO_MS),
    [30, 60, 90],
  );
  assert.equal(calculada.total?.restanteMs, 90 * MINUTO_MS);
  banco.close();
});

test("a previsão vale por dez minutos: recarregar antes dá a mesma, e depois dá a nova com o horário atualizado", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  demandaEmPlanejamento(banco, "I-1");
  const { relogio, previsao } = comRelogio(banco);
  const primeira = previsao.ultima();
  assert.equal(primeira.demandas.length, 1);
  banco.exec("UPDATE processo_demanda SET estado = 'gate_planejamento' WHERE demanda_id = 'I-1'");
  relogio.instante = instanteDepois(AGORA_DA_PREVISAO, INTERVALO_DA_PREVISAO_MS - 1);
  assert.equal(previsao.ultima(), primeira);
  relogio.instante = instanteDepois(AGORA_DA_PREVISAO, INTERVALO_DA_PREVISAO_MS);
  const segunda = previsao.ultima();
  assert.notEqual(segunda, primeira);
  assert.equal(segunda.calculadaEm, relogio.instante);
  assert.deepEqual(segunda.demandas, []);
  relogio.instante = instanteDepois(relogio.instante, MINUTO_MS);
  assert.equal(previsao.recalcular().calculadaEm, relogio.instante);
  banco.close();
});

test("a demanda com ticket falho que espera o Auditor fica sem previsão e fora do total", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  demandaEmPlanejamento(banco, "I-1", { ticket: { estado: "falhou" } });
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(calculada.demandas[0], { demanda: "I-1", semPrevisao: "o ticket 2 falhou e espera o Auditor" });
  assert.equal(calculada.total?.restanteMs, 30 * MINUTO_MS);
  banco.close();
});

test("a demanda parada num gate ou esperando o merge humano não entra na lista nem no total", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "gate_planejamento"));
  const encerrando = agregadoNoEstado("I-2", "encerrar_demanda");
  gravarAgregadoPronto(banco, {
    ...encerrando,
    encerramento: {
      demanda_id: "I-2",
      branch: "fabriquinha/I-2",
      base: "main",
      limpeza_pendente: [],
      aguardando_merge_humano: true,
    },
  });
  assert.deepEqual(comRelogio(banco).previsao.ultima(), { calculadaEm: AGORA_DA_PREVISAO, demandas: [] });
  banco.close();
});

test("o projeto sem histórico da Etapa usa os tickets dos outros projetos", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30, 2, "loja");
  historico(banco, "planejar", 50, 2, "site");
  demandaEmPlanejamento(banco, "I-1", { projeto: "novo" });
  const { restanteMs } = chegadaDe(comRelogio(banco).previsao.ultima(), "I-1");
  assert.ok(restanteMs > 0 && Number.isFinite(restanteMs));
  banco.close();
});

test("a Etapa que nunca teve ticket concluído deixa a demanda sem previsão", () => {
  const banco = bancoDaPrevisao();
  demandaEmPlanejamento(banco, "I-1");
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(calculada.demandas, [
    { demanda: "I-1", semPrevisao: "ainda não há histórico de alguma etapa do caminho" },
  ]);
  assert.equal(calculada.total, undefined);
  banco.close();
});

test("o ticket em execução tem o previsto menos o decorrido, e passando do previsto o restante é zero", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  demandaEmPlanejamento(banco, "I-1", {
    ticket: { estado: "em_execucao", estado_alterado_em: instanteAntes(AGORA_DA_PREVISAO, 5 * 3_600_000) },
  });
  const base = agregadoNoEstado("I-2", "planejar");
  gravarDemanda(banco, {
    ...base,
    tickets: [base.tickets[0], { ...base.tickets[1], estado: "em_execucao" }] as typeof base.tickets,
    tentativas: [
      {
        ticket: Endereco.doTicket("I-2", 2),
        numero: 1,
        inicio: instanteAntes(AGORA_DA_PREVISAO, 10 * MINUTO_MS),
      },
    ] as typeof base.tentativas,
  });
  const calculada = comRelogio(banco).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-1").restanteMs, 0);
  assert.equal(chegadaDe(calculada, "I-2").restanteMs, 20 * MINUTO_MS);
  assert.equal(calculada.total?.restanteMs, 20 * MINUTO_MS);
  banco.close();
});

const historicoAteAConclusao = (banco: DatabaseSync) => {
  historico(banco, "planejar", 30);
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  historico(banco, "revisar_demanda", 15);
  historico(banco, "encerrar_demanda", 10);
};

const demandaComRodadas = (
  banco: DatabaseSync,
  id: string,
  estadosDasRodadas: string[],
  dependenciasDasRodadas: [number, number][] = [],
) =>
  gravarDemanda(
    banco,
    montarAgregadoDemanda(id, "em_execucao", {
      rodadas: estadosDasRodadas.map((estado, i) => montarRodada(id, i + 1, estado)),
      dependencias_rodada: dependenciasDasRodadas.map(([rodadaId, dependeRodadaId]) => ({
        demanda_id: id,
        rodada_id: rodadaId,
        depende_rodada_id: dependeRodadaId,
      })),
      tickets: [
        montarTicket(id, 1, "entender_e_desenhar", concluido),
        montarTicket(id, 2, "planejar", concluido),
        ...estadosDasRodadas.flatMap((estado, i) =>
          estado === "implementar" ? [montarTicket(id, 3 + i, "implementar", { rodada_id: i + 1 })] : [],
        ),
      ],
    }),
  );

const depoisDeMinutos = (minutos: number) => instanteDepois(AGORA_DA_PREVISAO, minutos * MINUTO_MS);

const semPrevisaoDe = (previsao: PrevisaoDosGates, demanda: string) => {
  const encontrada = previsao.demandas.find((d) => d.demanda === demanda);
  assert.ok(encontrada && "semPrevisao" in encontrada, `${demanda} com chegada`);
  return encontrada.semPrevisao;
};

test("a demanda bloqueada começa quando a predecessora conclui, chega ao gate a partir daí e entra no total", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaEmExecucao(banco, "I-1", 1);
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.deepEqual(chegadaDe(calculada, "I-1"), {
    gate: "gate_pr",
    restanteMs: 35 * MINUTO_MS,
    chegaEm: depoisDeMinutos(35),
  });
  assert.deepEqual(chegadaDe(calculada, "I-2"), {
    gate: "gate_planejamento",
    restanteMs: 90 * MINUTO_MS,
    chegaEm: depoisDeMinutos(90),
    iniciaEm: depoisDeMinutos(60),
  });
  assert.deepEqual(calculada.total, { restanteMs: 90 * MINUTO_MS, chegaEm: depoisDeMinutos(90) });
  banco.close();
});

test("as rodadas futuras independentes concluem em paralelo antes da revisão da demanda", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 20");
  historicoAteAConclusao(banco);
  demandaComRodadas(
    banco,
    "I-1",
    ["implementar", "implementar", "implementar"],
    [
      [2, 1],
      [3, 1],
    ],
  );
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, depoisDeMinutos(95));
  assert.equal(chegadaDe(calculada, "I-2").chegaEm, depoisDeMinutos(125));
  banco.close();
});

test("a rodada em espera cuja dependência já concluiu não quebra a previsão da dependente", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 20");
  historicoAteAConclusao(banco);
  demandaComRodadas(
    banco,
    "I-1",
    ["concluida", "implementar", "implementar"],
    [
      [2, 1],
      [3, 1],
      [3, 2],
    ],
  );
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, depoisDeMinutos(95));
  banco.close();
});

test("as rodadas em espera são planejadas depois das rodadas de que dependem, mesmo fora de ordem", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 20");
  historicoAteAConclusao(banco);
  demandaComRodadas(
    banco,
    "I-1",
    ["implementar", "implementar", "implementar"],
    [
      [2, 3],
      [3, 1],
    ],
  );
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, depoisDeMinutos(130));
  banco.close();
});

test("a rodada em espera com uma dependência no gate do PR e outra pendente espera só a pendente", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 20");
  historicoAteAConclusao(banco);
  demandaComRodadas(
    banco,
    "I-1",
    ["gate_pr", "implementar", "implementar"],
    [
      [3, 1],
      [3, 2],
    ],
  );
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, depoisDeMinutos(95));
  banco.close();
});

test("uma rodada futura sem histórico impede prever o início da demanda dependente", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  demandaComRodadas(banco, "I-1", ["implementar", "ajustar_resultado"], [[2, 1]]);
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.match(semPrevisaoDe(calculada, "I-2"), /histórico/);
  banco.close();
});

test("a rodada dependente sem histórico não permite prever a conclusão da predecessora", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "implementar", 20);
  demandaComRodadas(
    banco,
    "I-1",
    ["gate_pr", "revisar_rodada", "implementar"],
    [
      [2, 3],
      [3, 1],
    ],
  );
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.match(semPrevisaoDe(calculada, "I-2"), /histórico/);
  banco.close();
});

test("a demanda desbloqueada volta sem início, com a chegada ao gate contada a partir de agora", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(chegadaDe(calculada, "I-2"), {
    gate: "gate_planejamento",
    restanteMs: 30 * MINUTO_MS,
    chegaEm: depoisDeMinutos(30),
  });
  banco.close();
});

test("CA-1: o gate e o fim saem juntos: o fim soma o que falta das rodadas, a espera do gate do PR e o encerramento", () => {
  const banco = bancoDaPrevisao();
  historicoAteOFim(banco, 15);
  demandaEmExecucao(banco, "I-1", 1);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-1").restanteMs, 35 * MINUTO_MS);
  assert.deepEqual(fimDe(calculada, "I-1"), {
    restanteMs: 60 * MINUTO_MS,
    chegaEm: instanteDepois(AGORA_DA_PREVISAO, 60 * MINUTO_MS),
  });
  banco.close();
});

test("a dependente de uma dependente começa depois da conclusão prevista da anterior", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaEmExecucao(banco, "I-1", 1);
  demandaEmExecucao(banco, "I-2", 1);
  demandaEmPlanejamento(banco, "I-3");
  demandaEmPlanejamento(banco, "I-4");
  const pendentes = { "I-2": ["I-1"], "I-3": ["I-2"], "I-4": ["I-1"] };
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, pendentes).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, depoisDeMinutos(60));
  assert.equal(chegadaDe(calculada, "I-2").chegaEm, depoisDeMinutos(95));
  assert.equal(chegadaDe(calculada, "I-3").iniciaEm, depoisDeMinutos(120));
  assert.equal(chegadaDe(calculada, "I-3").chegaEm, depoisDeMinutos(150));
  assert.equal(chegadaDe(calculada, "I-4").iniciaEm, depoisDeMinutos(60));
  banco.close();
});

test("com duas predecessoras, a demanda começa quando a mais tardia conclui", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  gravarDemanda(banco, agregadoNoEstado("I-1", "revisar_demanda"));
  demandaEmExecucao(banco, "I-2", 1);
  demandaEmPlanejamento(banco, "I-3");
  const pendentes = { "I-3": ["I-1", "I-2"] };
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, pendentes).previsao.ultima();
  assert.deepEqual(chegadaDe(calculada, "I-1"), {
    gate: "aguardando_merge_humano",
    restanteMs: 25 * MINUTO_MS,
    chegaEm: depoisDeMinutos(25),
  });
  assert.equal(chegadaDe(calculada, "I-3").iniciaEm, depoisDeMinutos(60));
  banco.close();
});

test("a predecessora parada no gate do PR conta como aprovada agora e a dependente continua com previsão", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaComRodadas(banco, "I-1", ["gate_pr"]);
  demandaComRodadas(banco, "I-2", ["gate_pr", "implementar"]);
  demandaEmPlanejamento(banco, "I-3");
  demandaEmPlanejamento(banco, "I-4");
  const pendentes = { "I-3": ["I-1"], "I-4": ["I-2"] };
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, pendentes).previsao.ultima();
  assert.deepEqual(
    calculada.demandas.map(({ demanda }) => demanda),
    ["I-3", "I-4"],
  );
  assert.deepEqual(chegadaDe(calculada, "I-3"), {
    gate: "gate_planejamento",
    restanteMs: 55 * MINUTO_MS,
    chegaEm: depoisDeMinutos(55),
    iniciaEm: depoisDeMinutos(25),
  });
  assert.equal(chegadaDe(calculada, "I-4").iniciaEm, depoisDeMinutos(60));
  banco.close();
});

test("a predecessora que espera o merge humano já concluiu, e a dependente começa agora", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  const encerrando = agregadoNoEstado("I-1", "encerrar_demanda");
  gravarAgregadoPronto(banco, {
    ...encerrando,
    encerramento: {
      demanda_id: "I-1",
      branch: "fabriquinha/I-1",
      base: "main",
      limpeza_pendente: [],
      aguardando_merge_humano: true,
    },
  });
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-2").iniciaEm, AGORA_DA_PREVISAO);
  assert.equal(chegadaDe(calculada, "I-2").chegaEm, depoisDeMinutos(30));
  banco.close();
});

test("a predecessora sem previsão deixa a dependente sem previsão, com o motivo que a cita", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaEmPlanejamento(banco, "I-1", { ticket: { estado: "falhou" } });
  demandaEmPlanejamento(banco, "I-2");
  const falha = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(
    semPrevisaoDe(falha, "I-2"),
    "a predecessora I-1 está sem previsão: o ticket 2 falhou e espera o Auditor",
  );
  banco.close();
});

test("a predecessora ainda sem rodadas ou fora de andamento deixa a dependente sem previsão", () => {
  const banco = bancoDaPrevisao();
  historicoAteAConclusao(banco);
  demandaEmPlanejamento(banco, "I-1");
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1", "I-9"] }).previsao.ultima();
  assert.equal(
    semPrevisaoDe(calculada, "I-2"),
    "a predecessora I-1 está sem previsão: a demanda ainda não tem rodadas para prever até a conclusão",
  );
  assert.deepEqual(chegadaDe(calculada, "I-1").restanteMs, 30 * MINUTO_MS);
  const foraDeAndamento = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-9"] }).previsao.ultima();
  assert.equal(semPrevisaoDe(foraDeAndamento, "I-2"), "a predecessora I-9 está sem previsão: não está em andamento");
  banco.close();
});

test("a Etapa sem histórico depois do gate da predecessora deixa a dependente sem previsão", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  demandaEmExecucao(banco, "I-1", 1);
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-1").restanteMs, 35 * MINUTO_MS);
  assert.equal(
    semPrevisaoDe(calculada, "I-2"),
    "a predecessora I-1 está sem previsão: ainda não há histórico de alguma etapa do caminho",
  );
  banco.close();
});

test("a Etapa sem histórico nas rodadas que a predecessora parada no gate ainda tem deixa a dependente sem previsão", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  demandaComRodadas(banco, "I-1", ["gate_pr", "implementar"]);
  demandaEmPlanejamento(banco, "I-2");
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(
    semPrevisaoDe(calculada, "I-2"),
    "a predecessora I-1 está sem previsão: ainda não há histórico de alguma etapa do caminho",
  );
  banco.close();
});

test("com o limite 1, a demanda bloqueada não tira a vez da livre: ela chega quando chegaria sem a bloqueada", () => {
  const livreSemABloqueada = (comBloqueada: boolean) => {
    const banco = bancoDaPrevisao();
    banco.exec("UPDATE configuracao SET limite_paralelismo = 1");
    historicoAteAConclusao(banco);
    demandaEmExecucao(banco, "I-1", 1);
    if (comBloqueada) demandaEmPlanejamento(banco, "I-2");
    demandaEmPlanejamento(banco, "I-3");
    const calculada = comRelogio(banco, AGORA_DA_PREVISAO, comBloqueada ? { "I-2": ["I-1"] } : {}).previsao.ultima();
    const resultado = { livre: chegadaDe(calculada, "I-3"), bloqueada: comBloqueada && chegadaDe(calculada, "I-2") };
    banco.close();
    return resultado;
  };
  const sem = livreSemABloqueada(false);
  const com = livreSemABloqueada(true);
  assert.deepEqual(com.livre, sem.livre);
  assert.equal(com.livre.restanteMs, 65 * MINUTO_MS);
  assert.equal(com.bloqueada && com.bloqueada.iniciaEm, depoisDeMinutos(90));
});

test("a demanda já na revisão ou no encerramento termina pelas Etapas que faltam", () => {
  const banco = bancoDaPrevisao();
  historicoAteOFim(banco);
  demandaEmEncerramento(banco, "I-1");
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(fimDe(calculada, "I-1"), {
    restanteMs: 3 * MINUTO_MS,
    chegaEm: instanteDepois(AGORA_DA_PREVISAO, 3 * MINUTO_MS),
  });
  banco.close();
});

test("CA-2: sem espera de gate no histórico das Decisões, o fim fica sem previsão, com o motivo, e o gate continua", () => {
  const banco = bancoDaPrevisao();
  historicoAteOFim(banco);
  demandaEmExecucao(banco, "I-1", 1);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.equal(chegadaDe(calculada, "I-1").restanteMs, 35 * MINUTO_MS);
  assert.deepEqual(fimDe(calculada, "I-1"), {
    semPrevisao: "ainda não há histórico de alguma etapa ou espera de gate do caminho até o fim",
  });
  banco.close();
});

test("CA-2: a demanda que ainda não planejou as rodadas fica com o fim sem previsão", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "planejar", 30);
  demandaEmPlanejamento(banco, "I-1");
  assert.deepEqual(fimDe(comRelogio(banco).previsao.ultima(), "I-1"), {
    semPrevisao: "as rodadas da demanda ainda não foram planejadas",
  });
  banco.close();
});

test("CA-3: a demanda sem amostra de uma Etapa do caminho não tira o fim da demanda com histórico", () => {
  const banco = bancoDaPrevisao();
  historico(banco, "encerrar_demanda", 3);
  historico(banco, "implementar", 20);
  historico(banco, "revisar_rodada", 10);
  historico(banco, "encerrar_rodada", 5);
  demandaEmEncerramento(banco, "I-1");
  demandaEmExecucao(banco, "I-2", 1);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.equal(restanteDoFim(calculada, "I-1"), 3 * MINUTO_MS);
  assert.ok("semPrevisao" in fimDe(calculada, "I-2"));
  assert.equal(chegadaDe(calculada, "I-2").restanteMs, 35 * MINUTO_MS);
  banco.close();
});

test("o fim das demandas disputa as vagas do limite de paralelismo", () => {
  const banco = bancoDaPrevisao();
  banco.exec("UPDATE configuracao SET limite_paralelismo = 1");
  historico(banco, "encerrar_demanda", 10);
  for (const id of ["I-1", "I-2"]) demandaEmEncerramento(banco, id);
  const calculada = comRelogio(banco).previsao.ultima();
  assert.deepEqual(
    ["I-1", "I-2"].map((id) => restanteDoFim(calculada, id)),
    [10 * MINUTO_MS, 20 * MINUTO_MS],
  );
  banco.close();
});

test("o fim da demanda bloqueada só começa depois do fim da predecessora", () => {
  const banco = bancoDaPrevisao();
  historicoAteOFim(banco, 15);
  demandaEmExecucao(banco, "I-1", 1);
  demandaEmExecucao(banco, "I-2", 1);
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, { "I-2": ["I-1"] }).previsao.ultima();
  assert.equal(restanteDoFim(calculada, "I-1"), 60 * MINUTO_MS);
  assert.equal(restanteDoFim(calculada, "I-2"), 120 * MINUTO_MS);
  banco.close();
});

test("o fim da demanda bloqueada fica sem previsão quando a predecessora parou no gate ou não tem fim previsto", () => {
  const banco = bancoDaPrevisao();
  historicoAteOFim(banco);
  demandaComRodadas(banco, "I-1", ["gate_pr"]);
  demandaEmExecucao(banco, "I-2", 1);
  demandaEmExecucao(banco, "I-3", 1);
  const pendentes = { "I-3": ["I-1"], "I-4": ["I-2"] };
  demandaEmExecucao(banco, "I-4", 1);
  const calculada = comRelogio(banco, AGORA_DA_PREVISAO, pendentes).previsao.ultima();
  assert.deepEqual(fimDe(calculada, "I-3"), { semPrevisao: "a predecessora I-1 está sem previsão de encerramento" });
  assert.deepEqual(fimDe(calculada, "I-4"), { semPrevisao: "a predecessora I-2 está sem previsão de encerramento" });
  banco.close();
});
