import type { PedidoDasMetricas, ResumoDaDemanda } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { instanteMesesAntes } from "../../../../../shared/nucleo/relogio.ts";
import type { BoardDeDemandas } from "../../contrato/demanda.ts";

interface DemandaComCusto {
  id: string;
  projeto: string;
}

/**
 * O instante do último ticket concluído de cada demanda arquivada: só a concluída é arquivada e o arquivamento não mexe
 * nos tickets, então esse é o instante em que ela foi concluída. A arquivada sem ticket concluído não aparece.
 */
export function conclusoesDasArquivadas(arquivadas: readonly ResumoDaDemanda[]): Map<string, string> {
  return new Map(
    arquivadas.flatMap(({ demanda, tickets }) => {
      const ultimaConclusao = tickets
        .filter((ticket) => ticket.estado === "concluido")
        .map((ticket) => ticket.estado_alterado_em)
        .sort()
        .at(-1);
      return ultimaConclusao === undefined ? [] : [[demanda.id, ultimaConclusao] as const];
    }),
  );
}

/**
 * A data de conclusão da demanda concluída é a gravada ou, na demanda nova, a última mudança de estado. A arquivada tem
 * a gravada ou a do último ticket concluído: a última mudança de estado dela é o arquivamento, não a conclusão.
 */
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
