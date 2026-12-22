/**
 * As predecessoras de cada demanda com o estado do desenvolvimento delas, e a regra única de bloqueio: a demanda é
 * bloqueada pelas predecessoras que ainda não satisfazem a Dependência (concluída e arquivada satisfazem, D08), salvo
 * quando só resta uma e a revisão integral dela já foi aprovada. As
 * arestas vêm das Dependências de Demandas, e o estado, do Ciclo de Vida, cada um numa leitura em lote. O board, o
 * Início, a página da demanda, a do projeto e o chat mostram as mesmas.
 */
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import type {
  CatalogoDoCicloDeVida,
  CicloDeVida,
  EstadoDemanda,
} from "../../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../../modulos/demandas/publico.ts";

interface Predecessora {
  demanda_id: string;
  estado: EstadoDemanda;
}

interface PredecessoraLida extends Predecessora {
  revisaoIntegralAprovada: boolean;
}

/** As predecessoras diretas de cada demanda de `ids`, na ordem em que a dependência foi registrada, com o estado de cada uma. */
export function predecessorasDasDemandas(
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  ids: readonly string[],
): Map<string, PredecessoraLida[]> {
  const predecessorasDoPedido = new Map(ids.map((id): [string, readonly string[]] => [id, []]));
  for (const pedido of gestaoDeDemandas.pedidos({ ids })) predecessorasDoPedido.set(pedido.id, pedido.predecessoras);
  const estados = cicloDeVida.estados([...new Set([...predecessorasDoPedido.values()].flat())]);
  const { demanda } = cicloDeVida.etapas();
  const naoSatisfeitas = [...estados]
    .filter(([, { estado }]) => !demanda.satisfazDependencia(estado))
    .map(([id]) => id);
  const comRevisaoIntegralAprovada = new Set(
    cicloDeVida
      .andamentos({ demandas: naoSatisfeitas })
      .filter(({ decisoes, problemas }) => {
        const ultimoProblema = Math.max(0, ...problemas.map((problema) => problema.ticket_id));
        return decisoes.some(
          ({ gate, resultado, ticket_id }) =>
            gate === "gate_revisao_demanda" && resultado === "aprovado" && ticket_id >= ultimoProblema,
        );
      })
      .map((resumo) => resumo.demanda.id),
  );
  const comEstado = (demanda_id: string): PredecessoraLida => ({
    demanda_id,
    estado: encontrado(estados.get(demanda_id), `a demanda ${demanda_id} não foi lida`, "recarregue").estado,
    revisaoIntegralAprovada: comRevisaoIntegralAprovada.has(demanda_id),
  });
  return new Map([...predecessorasDoPedido].map(([id, predecessoras]) => [id, predecessoras.map(comEstado)]));
}

/** As predecessoras da demanda `id`, lidas em lote com as das outras. */
export const predecessorasDe = (
  predecessoras: ReadonlyMap<string, PredecessoraLida[]>,
  id: string,
): PredecessoraLida[] => encontrado(predecessoras.get(id), `a demanda ${id} não foi lida`, "recarregue");

/**
 * As predecessoras que bloqueiam a demanda, na ordem recebida: as não satisfeitas, exceto quando só uma delas resta e a
 * revisão integral dela foi aprovada, que libera a demanda.
 */
export function bloqueiosDaDemanda(
  { demanda }: CatalogoDoCicloDeVida,
  predecessoras: readonly PredecessoraLida[],
): Predecessora[] {
  const naoSatisfeitas = predecessoras.filter((p) => !demanda.satisfazDependencia(p.estado));
  if (naoSatisfeitas.length === 1 && naoSatisfeitas.every((p) => p.revisaoIntegralAprovada)) return [];
  return naoSatisfeitas.map(({ demanda_id, estado }) => ({ demanda_id, estado }));
}

/** Os ids das predecessoras que ainda não satisfazem a Dependência: as que esperam o merge do PR final, mesmo liberadas. */
export const predecessorasPorIntegrar = (
  { demanda }: CatalogoDoCicloDeVida,
  predecessoras: readonly Predecessora[],
): string[] => predecessoras.filter((p) => !demanda.satisfazDependencia(p.estado)).map((p) => p.demanda_id);
