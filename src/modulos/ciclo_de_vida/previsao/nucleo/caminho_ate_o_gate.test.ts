/** O caminho até o próximo gate humano: as Etapas que faltam, a trilha de cada rodada e as demandas fora ou sem previsão. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Endereco } from "../../etapas/publico.ts";
import { type CaminhoDaDemanda, caminhoAteOGate, GATE_HUMANO_DA_ETAPA } from "./caminho_ate_o_gate.ts";

const D = "I-1";
const ticket = (id: number, etapa: string, extra: object = {}) => montarTicket(D, id, etapa, extra);
const concluido = { estado: "concluido" };
const doTicket = (id: number) => Endereco.doTicket(D, id);

const caminho = (estado: string, resto: object = {}): CaminhoDaDemanda =>
  caminhoAteOGate(montarAgregadoDemanda(D, estado, resto));

const etapasDasTrilhas = (resultado: CaminhoDaDemanda) =>
  resultado.tipo === "ate_o_gate"
    ? resultado.trilhas.map((trilha) =>
        trilha.map((passo) => [passo.etapa, passo.rodadaId, passo.ticket?.ticket_id] as const),
      )
    : undefined;

const passosAteOFim = (resultado: CaminhoDaDemanda) =>
  resultado.tipo === "ate_o_gate" && "passos" in resultado.ateOFim
    ? resultado.ateOFim.passos.map((passo) => [passo.etapa, passo.rodadaId, passo.ticket?.ticket_id] as const)
    : undefined;

test("só as Etapas com gate do Auditor têm espera de gente", () => {
  assert.deepEqual(
    [...GATE_HUMANO_DA_ETAPA],
    [
      ["entender_e_desenhar", "gate_demanda"],
      ["planejar", "gate_planejamento"],
      ["encerrar_rodada", "gate_pr"],
    ],
  );
});

test("no planejamento, o gate é o do planejamento, e o ticket aberto é o passo", () => {
  const resultado = caminho("planejar", {
    tickets: [ticket(1, "entender_e_desenhar", concluido), ticket(2, "planejar")],
  });
  assert.equal(resultado.tipo === "ate_o_gate" && resultado.gate, "gate_planejamento");
  assert.deepEqual(etapasDasTrilhas(resultado), [[["planejar", undefined, 2]]]);
});

test("sem ticket aberto ainda, o passo é a Etapa sem ticket", () => {
  assert.deepEqual(etapasDasTrilhas(caminho("planejar")), [[["planejar", undefined, undefined]]]);
});

test("a demanda parada num gate, no trabalho externo, aguardando o merge ou terminada fica fora da previsão", () => {
  const fora = { tipo: "fora_da_previsao" };
  for (const estado of ["gate_demanda", "gate_planejamento", "entender_e_desenhar", "concluida", "cancelada"])
    assert.deepEqual(caminho(estado), fora, estado);
  const aguardandoMerge = {
    demanda_id: D,
    branch: `fabriquinha/${D}`,
    base: "main",
    limpeza_pendente: [],
    aguardando_merge_humano: true,
  };
  assert.deepEqual(
    caminho("encerrar_demanda", { tickets: [ticket(1, "encerrar_demanda")], encerramento: aguardandoMerge }),
    fora,
  );
});

test("a revisão da demanda segue pelo encerramento até a espera do merge humano", () => {
  const resultado = caminho("revisar_demanda", { tickets: [ticket(4, "revisar_demanda")] });
  assert.equal(resultado.tipo === "ate_o_gate" && resultado.gate, "aguardando_merge_humano");
  assert.deepEqual(etapasDasTrilhas(resultado), [
    [
      ["revisar_demanda", undefined, 4],
      ["encerrar_demanda", undefined, undefined],
    ],
  ]);
  assert.deepEqual(etapasDasTrilhas(caminho("encerrar_demanda", { tickets: [ticket(5, "encerrar_demanda")] })), [
    [["encerrar_demanda", undefined, 5]],
  ]);
});

test("na execução, cada rodada pronta é uma trilha até o gate do PR, só com os tickets que ainda faltam", () => {
  const resultado = caminho("em_execucao", {
    rodadas: [montarRodada(D, 1, "implementar"), montarRodada(D, 2, "revisar_rodada")],
    tickets: [
      ticket(3, "implementar", { rodada_id: 1, ...concluido }),
      ticket(5, "implementar", { rodada_id: 1 }),
      ticket(4, "implementar", { rodada_id: 1, estado: "em_execucao" }),
      ticket(6, "revisar_rodada", { rodada_id: 2 }),
      ticket(7, "implementar", { rodada_id: 2, estado: "cancelado" }),
    ],
  });
  assert.equal(resultado.tipo === "ate_o_gate" && resultado.gate, "gate_pr");
  assert.deepEqual(etapasDasTrilhas(resultado), [
    [
      ["implementar", 1, 4],
      ["implementar", 1, 5],
      ["revisar_rodada", 1, undefined],
      ["encerrar_rodada", 1, undefined],
    ],
    [
      ["revisar_rodada", 2, 6],
      ["encerrar_rodada", 2, undefined],
    ],
  ]);
});

test("a rodada que espera a anterior fica fora das trilhas, e a que já pode andar entra", () => {
  const dependencias = [{ demanda_id: D, rodada_id: 2, depende_rodada_id: 1 }];
  const emAndamento = caminho("em_execucao", {
    rodadas: [montarRodada(D, 1, "implementar"), montarRodada(D, 2, "implementar")],
    dependencias_rodada: dependencias,
    tickets: [ticket(3, "implementar", { rodada_id: 1 }), ticket(4, "implementar", { rodada_id: 2 })],
  });
  assert.deepEqual(
    etapasDasTrilhas(emAndamento)?.map((trilha) => trilha[0]),
    [["implementar", 1, 3]],
  );
  const liberada = caminho("em_execucao", {
    rodadas: [montarRodada(D, 1, "concluida"), montarRodada(D, 2, "revisar_rodada")],
    dependencias_rodada: dependencias,
    tickets: [ticket(4, "revisar_rodada", { rodada_id: 2 })],
  });
  assert.deepEqual(etapasDasTrilhas(liberada)?.[0]?.[0], ["revisar_rodada", 2, 4]);
});

test("a demanda em execução com uma rodada no gate do PR ou na sessão de ajustes já espera o Auditor", () => {
  for (const estadoDaRodada of ["gate_pr", "ajustar_resultado"])
    assert.deepEqual(
      caminho("em_execucao", { rodadas: [montarRodada(D, 1, estadoDaRodada), montarRodada(D, 2, "implementar")] }),
      { tipo: "fora_da_previsao" },
      estadoDaRodada,
    );
});

test("sem rodada pronta para andar, a demanda em execução fica sem previsão", () => {
  assert.deepEqual(caminho("em_execucao", { rodadas: [montarRodada(D, 1, "concluida")] }), {
    tipo: "sem_previsao",
    motivo: "nenhuma rodada está pronta para andar",
  });
});

test("o ticket falho que espera o Auditor deixa a demanda sem previsão, e o que a Fabriquinha retoma segue no caminho", () => {
  const falho = ticket(2, "planejar", { estado: "falhou" });
  assert.deepEqual(caminho("planejar", { tickets: [falho] }), {
    tipo: "sem_previsao",
    motivo: "o ticket 2 falhou e espera o Auditor",
  });
  const aposReinicio = {
    ticket: doTicket(2),
    numero: 1,
    inicio: "2026-01-01T00:00:00.000Z",
    fim: "2026-01-01T00:01:00.000Z",
    resultado: { tipo: "falha_infraestrutura", causa: "servico_reiniciado", motivo: "serviço reiniciado" },
  };
  assert.deepEqual(etapasDasTrilhas(caminho("planejar", { tickets: [falho], tentativas: [aposReinicio] })), [
    [["planejar", undefined, 2]],
  ]);
});

test("o fim da demanda em execução segue pelas rodadas que faltam, uma depois da outra, e pelo encerramento", () => {
  const resultado = caminho("em_execucao", {
    rodadas: [montarRodada(D, 2, "revisar_rodada"), montarRodada(D, 1, "implementar"), montarRodada(D, 3, "concluida")],
    dependencias_rodada: [{ demanda_id: D, rodada_id: 2, depende_rodada_id: 1 }],
    tickets: [ticket(3, "implementar", { rodada_id: 1 }), ticket(4, "revisar_rodada", { rodada_id: 2 })],
  });
  assert.deepEqual(passosAteOFim(resultado), [
    ["implementar", 1, 3],
    ["revisar_rodada", 1, undefined],
    ["encerrar_rodada", 1, undefined],
    ["revisar_rodada", 2, 4],
    ["encerrar_rodada", 2, undefined],
    ["revisar_demanda", undefined, undefined],
    ["encerrar_demanda", undefined, undefined],
  ]);
});

test("o fim da demanda na revisão ou no encerramento são as Etapas da demanda que faltam", () => {
  assert.deepEqual(passosAteOFim(caminho("revisar_demanda", { tickets: [ticket(4, "revisar_demanda")] })), [
    ["revisar_demanda", undefined, 4],
    ["encerrar_demanda", undefined, undefined],
  ]);
  assert.deepEqual(passosAteOFim(caminho("encerrar_demanda", { tickets: [ticket(5, "encerrar_demanda")] })), [
    ["encerrar_demanda", undefined, 5],
  ]);
});

test("a demanda que ainda planeja as rodadas fica com o fim sem previsão, e o gate continua", () => {
  const resultado = caminho("planejar", { tickets: [ticket(2, "planejar")] });
  assert.equal(resultado.tipo === "ate_o_gate" && resultado.gate, "gate_planejamento");
  assert.deepEqual(resultado.tipo === "ate_o_gate" && resultado.ateOFim, {
    semPrevisao: "as rodadas da demanda ainda não foram planejadas",
  });
});
