import type { PedidoDasMetricas } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { instanteMesesAntes } from "../../../../../shared/nucleo/relogio.ts";
import type { BoardDeDemandas } from "../../contrato/demanda.ts";

interface DemandaComCusto {
  id: string;
  projeto: string;
}

export function custosDasDemandas(
  demandas: readonly DemandaComCusto[],
  pedidos: readonly PedidoDasMetricas[],
  custosConhecidos: ReadonlyMap<string, number>,
  instante: string,
): Map<string, BoardDeDemandas["demandas"][number]["custo"]> {
  const inicioDaJanela = instanteMesesAntes(instante, 12);
  const custosConcluidosPorProjeto = new Map<string, number[]>();

  for (const pedido of pedidos) {
    if (
      (pedido.estado !== "concluida" && pedido.estado !== "arquivada") ||
      pedido.concluidaEm === null ||
      pedido.concluidaEm < inicioDaJanela ||
      pedido.concluidaEm > instante
    ) {
      continue;
    }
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
