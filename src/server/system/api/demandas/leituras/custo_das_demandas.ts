import type { PedidoDasMetricas, ResumoDoTicket } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { instanteMesesAntes } from "../../../../../shared/nucleo/relogio.ts";
import type { BoardDeDemandas } from "../../contrato/demanda.ts";

interface DemandaComCusto {
  id: string;
  projeto: string;
}

export function conclusoesDasArquivadas(ticketsArquivados: readonly ResumoDoTicket[]): Map<string, string> {
  const conclusoesPorDemanda = new Map<string, string>();
  for (const ticket of ticketsArquivados) {
    if (ticket.estado !== "concluido") continue;
    const ultimaConclusao = conclusoesPorDemanda.get(ticket.demanda_id);
    if (ultimaConclusao === undefined || ticket.estado_alterado_em > ultimaConclusao) {
      conclusoesPorDemanda.set(ticket.demanda_id, ticket.estado_alterado_em);
    }
  }
  return conclusoesPorDemanda;
}

function dataDeConclusao(
  pedido: PedidoDasMetricas,
  conclusoesDasArquivadas: ReadonlyMap<string, string>,
): string | null {
  if (pedido.estado === "concluida") return pedido.concluidaEm ?? pedido.estadoAlteradoEm;
  if (pedido.estado === "arquivada") return pedido.concluidaEm ?? conclusoesDasArquivadas.get(pedido.id) ?? null;
  return null;
}

export function custosDasDemandas(
  demandas: readonly DemandaComCusto[],
  pedidos: readonly PedidoDasMetricas[],
  custosConhecidos: ReadonlyMap<string, number>,
  instante: string,
  conclusoesDasArquivadasPorDemanda: ReadonlyMap<string, string> = new Map(),
): Map<string, BoardDeDemandas["demandas"][number]["custo"]> {
  const inicioDaJanela = instanteMesesAntes(instante, 12);
  const custosConcluidosPorProjeto = new Map<string, number[]>();

  for (const pedido of pedidos) {
    const concluidaEm = dataDeConclusao(pedido, conclusoesDasArquivadasPorDemanda);
    if (concluidaEm === null || concluidaEm < inicioDaJanela || concluidaEm > instante) continue;
    const custos = custosConcluidosPorProjeto.get(pedido.projeto) ?? [];
    custos.push(custosConhecidos.get(pedido.id) ?? 0);
    custosConcluidosPorProjeto.set(pedido.projeto, custos);
  }

  const mediasPorProjeto = new Map(
    [...custosConcluidosPorProjeto].map(([projeto, custos]) => [
      projeto,
      custos.reduce((total, custo) => total + custo, 0) / custos.length,
    ]),
  );

  return new Map(
    demandas.map((demanda) => {
      const mediaDoProjeto = mediasPorProjeto.get(demanda.projeto);
      return [
        demanda.id,
        {
          conhecido: custosConhecidos.get(demanda.id) ?? 0,
          ...(mediaDoProjeto !== undefined && { media_do_projeto: mediaDoProjeto }),
        },
      ];
    }),
  );
}
