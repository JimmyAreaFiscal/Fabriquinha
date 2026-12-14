/**
 * A constelação da Mesa de Trabalho: o que o Início e o board das demandas dizem, posto como corpos celestes. Cada
 * demanda em andamento vira um planeta na coluna da rodada mais atrasada, com uma lua por ticket que não foi cancelado;
 * as demandas concluídas formam o céu das entregas. Funções puras, sem DOM.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { BoardDeDemandas } from "../../../system/api/contrato/demanda.ts";
import type { CartaoDoBoard, DadosDoInicio } from "../../../system/api/contrato/inicio.ts";
import { colunasDoAndamento, rotuloDaEtapa } from "../../apresentacao/etapas.ts";

/** @testes o teste confere as luas cortadas no limite */
export const LIMITE_DE_LUAS = 30;
/** @testes o teste confere o céu das entregas cortado no limite */
export const LIMITE_DE_ENTREGUES = 36;

/** O planeta de uma demanda: fica na coluna do cartão mais atrasado e tem uma lua por ticket executado ou por fazer. */
export interface PlanetaDaDemanda {
  demanda: string;
  projeto: string;
  titulo: string;
  indiceDaColuna: number;
  rotuloDaColuna: string;
  rotulosDasColunas: readonly string[];
  colunaQueAguardaVoce: string | undefined;
  etapasEmExecucao: readonly EtapaTicket[];
  luasExecutadas: number;
  luasPorFazer: number;
  bloqueios: readonly string[];
}

export interface ColunaDaMesa {
  rotulo: string;
  gate: boolean;
}

interface EtapaTrabalhando {
  etapa: EtapaTicket;
  rotulo: string;
}

export interface Constelacao {
  colunas: readonly ColunaDaMesa[];
  planetas: readonly PlanetaDaDemanda[];
  etapasTrabalhando: readonly EtapaTrabalhando[];
  entregues: readonly string[];
  comAgente: number;
  aguardamVoce: number;
  entreguesNoMes: number;
}

export interface EventoDaMesa {
  texto: string;
  tom: "andou" | "aguarda" | "entregue";
}

const numeroDaDemanda = (id: string): number => Number(id.replace(/^I-/, ""));

/** O endereço do que a Pendência ou a sessão trata: a rodada, quando é de uma, ou a demanda. */
const enderecoDe = (item: { demanda: string; rodada?: string }): string => item.rodada ?? item.demanda;

/** As últimas demandas concluídas, da mais antiga à mais nova, até o limite do céu das entregas. */
function demandasEntregues(board: BoardDeDemandas): string[] {
  return board.demandas
    .filter((demanda) => demanda.estado === "concluida")
    .map((demanda) => demanda.id)
    .sort((primeira, segunda) => numeroDaDemanda(primeira) - numeroDaDemanda(segunda))
    .slice(-LIMITE_DE_ENTREGUES);
}

interface PosicaoDaColuna {
  indice: number;
  rotulo: string;
}

const listaEmPortugues = new Intl.ListFormat("pt-BR", { type: "conjunction" });

/** As luas da demanda até o limite, as executadas primeiro: o que passa do limite sai das por fazer. */
function luasDaDemanda(tickets: { executados: number; por_fazer: number } | undefined) {
  const luasExecutadas = Math.min(LIMITE_DE_LUAS, tickets?.executados ?? 0);
  return { luasExecutadas, luasPorFazer: Math.min(LIMITE_DE_LUAS - luasExecutadas, tickets?.por_fazer ?? 0) };
}

/** O que a leitura diz de todas as demandas, para montar o planeta de cada uma. */
interface LeituraDosPlanetas {
  posicaoDoCartao: (cartao: CartaoDoBoard) => PosicaoDaColuna;
  refsQueAguardamVoce: ReadonlySet<string>;
  demandasQueAguardamVoce: ReadonlySet<string>;
  rodando: DadosDoInicio["rodando"];
  ticketsDaDemanda: ReadonlyMap<string, BoardDeDemandas["demandas"][number]["tickets"]>;
}

/** A coluna onde a demanda espera você: a do cartão da Pendência ou, se ela é da demanda inteira, a mais atrasada. */
function colunaQueAguardaVoceNos(
  demanda: string,
  cartoes: readonly CartaoDoBoard[],
  maisAtrasada: PosicaoDaColuna,
  leitura: LeituraDosPlanetas,
): string | undefined {
  if (!leitura.demandasQueAguardamVoce.has(demanda)) return undefined;
  const cartaoQueAguarda = cartoes.find((cartao) => leitura.refsQueAguardamVoce.has(cartao.ref));
  return cartaoQueAguarda ? leitura.posicaoDoCartao(cartaoQueAguarda).rotulo : maisAtrasada.rotulo;
}

/** O planeta da demanda a partir dos cartões dela no board (um, ou um por rodada aberta na execução). */
function planetaDosCartoes(
  cartoes: readonly [CartaoDoBoard, ...CartaoDoBoard[]],
  leitura: LeituraDosPlanetas,
): PlanetaDaDemanda {
  const [{ demanda, projeto, titulo, bloqueios }] = cartoes;
  const posicoes = cartoes.map(leitura.posicaoDoCartao).toSorted((uma, outra) => uma.indice - outra.indice);
  const [maisAtrasada] = posicoes as [PosicaoDaColuna, ...PosicaoDaColuna[]];
  const sessoesDaDemanda = leitura.rodando.filter((sessao) => sessao.demanda === demanda);
  return {
    demanda,
    projeto,
    titulo,
    indiceDaColuna: maisAtrasada.indice,
    rotuloDaColuna: maisAtrasada.rotulo,
    rotulosDasColunas: [...new Set(posicoes.map((posicao) => posicao.rotulo))],
    colunaQueAguardaVoce: colunaQueAguardaVoceNos(demanda, cartoes, maisAtrasada, leitura),
    etapasEmExecucao: [...new Set(sessoesDaDemanda.map((sessao) => sessao.etapa))],
    ...luasDaDemanda(leitura.ticketsDaDemanda.get(demanda)),
    bloqueios,
  };
}

export function montarConstelacao(dados: DadosDoInicio, board: BoardDeDemandas): Constelacao {
  const colunasDoBoard = colunasDoAndamento();
  const indicePeloEstado = new Map(colunasDoBoard.map((coluna, indice) => [coluna.estado as string, indice]));
  const leitura: LeituraDosPlanetas = {
    posicaoDoCartao: (cartao) => {
      const indice = indicePeloEstado.get(cartao.coluna) ?? -1;
      const coluna = colunasDoBoard[indice];
      return coluna ? { indice, rotulo: coluna.noInicio } : { indice: 0, rotulo: cartao.coluna };
    },
    refsQueAguardamVoce: new Set(dados.aguarda.map(enderecoDe)),
    demandasQueAguardamVoce: new Set(dados.aguarda.map((pendencia) => pendencia.demanda)),
    rodando: dados.rodando,
    ticketsDaDemanda: new Map(board.demandas.map((demanda) => [demanda.id, demanda.tickets])),
  };
  const cartoesPorDemanda = Map.groupBy(dados.board, (cartao) => cartao.demanda);
  const etapasSemRepetir = [...new Set(dados.rodando.map((sessao) => sessao.etapa))];
  return {
    colunas: colunasDoBoard.map((coluna) => ({ rotulo: coluna.noInicio, gate: coluna.gate })),
    planetas: [...cartoesPorDemanda.values()].map((cartoes) =>
      planetaDosCartoes(cartoes as [CartaoDoBoard, ...CartaoDoBoard[]], leitura),
    ),
    etapasTrabalhando: etapasSemRepetir.map((etapa) => ({ etapa, rotulo: rotuloDaEtapa(etapa) })),
    entregues: demandasEntregues(board),
    comAgente: dados.rodando.length,
    aguardamVoce: dados.aguarda.length,
    entreguesNoMes: dados.mes.demandas.concluidas,
  };
}

/** As colunas por onde a demanda anda, da mais atrasada à mais adiantada, numa frase. */
export const colunasDoPlaneta = (planeta: PlanetaDaDemanda): string =>
  listaEmPortugues.format(planeta.rotulosDasColunas);

/** O que mudou de uma leitura para a outra, na ordem do board: quem entrou, andou, passou a esperar você ou foi entregue. */
export function eventosDaMudanca(anterior: Constelacao, atual: Constelacao): EventoDaMesa[] {
  const planetaAnteriorDaDemanda = new Map(anterior.planetas.map((planeta) => [planeta.demanda, planeta]));
  const eventos: EventoDaMesa[] = [];
  for (const planeta of atual.planetas) {
    const planetaAnterior = planetaAnteriorDaDemanda.get(planeta.demanda);
    if (planeta.colunaQueAguardaVoce !== undefined && planetaAnterior?.colunaQueAguardaVoce === undefined) {
      eventos.push({ texto: `${planeta.demanda} aguarda você em ${planeta.colunaQueAguardaVoce}`, tom: "aguarda" });
    } else if (planetaAnterior === undefined) {
      eventos.push({ texto: `${planeta.demanda} entrou em ${planeta.rotuloDaColuna}`, tom: "andou" });
    } else if (planetaAnterior.indiceDaColuna !== planeta.indiceDaColuna) {
      eventos.push({ texto: `${planeta.demanda} passou para ${planeta.rotuloDaColuna}`, tom: "andou" });
    }
  }
  const jaEntregues = new Set(anterior.entregues);
  for (const demanda of atual.entregues.filter((id) => !jaEntregues.has(id))) {
    eventos.push({ texto: `${demanda} concluída`, tom: "entregue" });
  }
  return eventos;
}
