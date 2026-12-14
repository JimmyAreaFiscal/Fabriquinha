/**
 * A previsão de quando cada demanda em andamento chega ao próximo gate humano, de quando todas chegam e de quando cada
 * uma encerra: treina o modelo de cada Etapa com o histórico, traça o caminho de cada demanda até o gate (a bloqueada, a
 * partir da conclusão prevista das predecessoras) e até o fim e simula a fila do Despacho com o limite global de
 * paralelismo; a espera nos gates humanos do caminho até o fim vem do histórico das Decisões. O último cálculo fica
 * guardado, com o horário dele, e vale por dez minutos.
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
  type PredecessorasPendentes,
  tamanhoDoTicket,
} from "../armazenamento/historico_da_previsao.ts";
import {
  type CaminhoAteOFim,
  caminhoAteAConclusao,
  caminhoAteOGate,
  GATE_HUMANO_DA_ETAPA,
  type PassoDoCaminho,
} from "../nucleo/caminho_ate_o_gate.ts";
import { type ModelosDasEtapas, treinarModelos } from "../nucleo/regressao_linear.ts";
import { type PassoNaFila, restanteDoTicket, simularFila } from "../nucleo/simulacao_da_fila.ts";

export const INTERVALO_DA_PREVISAO_MS = 10 * 60_000;

/**
 * Quando a demanda chega ao próximo gate humano: o nome do gate, quanto falta e o horário estimado; a demanda bloqueada
 * traz também quando começa, e a chegada ao gate conta a partir daí.
 */
interface ChegadaAoGate {
  gate: string;
  restanteMs: number;
  chegaEm: Instante;
  iniciaEm?: Instante;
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

const MOTIVO_SEM_HISTORICO = "ainda não há histórico de alguma etapa do caminho";

/** Uma trilha de tickets da simulação e as trilhas que ela espera terminar antes de entrar na fila. */
interface TrilhaPlanejada {
  passos: PassoNaFila[];
  aguarda: readonly TrilhaPlanejada[];
}

type TrilhaDoFim = { trilha: TrilhaPlanejada } | { semPrevisao: string };

/** As trilhas cujo fim mais tardio é a conclusão da demanda, ou o motivo de ela não ter previsão. */
type ConclusaoPlanejada = { semPrevisao: string } | { trilhas: TrilhaPlanejada[] };

type GatePlanejado =
  | { tipo: "fora_da_previsao" }
  | { tipo: "sem_previsao"; motivo: string }
  | {
      tipo: "ate_o_gate";
      gate: string;
      trilhas: TrilhaPlanejada[];
      predecessoras: TrilhaPlanejada[];
      bloqueada: boolean;
      fim: TrilhaDoFim;
    };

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
  aguarda: readonly TrilhaPlanejada[],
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
    : { trilha: { passos: trilha, aguarda } };
}

/** As trilhas com a duração de cada passo, que só entram na fila depois de `aguarda`; sem histórico de um passo, nenhuma. */
function planejarTrilhas(
  modelos: ModelosDasEtapas,
  demanda: DemandaEmAndamento,
  trilhas: PassoDoCaminho[][],
  aguarda: readonly TrilhaPlanejada[],
  agoraMs: number,
): TrilhaPlanejada[] | undefined {
  const comPassos = trilhas.filter((passos) => passos.length > 0);
  const duracoes = comPassos.map((passos) => passos.map((passo) => passoNaFila(modelos, demanda, passo, agoraMs)));
  if (duracoes.flat().some((passo) => passo === undefined)) return undefined;
  return duracoes.map((passos) => ({ passos: passos.filter((passo) => passo !== undefined), aguarda }));
}

function memorizado<T>(guardados: Map<string, T>, chave: string, calcular: () => T): T {
  const guardado = guardados.get(chave) ?? calcular();
  guardados.set(chave, guardado);
  return guardado;
}

interface FilaPlanejada {
  gates: { demanda: string; gate: GatePlanejado }[];
  trilhasDeConclusao: TrilhaPlanejada[];
}

/**
 * O caminho de cada demanda até o gate e, para as que bloqueiam outras, até a conclusão com cada gate humano aprovado na
 * chegada; a demanda bloqueada só entra na fila quando a última predecessora conclui, e a dependente de uma dependente
 * espera a conclusão da anterior.
 */
function planejarFila(
  modelos: ModelosDasEtapas,
  esperas: EsperaMediaDosGates,
  demandas: DemandaEmAndamento[],
  agoraMs: number,
): FilaPlanejada {
  const porId = new Map(demandas.map((demanda) => [demanda.resumo.demanda.id, demanda]));
  const gates = new Map<string, GatePlanejado>();
  const conclusoes = new Map<string, ConclusaoPlanejada>();
  const trilhasDeConclusao: TrilhaPlanejada[] = [];

  const concluirPredecessoras = (demanda: DemandaEmAndamento): ConclusaoPlanejada => {
    const trilhas: TrilhaPlanejada[] = [];
    for (const predecessora of demanda.predecessorasPendentes) {
      const conclusao = concluir(predecessora);
      if ("semPrevisao" in conclusao)
        return { semPrevisao: `a predecessora ${predecessora} está sem previsão: ${conclusao.semPrevisao}` };
      trilhas.push(...conclusao.trilhas);
    }
    return { trilhas };
  };

  const planejarGate = (demanda: DemandaEmAndamento): GatePlanejado =>
    memorizado(gates, demanda.resumo.demanda.id, () => {
      const caminho = caminhoAteOGate(demanda.resumo);
      if (caminho.tipo !== "ate_o_gate") return caminho;
      const predecessoras = concluirPredecessoras(demanda);
      if ("semPrevisao" in predecessoras) return { tipo: "sem_previsao", motivo: predecessoras.semPrevisao };
      const trilhas = planejarTrilhas(modelos, demanda, caminho.trilhas, predecessoras.trilhas, agoraMs);
      if (trilhas === undefined) return { tipo: "sem_previsao", motivo: MOTIVO_SEM_HISTORICO };
      const bloqueada = demanda.predecessorasPendentes.length > 0;
      const fim = planejarFim(demanda, caminho.ateOFim);
      return {
        tipo: "ate_o_gate",
        gate: caminho.gate,
        trilhas,
        predecessoras: predecessoras.trilhas,
        bloqueada,
        fim,
      };
    });

  const planejarFim = (demanda: DemandaEmAndamento, ateOFim: CaminhoAteOFim): TrilhaDoFim => {
    const aguarda: TrilhaPlanejada[] = [];
    for (const predecessora of demanda.predecessorasPendentes) {
      const gate = planejarGate(
        existe(
          porId.get(predecessora),
          "a predecessora não está em andamento",
          "planeje só predecessoras com previsão",
        ),
      );
      const fimDaPredecessora = gate.tipo === "ate_o_gate" ? gate.fim : undefined;
      if (fimDaPredecessora === undefined || "semPrevisao" in fimDaPredecessora)
        return { semPrevisao: `a predecessora ${predecessora} está sem previsão de encerramento` };
      aguarda.push(fimDaPredecessora.trilha);
    }
    return trilhaDoFim(modelos, esperas, demanda, ateOFim, aguarda, agoraMs);
  };

  const concluirDemanda = (demanda: DemandaEmAndamento): ConclusaoPlanejada => {
    const gate = planejarGate(demanda);
    if (gate.tipo === "sem_previsao") return { semPrevisao: gate.motivo };
    const caminho = caminhoAteAConclusao(demanda.resumo);
    if (caminho.tipo === "sem_previsao") return { semPrevisao: caminho.motivo };
    const jaNoGate = gate.tipo === "fora_da_previsao";
    const prontas = jaNoGate ? planejarTrilhas(modelos, demanda, caminho.trilhasProntas, [], agoraMs) : gate.trilhas;
    if (prontas === undefined) return { semPrevisao: MOTIVO_SEM_HISTORICO };
    const trilhasPorRodada = new Map(
      prontas.flatMap((trilha, indice) => {
        const rodadaId = caminho.trilhasProntas[indice]?.[0]?.rodadaId;
        return rodadaId === undefined ? [] : [[rodadaId, trilha] as const];
      }),
    );
    const esperando: TrilhaPlanejada[] = [];
    for (const { rodadaId, dependeRodadaIds, passos } of caminho.rodadasEsperando) {
      const dependencias = dependeRodadaIds.flatMap((dependencia) => trilhasPorRodada.get(dependencia) ?? []);
      const planejadas = planejarTrilhas(modelos, demanda, [passos], dependencias, agoraMs);
      if (planejadas === undefined) return { semPrevisao: MOTIVO_SEM_HISTORICO };
      const planejada = existe(
        planejadas[0],
        "a trilha não foi planejada",
        "confira a rodada que espera predecessoras",
      );
      trilhasPorRodada.set(rodadaId, planejada);
      esperando.push(planejada);
    }
    const todasAsRodadas = [...prontas, ...esperando];
    const continuacao = planejarTrilhas(modelos, demanda, [caminho.depois], todasAsRodadas, agoraMs);
    if (continuacao === undefined) return { semPrevisao: MOTIVO_SEM_HISTORICO };
    trilhasDeConclusao.push(...(jaNoGate ? prontas : []), ...esperando, ...continuacao);
    return { trilhas: continuacao.length > 0 ? continuacao : todasAsRodadas };
  };

  const concluir = (predecessora: string): ConclusaoPlanejada =>
    memorizado(conclusoes, predecessora, () => {
      const demanda = porId.get(predecessora);
      return demanda === undefined ? { semPrevisao: "não está em andamento" } : concluirDemanda(demanda);
    });

  return {
    gates: demandas.map((demanda) => ({ demanda: demanda.resumo.demanda.id, gate: planejarGate(demanda) })),
    trilhasDeConclusao,
  };
}

function simularOFim(
  noGate: readonly { demanda: string; fim: TrilhaDoFim }[],
  calculadaEm: Instante,
  limiteDeParalelismo: number,
): Map<string, FimDaDemanda> {
  const comTrilha = noGate.flatMap(({ demanda, fim }) => ("trilha" in fim ? [{ demanda, trilha: fim.trilha }] : []));
  const indiceDaTrilha = new Map(comTrilha.map(({ trilha }, indice) => [trilha, indice]));
  const indiceDe = (trilha: TrilhaPlanejada): number =>
    existe(indiceDaTrilha.get(trilha), "a trilha do fim não entrou na simulação", "inclua a trilha do fim");
  const restantesMs = simularFila(
    comTrilha.map(({ trilha }) => trilha.passos),
    limiteDeParalelismo,
    new Map(comTrilha.map(({ trilha }, indice) => [indice, trilha.aguarda.map(indiceDe)])),
  );
  return new Map<string, FimDaDemanda>([
    ...noGate.flatMap(({ demanda, fim }) => ("semPrevisao" in fim ? [[demanda, fim] as const] : [])),
    ...comTrilha.map(({ demanda }, posicao) => {
      const restanteMs = existe(restantesMs[posicao], "a trilha do fim não foi simulada", "simule todas as trilhas");
      return [demanda, { restanteMs, chegaEm: instanteDepois(calculadaEm, restanteMs) }] as const;
    }),
  ]);
}

function calcularPrevisao(
  banco: DatabaseSync,
  calculadaEm: Instante,
  predecessorasPendentes: PredecessorasPendentes,
): PrevisaoDosGates {
  const agoraMs = Date.parse(calculadaEm);
  const modelos = treinarModelos(lerAmostrasDeEtapas(banco), agoraMs);
  const esperas = lerEsperaMediaDosGates(banco);
  const demandas = lerDemandasEmAndamento(banco, predecessorasPendentes);
  const { gates, trilhasDeConclusao } = planejarFila(modelos, esperas, demandas, agoraMs);
  const noGate = gates.flatMap(({ demanda, gate }) => (gate.tipo === "ate_o_gate" ? [{ demanda, ...gate }] : []));
  const trilhasNaOrdemDaFila = [
    ...noGate.filter(({ bloqueada }) => !bloqueada),
    ...noGate.filter(({ bloqueada }) => bloqueada),
  ]
    .flatMap(({ trilhas }) => trilhas)
    .concat(trilhasDeConclusao);
  const indiceDaTrilha = new Map(trilhasNaOrdemDaFila.map((trilha, indice) => [trilha, indice]));
  const indiceDe = (trilha: TrilhaPlanejada): number =>
    existe(indiceDaTrilha.get(trilha), "a trilha não entrou na fila simulada", "inclua a trilha na simulação");
  const limiteDeParalelismo = limiteParalelismo(banco);
  const fimDasTrilhas = simularFila(
    trilhasNaOrdemDaFila.map(({ passos }) => passos),
    limiteDeParalelismo,
    new Map(trilhasNaOrdemDaFila.map(({ aguarda }, indice) => [indice, aguarda.map(indiceDe)])),
  );
  const fimDe = (trilha: TrilhaPlanejada): number =>
    existe(fimDasTrilhas[indiceDe(trilha)], "a trilha não terminou na simulação", "confira as esperas da trilha");
  const fins = simularOFim(noGate, calculadaEm, limiteDeParalelismo);
  const chegadas = new Map(
    noGate.map(({ demanda, gate, trilhas, predecessoras, bloqueada }) => {
      const restanteMs = Math.min(...trilhas.map(fimDe));
      const iniciaEm = instanteDepois(calculadaEm, Math.max(0, ...predecessoras.map(fimDe)));
      return [
        demanda,
        { gate, restanteMs, chegaEm: instanteDepois(calculadaEm, restanteMs), ...(bloqueada && { iniciaEm }) },
      ] as const;
    }),
  );
  const totalMs = Math.max(...[...chegadas.values()].map(({ restanteMs }) => restanteMs));
  return {
    calculadaEm,
    ...(chegadas.size > 0 && { total: { restanteMs: totalMs, chegaEm: instanteDepois(calculadaEm, totalMs) } }),
    demandas: gates.flatMap(({ demanda, gate }): PrevisaoDaDemanda[] => {
      if (gate.tipo === "fora_da_previsao") return [];
      if (gate.tipo === "sem_previsao") return [{ demanda, semPrevisao: gate.motivo }];
      const fim = existe(fins.get(demanda), "o fim da demanda não foi calculado", "calcule o fim de toda demanda");
      return [{ demanda, chegada: chegadas.get(demanda) as ChegadaAoGate, fim }];
    }),
  };
}

/** O último cálculo da previsão, que `ultima` renova quando passaram dez minutos e `recalcular` renova sempre. */
interface PrevisaoGuardada {
  recalcular: () => PrevisaoDosGates;
  ultima: () => PrevisaoDosGates;
}

export function montarPrevisaoDosGates(
  banco: DatabaseSync,
  relogio: Relogio,
  predecessorasPendentes: PredecessorasPendentes,
): PrevisaoGuardada {
  let guardada: PrevisaoDosGates | undefined;
  const recalcular = (): PrevisaoDosGates => {
    guardada = calcularPrevisao(banco, relogio.agora(), predecessorasPendentes);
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
