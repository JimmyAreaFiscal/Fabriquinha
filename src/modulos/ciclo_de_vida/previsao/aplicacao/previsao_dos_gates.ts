/**
 * A previsão de quando cada demanda em andamento chega ao próximo gate humano, de quando todas chegam e de quando cada
 * uma encerra: treina o modelo de cada Etapa com o histórico, traça o caminho de cada demanda até o gate e até o fim e
 * simula a fila do Despacho com o limite global de paralelismo; a espera nos gates humanos do caminho até o fim vem do
 * histórico das Decisões. O último cálculo fica guardado, com o horário dele, e vale por dez minutos.
 */
import type { DatabaseSync } from "node:sqlite";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import { existe } from "../../../../shared/nucleo/erros.ts";
import { instanteDepois, type Relogio } from "../../../../shared/nucleo/relogio.ts";
import { limiteParalelismo } from "../../despacho/publico.ts";
import type { NomeGate } from "../../etapas/publico.ts";
import { tentativasDoTicket, type ResumoDaDemanda, type TicketDemanda } from "../../processo/publico.ts";
import {
  type DemandaEmAndamento,
  lerAmostrasDeEtapas,
  lerDemandasEmAndamento,
  lerEsperaMediaDosGates,
  tamanhoDoTicket,
} from "../armazenamento/historico_da_previsao.ts";
import {
  type CaminhoAteOFim,
  type CaminhoDaDemanda,
  caminhoAteOGate,
  GATE_HUMANO_DA_ETAPA,
  type PassoDoCaminho,
} from "../nucleo/caminho_ate_o_gate.ts";
import { type ModelosDasEtapas, treinarModelos } from "../nucleo/regressao_linear.ts";
import { type PassoNaFila, restanteDoTicket, simularFila } from "../nucleo/simulacao_da_fila.ts";

export const INTERVALO_DA_PREVISAO_MS = 10 * 60_000;

/** Quando a demanda chega ao próximo gate humano: o nome do gate, quanto falta e o horário estimado. */
interface ChegadaAoGate {
  gate: string;
  restanteMs: number;
  chegaEm: Instante;
}

/** Quando a demanda encerra: quanto falta e o horário estimado, ou o motivo de o fim estar sem previsão. */
type FimDaDemanda = { restanteMs: number; chegaEm: Instante } | { semPrevisao: string };

/** A demanda com a chegada prevista ao gate e o fim, ou o motivo de estar sem previsão. */
type PrevisaoDaDemanda = { demanda: string } & (
  { chegada: ChegadaAoGate; fim: FimDaDemanda } | { semPrevisao: string }
);

/** O último cálculo: o horário dele, a previsão de cada demanda e, se alguma anda, quando todas chegam aos gates. */
export interface PrevisaoDosGates {
  calculadaEm: Instante;
  total?: { restanteMs: number; chegaEm: Instante };
  demandas: PrevisaoDaDemanda[];
}

type TrilhaDoFim = { trilha: PassoNaFila[] } | { semPrevisao: string };

interface DemandaParaSimular {
  demanda: string;
  gate: string;
  trilhas: PassoNaFila[][];
  fim: TrilhaDoFim;
}
type DemandaClassificada = { demanda: string; semPrevisao: string } | DemandaParaSimular;

/** O início da primeira Tentativa do ticket; sem Tentativa, a última mudança de estado dele. */
const inicioDoTicket = (resumo: ResumoDaDemanda, ticket: TicketDemanda): number =>
  Date.parse(tentativasDoTicket(resumo.tentativas, ticket.ticket_id).at(0)?.inicio ?? ticket.estado_alterado_em);

function passoNaFila(
  modelos: ModelosDasEtapas,
  { resumo, tamanho }: DemandaEmAndamento,
  passo: PassoDoCaminho,
  agoraMs: number,
): PassoNaFila | undefined {
  const previsor = modelos.get(passo.etapa);
  if (previsor === undefined) return undefined;
  const previstoMs = previsor(resumo.demanda.projeto, tamanhoDoTicket(tamanho, passo.rodadaId));
  if (passo.ticket?.estado !== "em_execucao") return { duracaoMs: previstoMs, emExecucao: false };
  return {
    duracaoMs: restanteDoTicket(previstoMs, agoraMs - inicioDoTicket(resumo, passo.ticket)),
    emExecucao: true,
  };
}

type EsperaMediaDosGates = ReadonlyMap<NomeGate, number>;

/** A espera de gente depois do passo, se a Etapa dele tem gate humano; `undefined` se o histórico não tem a espera. */
function esperaNoGateHumano(esperas: EsperaMediaDosGates, passo: PassoDoCaminho): PassoNaFila[] | undefined {
  const gate = GATE_HUMANO_DA_ETAPA.get(passo.etapa);
  if (gate === undefined) return [];
  const duracaoMs = esperas.get(gate);
  return duracaoMs === undefined ? undefined : [{ duracaoMs, emExecucao: false, esperaDeGente: true }];
}

function trilhaDoFim(
  modelos: ModelosDasEtapas,
  esperas: EsperaMediaDosGates,
  demanda: DemandaEmAndamento,
  ateOFim: CaminhoAteOFim,
  agoraMs: number,
): TrilhaDoFim {
  if ("semPrevisao" in ateOFim) return ateOFim;
  const passos = ateOFim.passos.flatMap((passo) => {
    const trabalho = passoNaFila(modelos, demanda, passo, agoraMs);
    const espera = esperaNoGateHumano(esperas, passo);
    return trabalho === undefined || espera === undefined ? [undefined] : [trabalho, ...espera];
  });
  const trilha = passos.filter((passo) => passo !== undefined);
  return trilha.length < passos.length
    ? { semPrevisao: "ainda não há histórico de alguma etapa ou espera de gate do caminho até o fim" }
    : { trilha };
}

function classificar(
  modelos: ModelosDasEtapas,
  esperas: EsperaMediaDosGates,
  demanda: DemandaEmAndamento,
  caminho: Exclude<CaminhoDaDemanda, { tipo: "fora_da_previsao" }>,
  agoraMs: number,
): DemandaClassificada {
  const id = demanda.resumo.demanda.id;
  if (caminho.tipo === "sem_previsao") return { demanda: id, semPrevisao: caminho.motivo };
  const trilhas = caminho.trilhas.map((passos) => passos.map((passo) => passoNaFila(modelos, demanda, passo, agoraMs)));
  const semHistorico = trilhas.flat().some((passo) => passo === undefined);
  if (semHistorico) return { demanda: id, semPrevisao: "ainda não há histórico de alguma etapa do caminho" };
  return {
    demanda: id,
    gate: caminho.gate,
    trilhas: trilhas.map((passos) => passos.filter((passo) => passo !== undefined)),
    fim: trilhaDoFim(modelos, esperas, demanda, caminho.ateOFim, agoraMs),
  };
}

function simularOFim(
  paraSimular: readonly DemandaParaSimular[],
  calculadaEm: Instante,
  limiteDeParalelismo: number,
): Map<string, FimDaDemanda> {
  const comTrilha = paraSimular.flatMap(({ demanda, fim }) =>
    "trilha" in fim ? [{ demanda, trilha: fim.trilha }] : [],
  );
  const restantesMs = simularFila(
    comTrilha.map(({ trilha }) => trilha),
    limiteDeParalelismo,
  );
  return new Map<string, FimDaDemanda>([
    ...paraSimular.flatMap(({ demanda, fim }) => ("semPrevisao" in fim ? [[demanda, fim] as const] : [])),
    ...comTrilha.map(({ demanda }, posicao) => {
      const restanteMs = existe(restantesMs[posicao], "a trilha do fim não foi simulada", "simule todas as trilhas");
      return [demanda, { restanteMs, chegaEm: instanteDepois(calculadaEm, restanteMs) }] as const;
    }),
  ]);
}

function calcularPrevisao(banco: DatabaseSync, calculadaEm: Instante): PrevisaoDosGates {
  const agoraMs = Date.parse(calculadaEm);
  const modelos = treinarModelos(lerAmostrasDeEtapas(banco), agoraMs);
  const esperas = lerEsperaMediaDosGates(banco);
  const classificadas = lerDemandasEmAndamento(banco).flatMap((demanda): DemandaClassificada[] => {
    const caminho = caminhoAteOGate(demanda.resumo);
    return caminho.tipo === "fora_da_previsao" ? [] : [classificar(modelos, esperas, demanda, caminho, agoraMs)];
  });
  const paraSimular = classificadas.filter((demanda) => "trilhas" in demanda);
  const limiteDeParalelismo = limiteParalelismo(banco);
  const fimDasTrilhas = simularFila(
    paraSimular.flatMap(({ trilhas }) => trilhas),
    limiteDeParalelismo,
  );
  const fins = simularOFim(paraSimular, calculadaEm, limiteDeParalelismo);
  let primeiraTrilha = 0;
  const chegadas = new Map(
    paraSimular.map(({ demanda, gate, trilhas }) => {
      const restanteMs = Math.min(...fimDasTrilhas.slice(primeiraTrilha, primeiraTrilha + trilhas.length));
      primeiraTrilha += trilhas.length;
      return [demanda, { gate, restanteMs, chegaEm: instanteDepois(calculadaEm, restanteMs) }] as const;
    }),
  );
  const totalMs = Math.max(...[...chegadas.values()].map(({ restanteMs }) => restanteMs));
  return {
    calculadaEm,
    ...(chegadas.size > 0 && { total: { restanteMs: totalMs, chegaEm: instanteDepois(calculadaEm, totalMs) } }),
    demandas: classificadas.map((classificada) =>
      "semPrevisao" in classificada
        ? classificada
        : {
            demanda: classificada.demanda,
            chegada: chegadas.get(classificada.demanda) as ChegadaAoGate,
            fim: existe(
              fins.get(classificada.demanda),
              "o fim da demanda não foi calculado",
              "calcule o fim de toda demanda",
            ),
          },
    ),
  };
}

/** O último cálculo da previsão, que `ultima` renova quando passaram dez minutos e `recalcular` renova sempre. */
interface PrevisaoGuardada {
  recalcular: () => PrevisaoDosGates;
  ultima: () => PrevisaoDosGates;
}

export function montarPrevisaoDosGates(banco: DatabaseSync, relogio: Relogio): PrevisaoGuardada {
  let guardada: PrevisaoDosGates | undefined;
  const recalcular = (): PrevisaoDosGates => {
    guardada = calcularPrevisao(banco, relogio.agora());
    return guardada;
  };
  return {
    recalcular,
    ultima: () =>
      guardada !== undefined &&
      Date.parse(relogio.agora()) - Date.parse(guardada.calculadaEm) < INTERVALO_DA_PREVISAO_MS
        ? guardada
        : recalcular(),
  };
}
