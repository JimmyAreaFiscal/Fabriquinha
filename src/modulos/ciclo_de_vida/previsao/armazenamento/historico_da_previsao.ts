/**
 * O que a previsão lê dos outros subdomínios, sem SQL: os tickets concluídos como amostras de tempo de relógio por Etapa
 * e as demandas em andamento com o tamanho que cada uma planejou. Cada ticket entra na Etapa quando ficou pronto para
 * despachar: o maior entre a criação (só o backfill a grava) e a conclusão das dependências; sem nenhum dos dois, quando
 * a primeira Tentativa começou. A espera de cada gate humano é o tempo entre o fim da última Tentativa do ticket e a
 * Decisão dele.
 */
import type { DatabaseSync } from "node:sqlite";
import { encontrado } from "../../../../shared/nucleo/erros.ts";
import { Endereco, EtapaTicket, type NomeGate } from "../../etapas/publico.ts";
import {
  decisoesEmLote,
  lerTentativasDasDemandas,
  listarResumosDasDemandas,
  pedidosRecebidosEmLote,
  type ResumoDaDemanda,
  type TamanhoDaDemanda,
  tamanhosDasDemandas,
  ticketsConcluidos,
} from "../../processo/publico.ts";
import { GATE_HUMANO_DA_ETAPA } from "../nucleo/caminho_ate_o_gate.ts";
import type { AmostraDeEtapa, Tamanho } from "../nucleo/regressao_linear.ts";

/** As predecessoras que ainda não concluíram de cada demanda de `demandaIds`; a demanda sem nenhuma está liberada. */
export type PredecessorasPendentes = (demandaIds: readonly string[]) => ReadonlyMap<string, readonly string[]>;

/** Uma demanda em andamento com o que ela planejou e as predecessoras que ainda a bloqueiam. */
export interface DemandaEmAndamento {
  resumo: ResumoDaDemanda;
  tamanho: TamanhoDaDemanda;
  predecessorasPendentes: readonly string[];
}

/** As variáveis de tamanho do ticket da rodada `rodadaId`; o ticket da demanda, sem rodada, não tem tickets de rodada. */
export const tamanhoDoTicket = (tamanho: TamanhoDaDemanda, rodadaId: number | null | undefined): Tamanho => ({
  arquivos: tamanho.arquivos,
  rodadas: tamanho.rodadas,
  criterios: tamanho.criterios,
  ticketsDaRodada: typeof rodadaId === "number" ? (tamanho.ticketsPorRodada.get(rodadaId) ?? 0) : 0,
});

const tamanhoDaDemanda = (tamanhos: ReadonlyMap<string, TamanhoDaDemanda>, demandaId: string): TamanhoDaDemanda =>
  encontrado(
    tamanhos.get(demandaId),
    `a demanda ${demandaId} não tem tamanho lido`,
    "leia o tamanho das demandas pedidas",
  );

/** Todos os tickets concluídos como amostras de Etapa; o que não tem duração positiva e conhecida fica de fora. */
export function lerAmostrasDeEtapas(banco: DatabaseSync): AmostraDeEtapa[] {
  const concluidos = ticketsConcluidos(banco);
  const demandaIds = [...new Set(concluidos.map((ticket) => ticket.demanda_id))];
  const pedidos = pedidosRecebidosEmLote(banco, demandaIds);
  const tamanhos = tamanhosDasDemandas(banco, demandaIds);
  const inicioDaPrimeiraTentativa = new Map<string, string>();
  for (const { ticket, inicio } of lerTentativasDasDemandas(banco, demandaIds)) {
    if (!inicioDaPrimeiraTentativa.has(ticket.toString())) inicioDaPrimeiraTentativa.set(ticket.toString(), inicio);
  }
  return concluidos.flatMap((ticket) => {
    const instantesDePronto = [ticket.criado_em, ticket.dependencias_concluidas_em].filter(
      (instante) => instante !== null,
    );
    const prontoEmMs = Math.max(...instantesDePronto.map((instante) => Date.parse(instante)));
    const entradaMs = Number.isFinite(prontoEmMs)
      ? prontoEmMs
      : Date.parse(
          inicioDaPrimeiraTentativa.get(Endereco.doTicket(ticket.demanda_id, ticket.ticket_id).toString()) ?? "",
        );
    const concluidaEmMs = Date.parse(ticket.concluido_em);
    if (!(concluidaEmMs > entradaMs)) return [];
    const pedido = encontrado(
      pedidos.get(ticket.demanda_id),
      `a demanda ${ticket.demanda_id} não tem pedido`,
      "confira o pedido da demanda",
    );
    return [
      {
        etapa: EtapaTicket.parse(ticket.etapa),
        projeto: pedido.projeto,
        duracaoMs: concluidaEmMs - entradaMs,
        concluidaEmMs,
        tamanho: tamanhoDoTicket(tamanhoDaDemanda(tamanhos, ticket.demanda_id), ticket.rodada_id),
      },
    ];
  });
}

/** As demandas que ainda não terminaram, com o tamanho de cada uma e as predecessoras que ainda a bloqueiam. */
export function lerDemandasEmAndamento(
  banco: DatabaseSync,
  predecessorasPendentes: PredecessorasPendentes,
): DemandaEmAndamento[] {
  const resumos = listarResumosDasDemandas(banco, { soNaoTerminadas: true });
  const demandaIds = resumos.map(({ demanda }) => demanda.id);
  const tamanhos = tamanhosDasDemandas(banco, demandaIds);
  const pendentes = predecessorasPendentes(demandaIds);
  return resumos.map((resumo) => ({
    resumo,
    tamanho: tamanhoDaDemanda(tamanhos, resumo.demanda.id),
    predecessorasPendentes: pendentes.get(resumo.demanda.id) ?? [],
  }));
}

const mediaDe = (valores: readonly number[]): number =>
  valores.reduce((total, valor) => total + valor, 0) / valores.length;

/** A espera média, em milissegundos, de cada gate do Auditor que já decidiu algum ticket; o gate sem Decisão não tem. */
export function lerEsperaMediaDosGates(banco: DatabaseSync): Map<NomeGate, number> {
  const ticketsConcluidosDeGateHumano = ticketsConcluidos(banco).flatMap(({ demanda_id, ticket_id, etapa }) => {
    const gate = GATE_HUMANO_DA_ETAPA.get(etapa);
    return gate === undefined
      ? []
      : [{ demanda_id, ticket: Endereco.doTicket(demanda_id, ticket_id).toString(), gate }];
  });
  const gateDoTicket = new Map(ticketsConcluidosDeGateHumano.map(({ ticket, gate }) => [ticket, gate]));
  const demandaIds = [...new Set(ticketsConcluidosDeGateHumano.map(({ demanda_id }) => demanda_id))];
  const tentativasDoTicket = Map.groupBy(lerTentativasDasDemandas(banco, demandaIds), ({ ticket }) =>
    ticket.toString(),
  );
  const esperas = decisoesEmLote(banco, { demandas: demandaIds }).flatMap(({ demanda_id, ticket_id, em }) => {
    const ticket = Endereco.doTicket(demanda_id, ticket_id).toString();
    const gate = gateDoTicket.get(ticket);
    const decididaEmMs = Date.parse(em);
    const fimsAnterioresMs = (tentativasDoTicket.get(ticket) ?? [])
      .map(({ fim }) => Date.parse(fim ?? ""))
      .filter((fimMs) => fimMs <= decididaEmMs);
    return gate === undefined || fimsAnterioresMs.length === 0
      ? []
      : [{ gate, esperaMs: decididaEmMs - Math.max(...fimsAnterioresMs) }];
  });
  return new Map(
    [...Map.groupBy(esperas, ({ gate }) => gate)].map(([gate, doGate]) => [
      gate,
      mediaDe(doGate.map(({ esperaMs }) => esperaMs)),
    ]),
  );
}
