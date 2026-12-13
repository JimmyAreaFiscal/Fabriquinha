import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import type { BoardDeDemandas, PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import type { CartaoDoBoard, DadosDoInicio, SessaoRodando } from "../../../system/api/contrato/inicio.ts";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import {
  type Constelacao,
  demandasEntregues,
  type EstrelaDaDemanda,
  eventosDaMudanca,
  LIMITE_DE_ENTREGUES,
  LIMITE_DO_RASTRO,
  montarConstelacao,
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

const demandaDoBoard = (id: string, estado: BoardDeDemandas["demandas"][number]["estado"]) => ({
  id,
  projeto: "loja",
  titulo: id,
  estado,
  terminal: estado === "concluida",
  rodadas: [],
  bloqueios: [],
  pendencias: [],
});

const estrelaDe = (constelacao: Constelacao, ref: string): EstrelaDaDemanda | undefined =>
  constelacao.estrelas.find((estrela) => estrela.ref === ref);

test("cada cartão vira uma estrela na coluna dele, com o rastro do caminho já feito e as rodadas refeitas", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio({
      board: [
        cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "entender_e_desenhar" }),
        cartaoDoBoard({ ref: "I-2", demanda: "I-2", coluna: "planejar", bloqueios: ["I-1"] }),
        cartaoDoBoard({ ref: "I-3.R3", demanda: "I-3", coluna: "revisar_rodada" }),
        cartaoDoBoard({ ref: "I-4.R9", demanda: "I-4", coluna: "encerrar_demanda" }),
      ],
    }),
    [],
  );
  assert.deepEqual(
    constelacao.estrelas.map(({ ref, indiceDaColuna, rotuloDaColuna, tamanhoDoRastro }) => [
      ref,
      indiceDaColuna,
      rotuloDaColuna,
      tamanhoDoRastro,
    ]),
    [
      ["I-1", 0, "Registro", 0],
      ["I-2", 2, "Planejamento", 2],
      ["I-3.R3", 5, "Revisão da rodada", 7],
      ["I-4.R9", 10, "Encerramento da demanda", LIMITE_DO_RASTRO],
    ],
  );
  assert.deepEqual(estrelaDe(constelacao, "I-2")?.bloqueios, ["I-1"]);
  assert.equal(constelacao.colunas.length, 11);
  assert.deepEqual(constelacao.colunas[1], { rotulo: "Aprovação da demanda", gate: true });
});

test("um cartão numa coluna fora do catálogo fica na primeira, com o nome do estado", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio({ board: [cartaoDoBoard({ coluna: "desconhecida" as CartaoDoBoard["coluna"] })] }),
    [],
  );
  assert.equal(estrelaDe(constelacao, "I-1")?.indiceDaColuna, 0);
  assert.equal(estrelaDe(constelacao, "I-1")?.rotuloDaColuna, "desconhecida");
});

test("a estrela sabe se aguarda você e qual Etapa trabalha nela; os números do cabeçalho vêm do Início", () => {
  const constelacao = montarConstelacao(
    dadosDoInicio(
      {
        board: [
          cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "gate_demanda" }),
          cartaoDoBoard({ ref: "I-2.R1", demanda: "I-2", coluna: "implementar" }),
          cartaoDoBoard({ ref: "I-3", demanda: "I-3", coluna: "planejar" }),
        ],
        aguarda: [pendenciaDoInicio({ demanda: "I-1" })],
        rodando: [
          sessaoRodando({ demanda: "I-2", rodada: "I-2.R1", etapa: "implementar" }),
          sessaoRodando({ sessao: "s2", demanda: "I-3", etapa: "planejar" }),
          sessaoRodando({ sessao: "s3", demanda: "I-9", etapa: "implementar" }),
        ],
      },
      7,
    ),
    ["I-0"],
  );
  assert.equal(estrelaDe(constelacao, "I-1")?.aguardaVoce, true);
  assert.equal(estrelaDe(constelacao, "I-1")?.etapaEmExecucao, undefined);
  assert.equal(estrelaDe(constelacao, "I-2.R1")?.etapaEmExecucao, "implementar");
  assert.equal(estrelaDe(constelacao, "I-2.R1")?.aguardaVoce, false);
  assert.equal(estrelaDe(constelacao, "I-3")?.etapaEmExecucao, "planejar");
  assert.deepEqual(constelacao.etapasTrabalhando, [
    { etapa: "implementar", rotulo: "Implementação" },
    { etapa: "planejar", rotulo: "Planejamento" },
  ]);
  assert.equal(constelacao.comAgente, 3);
  assert.equal(constelacao.aguardamVoce, 1);
  assert.equal(constelacao.entreguesNoMes, 7);
  assert.deepEqual(constelacao.entregues, ["I-0"]);
});

test("o céu das entregas guarda as últimas concluídas, da mais antiga à mais nova, pelo número da demanda", () => {
  const board: BoardDeDemandas = {
    demandas: [
      demandaDoBoard("I-10", "concluida"),
      demandaDoBoard("I-9", "concluida"),
      demandaDoBoard("I-11", "cancelada"),
      demandaDoBoard("I-12", "planejar"),
      demandaDoBoard("I-100", "concluida"),
    ],
    trabalho: [],
  };
  assert.deepEqual(demandasEntregues(board), ["I-9", "I-10", "I-100"]);
  const muitas: BoardDeDemandas = {
    demandas: Array.from({ length: LIMITE_DE_ENTREGUES + 4 }, (_, posicao) =>
      demandaDoBoard(`I-${String(posicao + 1)}`, "concluida"),
    ),
    trabalho: [],
  };
  const entregues = demandasEntregues(muitas);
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
      ],
      aguarda: [pendenciaDoInicio({ demanda: "I-5" })],
    }),
    ["I-0"],
  );
  const depois = montarConstelacao(
    dadosDoInicio({
      board: [
        cartaoDoBoard({ ref: "I-1", demanda: "I-1", coluna: "gate_demanda" }),
        cartaoDoBoard({ ref: "I-2", demanda: "I-2", coluna: "gate_planejamento" }),
        cartaoDoBoard({ ref: "I-3", demanda: "I-3", coluna: "planejar" }),
        cartaoDoBoard({ ref: "I-4", demanda: "I-4", coluna: "entender_e_desenhar" }),
        cartaoDoBoard({ ref: "I-5", demanda: "I-5", coluna: "gate_demanda" }),
      ],
      aguarda: [pendenciaDoInicio({ demanda: "I-1" }), pendenciaDoInicio({ demanda: "I-5" })],
    }),
    ["I-0", "I-6"],
  );
  assert.deepEqual(eventosDaMudanca(antes, depois), [
    { texto: "I-1 aguarda você em Aprovação da demanda", tom: "aguarda" },
    { texto: "I-2 passou para Aprovação do planejamento", tom: "andou" },
    { texto: "I-4 entrou em Registro", tom: "andou" },
    { texto: "I-6 concluída", tom: "entregue" },
  ]);
  assert.deepEqual(eventosDaMudanca(depois, depois), []);
});
