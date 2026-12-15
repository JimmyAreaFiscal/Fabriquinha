/** O caminho até o próximo gate humano: as Etapas que faltam, a trilha de cada rodada e as demandas fora ou sem previsão. */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Endereco } from "../../etapas/publico.ts";
import {
  caminhoAteAConclusao,
  caminhoAteOGate,
  GATE_HUMANO_DA_ETAPA,
  type PassoDoCaminho,
} from "./caminho_ate_o_gate.ts";

type CaminhoDaDemanda = ReturnType<typeof caminhoAteOGate>;
type CaminhoAteAConclusao = ReturnType<typeof caminhoAteAConclusao>;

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

const conclusao = (estado: string, resto: object = {}): CaminhoAteAConclusao =>
  caminhoAteAConclusao(montarAgregadoDemanda(D, estado, resto));

const etapasDosPassos = (passos: PassoDoCaminho[]) => passos.map((passo) => [passo.etapa, passo.rodadaId] as const);

const etapasDaConclusao = (resultado: CaminhoAteAConclusao) =>
  resultado.tipo === "ate_a_conclusao"
    ? {
        prontas: resultado.trilhasProntas.map(etapasDosPassos),
        esperando: resultado.rodadasEsperando.map(({ rodadaId, dependeRodadaIds, passos }) => ({
          rodadaId,
          dependeRodadaIds,
          passos: etapasDosPassos(passos),
        })),
        depois: etapasDosPassos(resultado.depois),
      }
    : undefined;

test("até a conclusão, a demanda sem rodadas planejadas ou com ticket falho fica sem previsão", () => {
  for (const estado of ["planejar", "gate_planejamento", "gate_demanda", "resolver_conflito"])
    assert.deepEqual(
      conclusao(estado),
      { tipo: "sem_previsao", motivo: "a demanda ainda não tem rodadas para prever até a conclusão" },
      estado,
    );
  assert.deepEqual(conclusao("em_execucao", { tickets: [ticket(2, "planejar", { estado: "falhou" })] }), {
    tipo: "sem_previsao",
    motivo: "o ticket 2 falhou e espera o Auditor",
  });
});

test("até a conclusão, as rodadas prontas andam juntas e a revisão e o encerramento da demanda vêm depois delas", () => {
  const resultado = conclusao("em_execucao", {
    rodadas: [montarRodada(D, 1, "implementar"), montarRodada(D, 2, "revisar_rodada")],
    tickets: [ticket(3, "implementar", { rodada_id: 1 }), ticket(4, "revisar_rodada", { rodada_id: 2 })],
  });
  assert.deepEqual(etapasDaConclusao(resultado), {
    prontas: [
      [
        ["implementar", 1],
        ["revisar_rodada", 1],
        ["encerrar_rodada", 1],
      ],
      [
        ["revisar_rodada", 2],
        ["encerrar_rodada", 2],
      ],
    ],
    esperando: [],
    depois: [
      ["revisar_demanda", undefined],
      ["encerrar_demanda", undefined],
    ],
  });
});

test("até a conclusão, a rodada que espera a anterior mantém sua trilha e dependência", () => {
  const resultado = conclusao("em_execucao", {
    rodadas: [montarRodada(D, 1, "encerrar_rodada"), montarRodada(D, 2, "implementar")],
    dependencias_rodada: [{ demanda_id: D, rodada_id: 2, depende_rodada_id: 1 }],
  });
  assert.deepEqual(etapasDaConclusao(resultado), {
    prontas: [[["encerrar_rodada", 1]]],
    esperando: [
      {
        rodadaId: 2,
        dependeRodadaIds: [1],
        passos: [
          ["implementar", 2],
          ["revisar_rodada", 2],
          ["encerrar_rodada", 2],
        ],
      },
    ],
    depois: [
      ["revisar_demanda", undefined],
      ["encerrar_demanda", undefined],
    ],
  });
});

test("até a conclusão, as rodadas em espera vêm depois das rodadas de que dependem e a dependência circular mantém a ordem", () => {
  const rodadasEmEspera = (dependencias: [number, number][]) => {
    const resultado = conclusao("em_execucao", {
      rodadas: [1, 2, 3].map((id) => montarRodada(D, id, "implementar")),
      dependencias_rodada: dependencias.map(([rodadaId, dependeRodadaId]) => ({
        demanda_id: D,
        rodada_id: rodadaId,
        depende_rodada_id: dependeRodadaId,
      })),
    });
    return etapasDaConclusao(resultado)?.esperando.map(({ rodadaId }) => rodadaId);
  };
  assert.deepEqual(
    rodadasEmEspera([
      [2, 3],
      [3, 1],
    ]),
    [3, 2],
  );
  assert.deepEqual(
    rodadasEmEspera([
      [2, 3],
      [3, 2],
    ]),
    [2, 3],
  );
});

test("até a conclusão, a rodada parada no gate do PR conta como aprovada agora e libera a que depende dela", () => {
  const resultado = conclusao("em_execucao", {
    rodadas: [
      montarRodada(D, 1, "gate_pr"),
      montarRodada(D, 2, "implementar"),
      montarRodada(D, 3, "concluida"),
      montarRodada(D, 4, "ajustar_resultado"),
    ],
    dependencias_rodada: [{ demanda_id: D, rodada_id: 2, depende_rodada_id: 1 }],
  });
  assert.deepEqual(etapasDaConclusao(resultado)?.prontas, [
    [
      ["implementar", 2],
      ["revisar_rodada", 2],
      ["encerrar_rodada", 2],
    ],
  ]);
  assert.deepEqual(etapasDaConclusao(resultado)?.depois.length, 2);
});

test("até a conclusão, a demanda na revisão ou no encerramento segue pelas Etapas que faltam, numa trilha só", () => {
  const revisando = conclusao("revisar_demanda", { tickets: [ticket(4, "revisar_demanda")] });
  assert.deepEqual(etapasDaConclusao(revisando), {
    prontas: [
      [
        ["revisar_demanda", undefined],
        ["encerrar_demanda", undefined],
      ],
    ],
    esperando: [],
    depois: [],
  });
  assert.deepEqual(etapasDaConclusao(conclusao("encerrar_demanda", { tickets: [ticket(5, "encerrar_demanda")] })), {
    esperando: [],
    prontas: [[["encerrar_demanda", undefined]]],
    depois: [],
  });
});

test("até a conclusão, a demanda que espera o merge humano já concluiu, sem passo nenhum", () => {
  const aguardandoMerge = {
    demanda_id: D,
    branch: `fabriquinha/${D}`,
    base: "main",
    limpeza_pendente: [],
    aguardando_merge_humano: true,
  };
  assert.deepEqual(etapasDaConclusao(conclusao("encerrar_demanda", { encerramento: aguardandoMerge })), {
    prontas: [[]],
    esperando: [],
    depois: [],
  });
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
