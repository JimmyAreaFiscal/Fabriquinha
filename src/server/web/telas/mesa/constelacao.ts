/**
 * A constelação da Mesa de Trabalho: o que o Início e o board das demandas dizem, posto como estrelas. Cada cartão do
 * board vira a estrela de uma demanda (ou de uma rodada dela), com um rastro do tamanho do caminho já percorrido; as
 * demandas concluídas formam o céu das entregas. Funções puras, sem DOM.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { BoardDeDemandas } from "../../../system/api/contrato/demanda.ts";
import type { DadosDoInicio } from "../../../system/api/contrato/inicio.ts";
import { colunasDoAndamento, rotuloDaEtapa } from "../../apresentacao/etapas.ts";

/** @testes o teste confere o rastro cortado no limite */
export const LIMITE_DO_RASTRO = 14;
/** @testes o teste confere o céu das entregas cortado no limite */
export const LIMITE_DE_ENTREGUES = 36;

/** A estrela de um cartão do board: a demanda (`I-n`) ou, na execução, a rodada (`I-n.Rm`). */
export interface EstrelaDaDemanda {
  ref: string;
  demanda: string;
  projeto: string;
  titulo: string;
  indiceDaColuna: number;
  rotuloDaColuna: string;
  aguardaVoce: boolean;
  etapaEmExecucao: EtapaTicket | undefined;
  tamanhoDoRastro: number;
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
  estrelas: readonly EstrelaDaDemanda[];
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

const numeroDaRodada = (ref: string): number => Number(/\.R(\d+)$/.exec(ref)?.[1] ?? 0);

const numeroDaDemanda = (id: string): number => Number(id.replace(/^I-/, ""));

/** O endereço do que a Pendência ou a sessão trata: a rodada, quando é de uma, ou a demanda. */
const enderecoDe = (item: { demanda: string; rodada?: string }): string => item.rodada ?? item.demanda;

/** As últimas demandas concluídas, da mais antiga à mais nova, até o limite do céu das entregas. */
export function demandasEntregues(board: BoardDeDemandas): string[] {
  return board.demandas
    .filter((demanda) => demanda.estado === "concluida")
    .map((demanda) => demanda.id)
    .sort((primeira, segunda) => numeroDaDemanda(primeira) - numeroDaDemanda(segunda))
    .slice(-LIMITE_DE_ENTREGUES);
}

export function montarConstelacao(dados: DadosDoInicio, entregues: readonly string[]): Constelacao {
  const colunasDoBoard = colunasDoAndamento();
  const refsQueAguardamVoce = new Set(dados.aguarda.map(enderecoDe));
  const etapaRodandoNaRef = new Map(dados.rodando.map((sessao) => [enderecoDe(sessao), sessao.etapa]));
  const posicaoDaColuna = new Map(
    colunasDoBoard.map((coluna, indice) => [coluna.estado as string, { indice, rotulo: coluna.noInicio }]),
  );
  const estrelas = dados.board.map((cartao): EstrelaDaDemanda => {
    const { indice: indiceDaColuna, rotulo: rotuloDaColuna } = posicaoDaColuna.get(cartao.coluna) ?? {
      indice: 0,
      rotulo: cartao.coluna,
    };
    const rodadasRefeitas = Math.max(0, numeroDaRodada(cartao.ref) - 1);
    return {
      ref: cartao.ref,
      demanda: cartao.demanda,
      projeto: cartao.projeto,
      titulo: cartao.titulo,
      indiceDaColuna,
      rotuloDaColuna,
      aguardaVoce: refsQueAguardamVoce.has(cartao.ref),
      etapaEmExecucao: etapaRodandoNaRef.get(cartao.ref),
      tamanhoDoRastro: Math.min(LIMITE_DO_RASTRO, indiceDaColuna + rodadasRefeitas),
      bloqueios: cartao.bloqueios,
    };
  });
  const etapasSemRepetir = [...new Set(dados.rodando.map((sessao) => sessao.etapa))];
  return {
    colunas: colunasDoBoard.map((coluna) => ({ rotulo: coluna.noInicio, gate: coluna.gate })),
    estrelas,
    etapasTrabalhando: etapasSemRepetir.map((etapa) => ({ etapa, rotulo: rotuloDaEtapa(etapa) })),
    entregues,
    comAgente: dados.rodando.length,
    aguardamVoce: dados.aguarda.length,
    entreguesNoMes: dados.mes.demandas.concluidas,
  };
}

/** O que mudou de uma leitura para a outra, na ordem do board: quem entrou, andou, passou a esperar você ou foi entregue. */
export function eventosDaMudanca(anterior: Constelacao, atual: Constelacao): EventoDaMesa[] {
  const estrelaAnteriorDaRef = new Map(anterior.estrelas.map((estrela) => [estrela.ref, estrela]));
  const eventos: EventoDaMesa[] = [];
  for (const estrela of atual.estrelas) {
    const estrelaAnterior = estrelaAnteriorDaRef.get(estrela.ref);
    const coluna = estrela.rotuloDaColuna;
    if (estrela.aguardaVoce && estrelaAnterior?.aguardaVoce !== true) {
      eventos.push({ texto: `${estrela.ref} aguarda você em ${coluna}`, tom: "aguarda" });
    } else if (estrelaAnterior === undefined) {
      eventos.push({ texto: `${estrela.ref} entrou em ${coluna}`, tom: "andou" });
    } else if (estrelaAnterior.indiceDaColuna !== estrela.indiceDaColuna) {
      eventos.push({ texto: `${estrela.ref} passou para ${coluna}`, tom: "andou" });
    }
  }
  const jaEntregues = new Set(anterior.entregues);
  for (const demanda of atual.entregues.filter((id) => !jaEntregues.has(id))) {
    eventos.push({ texto: `${demanda} concluída`, tom: "entregue" });
  }
  return eventos;
}
