import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import type { BoardDeDemandas, PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import type { CartaoDoBoard, DadosDoInicio, SessaoRodando } from "../../../system/api/contrato/inicio.ts";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import {
  colunasDoPlaneta,
  type Constelacao,
  eventosDaMudanca,
  LIMITE_DE_ENTREGUES,
  LIMITE_DE_LUAS,
  montarConstelacao,
  type PlanetaDaDemanda,
} from "./constelacao.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

const cartaoDoBoard = (resto: Partial<CartaoDoBoard> = {}): CartaoDoBoard => ({
  coluna: "entender_e_desenhar",
  ref: "I-1",
  demanda: "I-1",
  projeto: "loja",
  titulo: "Busca",
  outros: 0,
  bloqueios: [],
  ...resto,
});

const sessaoRodando = (resto: Partial<SessaoRodando> = {}): SessaoRodando => ({
  sessao: "s1",
  projeto: "loja",
  demanda: "I-1",
  titulo: "Busca",
  ticket: "I-1.T1",
  etapa: "planejar",
  modo: "autonomo",
  estado: "rodando",
  desde: "2026-12-13T11:59:00.000Z",
  inicio: "2026-12-13T11:00:00.000Z",
  resultado: "concluida",
  ...resto,
});

const pendenciaDoInicio = (resto: Partial<PendenciaDoInicio> = {}): PendenciaDoInicio => ({
  tipo: "gate_humano",
  item: "I-1",
  motivo: "aprovar",
  acao_esperada: "decidir_gate",
  fase: "demanda",
  demanda: "I-1",
  projeto: "loja",
  titulo: "Busca",
  desde: "2026-12-13T11:00:00.000Z",
  destrava: 0,
  ...resto,
});

const dadosDoInicio = (resto: Partial<DadosDoInicio> = {}, concluidasNoMes = 0): DadosDoInicio => ({
  mes: { demandas: { registradas: 0, concluidas: concluidasNoMes } } as MetricasDoMes,
  aguarda: [],
  rodando: [],
  quantidadeEmAndamento: 0,
  board: [],
  previsao: { calculada_em: "2026-12-13T00:00:00.000Z", demandas: [] },
  ...resto,
});

type DemandaDoBoard = BoardDeDemandas["demandas"][number];

const demandaDoBoard = (
  id: string,
  estado: DemandaDoBoard["estado"],
  tickets: DemandaDoBoard["tickets"] = { executados: 0, por_fazer: 0 },
): DemandaDoBoard => ({
  id,
  projeto: "loja",
  titulo: id,
  estado,
  terminal: estado === "concluida",
  rodadas: [],
  bloqueios: [],
  pendencias: [],
  tickets,
  custo: { conhecido: 0 },
});

const boardCom = (...demandas: DemandaDoBoard[]): BoardDeDemandas => ({ demandas, trabalho: [] });

const planetaDe = (constelacao: Constelacao, demanda: string): PlanetaDaDemanda | undefined =>
  constelacao.planetas.find((planeta) => planeta.demanda === demanda);

test("cada demanda vira um planeta na coluna do cartão mais atrasado, com uma lua por ticket executado ou por fazer", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio({
      board: [
        cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "entender_e_desenhar" }),
        cartaoDoBoard({ ref: "I-2", demanda: "I-2", coluna: "planejar", bloqueios: ["I-1"] }),
        cartaoDoBoard({ ref: "I-3.R1", demanda: "I-3", coluna: "gate_pr" }),
        cartaoDoBoard({ ref: "I-3.R2", demanda: "I-3", coluna: "implementar" }),
        cartaoDoBoard({ ref: "I-3.R3", demanda: "I-3", coluna: "revisar_rodada" }),
        cartaoDoBoard({ ref: "I-4", demanda: "I-4", coluna: "encerrar_demanda" }),
      ],
    }),
    boardCom(
      demandaDoBoard("I-1", "entender_e_desenhar", { executados: 0, por_fazer: 1 }),
      demandaDoBoard("I-3", "em_execucao", { executados: 9, por_fazer: 3 }),
      demandaDoBoard("I-4", "encerrar_demanda", { executados: LIMITE_DE_LUAS - 2, por_fazer: 6 }),
    ),
  );
  assert.deepEqual(
    constelacao.planetas.map(({ demanda, indiceDaColuna, rotuloDaColuna, luasExecutadas, luasPorFazer }) => [
      demanda,
      indiceDaColuna,
      rotuloDaColuna,
      luasExecutadas,
      luasPorFazer,
    ]),
    [
      ["I-1", 0, "Registro", 0, 1],
      ["I-2", 2, "Planejamento", 0, 0],
      ["I-3", 4, "Desenvolvimento", 9, 3],
      ["I-4", 10, "Encerramento da demanda", LIMITE_DE_LUAS - 2, 2],
    ],
  );
  const comTresRodadas = planetaDe(constelacao, "I-3");
  assert.deepEqual(comTresRodadas?.rotulosDasColunas, ["Desenvolvimento", "Revisão da rodada", "Aprovação do PR"]);
  assert.equal(colunasDoPlaneta(comTresRodadas), "Desenvolvimento, Revisão da rodada e Aprovação do PR");
  assert.deepEqual(planetaDe(constelacao, "I-2")?.bloqueios, ["I-1"]);
  assert.equal(constelacao.colunas.length, 11);
  assert.deepEqual(constelacao.colunas[1], { rotulo: "Aprovação da demanda", gate: true });
});

test("um cartão numa coluna fora do catálogo fica na primeira, com o nome do estado", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio({ board: [cartaoDoBoard({ coluna: "desconhecida" as CartaoDoBoard["coluna"] })] }),
    boardCom(),
  );
  assert.equal(planetaDe(constelacao, "I-1")?.indiceDaColuna, 0);
  assert.equal(planetaDe(constelacao, "I-1")?.rotuloDaColuna, "desconhecida");
});

test("o planeta sabe onde aguarda você e quais Etapas trabalham nele; os números do cabeçalho vêm do Início", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio(
      {
        board: [
          cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "gate_demanda" }),
          cartaoDoBoard({ ref: "I-2.R1", demanda: "I-2", coluna: "implementar" }),
          cartaoDoBoard({ ref: "I-2.R2", demanda: "I-2", coluna: "gate_pr" }),
          cartaoDoBoard({ ref: "I-3", demanda: "I-3", coluna: "planejar" }),
          cartaoDoBoard({ ref: "I-5.R1", demanda: "I-5", coluna: "revisar_rodada" }),
        ],
        aguarda: [
          pendenciaDoInicio({ demanda: "I-1" }),
          pendenciaDoInicio({ demanda: "I-2", rodada: "I-2.R2", item: "I-2.T4" }),
          pendenciaDoInicio({ demanda: "I-5", item: "I-5.T9" }),
        ],
        rodando: [
          sessaoRodando({ demanda: "I-2", rodada: "I-2.R1", etapa: "implementar" }),
          sessaoRodando({ sessao: "s2", demanda: "I-2", rodada: "I-2.R3", etapa: "implementar" }),
          sessaoRodando({ sessao: "s3", demanda: "I-3", etapa: "planejar" }),
          sessaoRodando({ sessao: "s4", demanda: "I-9", etapa: "revisar_rodada" }),
        ],
      },
      7,
    ),
    boardCom(demandaDoBoard("I-0", "concluida")),
  );
  assert.equal(planetaDe(constelacao, "I-1")?.colunaQueAguardaVoce, "Aprovação da demanda");
  assert.deepEqual(planetaDe(constelacao, "I-1")?.etapasEmExecucao, []);
  assert.equal(planetaDe(constelacao, "I-2")?.colunaQueAguardaVoce, "Aprovação do PR");
  assert.deepEqual(planetaDe(constelacao, "I-2")?.etapasEmExecucao, ["implementar"]);
  assert.equal(planetaDe(constelacao, "I-3")?.colunaQueAguardaVoce, undefined);
  assert.deepEqual(planetaDe(constelacao, "I-3")?.etapasEmExecucao, ["planejar"]);
  assert.equal(planetaDe(constelacao, "I-5")?.colunaQueAguardaVoce, "Revisão da rodada");
  assert.deepEqual(constelacao.etapasTrabalhando, [
    { etapa: "implementar", rotulo: "Implementação" },
    { etapa: "planejar", rotulo: "Planejamento" },
    { etapa: "revisar_rodada", rotulo: "Revisão da rodada" },
  ]);
  assert.equal(constelacao.comAgente, 4);
  assert.equal(constelacao.aguardamVoce, 3);
  assert.equal(constelacao.entreguesNoMes, 7);
  assert.deepEqual(constelacao.entregues, ["I-0"]);
});

test("o céu das entregas guarda as últimas concluídas, da mais antiga à mais nova, pelo número da demanda", () => {
  const board = boardCom(
    demandaDoBoard("I-10", "concluida"),
    demandaDoBoard("I-9", "concluida"),
    demandaDoBoard("I-11", "cancelada"),
    demandaDoBoard("I-12", "planejar"),
    demandaDoBoard("I-100", "concluida"),
  );
  assert.deepEqual(montarConstelacao(dadosDoInicio(), board).entregues, ["I-9", "I-10", "I-100"]);
  const muitas = boardCom(
    ...Array.from({ length: LIMITE_DE_ENTREGUES + 4 }, (_, posicao) =>
      demandaDoBoard(`I-${String(posicao + 1)}`, "concluida"),
    ),
  );
  const { entregues } = montarConstelacao(dadosDoInicio(), muitas);
  assert.equal(entregues.length, LIMITE_DE_ENTREGUES);
  assert.equal(entregues[0], "I-5");
  assert.equal(entregues.at(-1), `I-${String(LIMITE_DE_ENTREGUES + 4)}`);
});

test("os eventos dizem quem entrou, andou, passou a esperar você e foi concluída; o que não mudou fica quieto", () => {
  const antes = montarConstelacao(
    dadosDoInicio({
      board: [
        cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "entender_e_desenhar" }),
        cartaoDoBoard({ ref: "I-2", demanda: "I-2", coluna: "planejar" }),
        cartaoDoBoard({ ref: "I-3", demanda: "I-3", coluna: "planejar" }),
        cartaoDoBoard({ ref: "I-5", demanda: "I-5", coluna: "gate_demanda" }),
        cartaoDoBoard({ ref: "I-7.R1", demanda: "I-7", coluna: "implementar" }),
      ],
      aguarda: [pendenciaDoInicio({ demanda: "I-5" })],
    }),
    boardCom(demandaDoBoard("I-0", "concluida")),
  );
  const depois = montarConstelacao(
    dadosDoInicio({
      board: [
        cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "gate_demanda" }),
        cartaoDoBoard({ ref: "I-2", demanda: "I-2", coluna: "gate_planejamento" }),
        cartaoDoBoard({ ref: "I-3", demanda: "I-3", coluna: "planejar" }),
        cartaoDoBoard({ ref: "I-4", demanda: "I-4", coluna: "entender_e_desenhar" }),
        cartaoDoBoard({ ref: "I-5", demanda: "I-5", coluna: "gate_demanda" }),
        cartaoDoBoard({ ref: "I-7.R1", demanda: "I-7", coluna: "implementar" }),
        cartaoDoBoard({ ref: "I-7.R2", demanda: "I-7", coluna: "implementar" }),
      ],
      aguarda: [pendenciaDoInicio({ demanda: "I-1" }), pendenciaDoInicio({ demanda: "I-5" })],
    }),
    boardCom(demandaDoBoard("I-0", "concluida"), demandaDoBoard("I-6", "concluida")),
  );
  assert.deepEqual(eventosDaMudanca(antes, depois), [
    { texto: "I-1 aguarda você em Aprovação da demanda", tom: "aguarda" },
    { texto: "I-2 passou para Aprovação do planejamento", tom: "andou" },
    { texto: "I-4 entrou em Registro", tom: "andou" },
    { texto: "I-6 concluída", tom: "entregue" },
  ]);
  assert.deepEqual(eventosDaMudanca(depois, depois), []);
});
