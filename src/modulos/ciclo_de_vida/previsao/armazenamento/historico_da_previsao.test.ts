/** O histórico da previsão no banco real: as amostras de Etapa, o início de cada ticket e as demandas em andamento. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AGORA_DA_PREVISAO,
  bancoDaPrevisao,
  gravarAmostraDoHistorico,
} from "../../../../../apoio-testes/cenarios/cenario_de_previsao.ts";
import { agregadoNoEstado, gravarAgregadoPronto } from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import {
  lerAmostrasDeEtapas,
  lerDemandasEmAndamento,
  lerEsperaMediaDosGates,
  tamanhoDoTicket,
} from "./historico_da_previsao.ts";

const MINUTO_MS = 60_000;

test("o ticket concluído vira amostra com o tempo de relógio, o projeto e o tamanho da demanda", () => {
  const banco = bancoDaPrevisao();
  gravarAmostraDoHistorico(banco, {
    projeto: "site",
    etapa: "planejar",
    minutos: 45,
    arquivos: 3,
    rodadas: 2,
    criterios: 4,
  });
  const [amostra, ...demais] = lerAmostrasDeEtapas(banco);
  assert.deepEqual(demais, []);
  assert.deepEqual(amostra, {
    etapa: "planejar",
    projeto: "site",
    duracaoMs: 45 * MINUTO_MS,
    concluidaEmMs: Date.parse(AGORA_DA_PREVISAO) - 24 * 3_600_000,
    tamanho: { arquivos: 3, rodadas: 2, criterios: 4, ticketsDaRodada: 1 },
  });
});

test("o ticket entra na Etapa quando as dependências concluíram, e sem datas, quando a primeira Tentativa começou", () => {
  const banco = bancoDaPrevisao();
  const dependente = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "implementar", minutos: 60 });
  banco.exec(`UPDATE ticket_demanda SET criado_em = NULL, concluido_em = NULL, estado_alterado_em = '2026-12-12T12:00:00.000Z'
    WHERE demanda_id = '${dependente}'`);
  assert.deepEqual(lerAmostrasDeEtapas(banco), [], "sem data de entrada nem Tentativa, o ticket fica de fora");
  banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id, concluido_em)
      VALUES ('${dependente}', 2, 'revisar_rodada', 'concluido', '2026-12-12T13:00:00.000Z', 1, NULL);
    INSERT INTO dependencia_ticket (demanda_id, ticket_id, depende_ticket_id, rodada_id) VALUES ('${dependente}', 2, 1, 1);
    INSERT INTO tentativa (demanda_id, ticket_id, numero, inicio, fim, resultado_tipo)
      VALUES ('${dependente}', 1, 1, '2026-12-12T11:30:00.000Z', '2026-12-12T12:00:00.000Z', 'sucesso'),
             ('${dependente}', 1, 2, '2026-12-12T11:45:00.000Z', '2026-12-12T12:00:00.000Z', 'sucesso')`);
  const porEtapa = new Map(lerAmostrasDeEtapas(banco).map((amostra) => [amostra.etapa, amostra]));
  assert.equal(porEtapa.get("implementar")?.duracaoMs, 30 * MINUTO_MS, "da primeira Tentativa à conclusão");
  assert.equal(porEtapa.get("revisar_rodada")?.duracaoMs, 60 * MINUTO_MS, "da conclusão da dependência à dele");
  assert.equal(porEtapa.get("revisar_rodada")?.tamanho.ticketsDaRodada, 2);
});

test("o ticket que terminou antes de ficar pronto não vira amostra", () => {
  const banco = bancoDaPrevisao();
  const id = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "planejar", minutos: 10 });
  banco.exec(`UPDATE ticket_demanda SET criado_em = '2026-12-12T13:00:00.000Z' WHERE demanda_id = '${id}'`);
  assert.deepEqual(lerAmostrasDeEtapas(banco), []);
});

test("as demandas em andamento vêm com o tamanho; a concluída não entra", () => {
  const banco = bancoDaPrevisao();
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "planejar", minutos: 10 });
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "planejar"));
  const [demanda, ...demais] = lerDemandasEmAndamento(banco, () => new Map());
  assert.deepEqual(demais, []);
  assert.equal(demanda?.resumo.demanda.id, "I-1");
  assert.deepEqual(demanda.tamanho, { arquivos: 0, rodadas: 0, criterios: 0, ticketsPorRodada: new Map() });
});

test("o tamanho do ticket conta os tickets da rodada dele, e zero sem rodada ou sem ticket na rodada", () => {
  const tamanho = { arquivos: 2, rodadas: 3, criterios: 4, ticketsPorRodada: new Map([[1, 5]]) };
  assert.equal(tamanhoDoTicket(tamanho, 1).ticketsDaRodada, 5);
  assert.equal(tamanhoDoTicket(tamanho, 2).ticketsDaRodada, 0);
  assert.equal(tamanhoDoTicket(tamanho, undefined).ticketsDaRodada, 0);
  assert.deepEqual(tamanhoDoTicket(tamanho, null), { arquivos: 2, rodadas: 3, criterios: 4, ticketsDaRodada: 0 });
});

test("cada demanda em andamento traz as predecessoras pendentes que a leitura informa, e vazias sem nenhuma", () => {
  const banco = bancoDaPrevisao();
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "planejar", minutos: 10 });
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "planejar"));
  gravarAgregadoPronto(banco, agregadoNoEstado("I-2", "planejar"));
  const pedidos: string[][] = [];
  const demandas = lerDemandasEmAndamento(banco, (ids) => {
    pedidos.push([...ids]);
    return new Map([["I-2", ["I-1"]]]);
  });
  assert.deepEqual(pedidos, [["I-1", "I-2"]]);
  assert.deepEqual(
    demandas.map(({ resumo, predecessorasPendentes }) => [resumo.demanda.id, predecessorasPendentes]),
    [
      ["I-1", []],
      ["I-2", ["I-1"]],
    ],
  );
  banco.close();
});

test("a espera de cada gate humano é a média do fim da última Tentativa até a Decisão", () => {
  const banco = bancoDaPrevisao();
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5, esperaNoGateEmMinutos: 10 });
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5, esperaNoGateEmMinutos: 30 });
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "planejar", minutos: 5, esperaNoGateEmMinutos: 4 });
  gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "implementar", minutos: 5 });
  assert.deepEqual(
    lerEsperaMediaDosGates(banco),
    new Map([
      ["gate_planejamento", 4 * MINUTO_MS],
      ["gate_pr", 20 * MINUTO_MS],
    ]),
  );
});

test("a Decisão sem Tentativa encerrada antes dela e a de ticket sem gate humano não viram espera", () => {
  const banco = bancoDaPrevisao();
  const semTentativa = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5 });
  banco.exec(`INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em)
    VALUES ('${semTentativa}', 1, 1, 'gate_pr', 'aprovado', 'auditor', '2026-12-12T12:00:00.000Z')`);
  const aberta = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5 });
  banco.exec(`INSERT INTO tentativa (demanda_id, ticket_id, numero, inicio) VALUES ('${aberta}', 1, 1, '2026-12-12T11:00:00.000Z');
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em)
    VALUES ('${aberta}', 1, 1, 'gate_pr', 'aprovado', 'auditor', '2026-12-12T12:00:00.000Z')`);
  const dePassagem = gravarAmostraDoHistorico(banco, { projeto: "loja", etapa: "encerrar_rodada", minutos: 5 });
  banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id)
      VALUES ('${dePassagem}', 2, 'revisar_rodada', 'aberto', '2026-12-12T12:00:00.000Z', 1);
    INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em)
      VALUES ('${dePassagem}', 2, 1, 'gate_revisao_rodada', 'aprovado', 'agente', '2026-12-12T12:00:00.000Z')`);
  assert.deepEqual(lerEsperaMediaDosGates(banco), new Map());
});
