/**
 * A consulta do board das demandas: as demandas fora das arquivadas e o trabalho global ativo, montados no contrato da
 * API (contrato/) a partir de um snapshot só, com as leituras em lote, sem uma consulta por demanda.
 */
import type { DatabaseSync } from "node:sqlite";
import { encontrado } from "../../../../../shared/nucleo/erros.ts";
import type { GestaoDeDemandas } from "../../../../../modulos/demandas/publico.ts";
import { montarRepositorio } from "../../../../../modulos/repositorio/publico.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { lerEmSnapshot } from "../../../../../shared/armazenamento/snapshot.ts";
import type { CicloDeVida, ResumoDaDemanda } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import type { BoardDeDemandas } from "../../contrato/demanda.ts";
import { sessoesDasDemandas, ticketsComPiAtivo } from "../../sessoes/historico_demanda.ts";
import { bloqueiosDaDemanda, predecessorasDasDemandas, predecessorasDe } from "./predecessoras.ts";
import { enderecosNaDemanda, prDoGateDaRodada } from "./demanda.ts";
import { pendenciasDasDemandas, situacoesDoBanco, type SituacaoDaSessao } from "./pendencias.ts";
import { lerPedidosDasMetricas } from "./pedidos_das_metricas.ts";
import { conclusoesDasArquivadas, custosDasDemandas } from "./custo_das_demandas.ts";
import { custosConhecidosDasDemandas } from "../../metricas/metricas_do_periodo.ts";

/** Os tickets `em_execucao` da demanda, com a rodada quando têm e `pi_ativo` quando é o pi que roda. */
const emExecucao = (ag: ResumoDaDemanda, comPiAtivo: ReadonlySet<string>): BoardDeDemandas["trabalho"] =>
  ag.tickets
    .filter((t) => t.estado === "em_execucao")
    .map((t) => {
      const ticketRef = enderecosNaDemanda(ag.demanda.id).ticket(t.ticket_id);
      return {
        ref: ticketRef,
        etapa: t.etapa,
        ...(t.rodada_id !== undefined && { rodada: enderecosNaDemanda(ag.demanda.id).rodada(t.rodada_id) }),
        ...(comPiAtivo.has(ticketRef) && { pi_ativo: true as const }),
      };
    });

/** Quantos tickets da demanda já foram executados (concluídos ou falhos) e quantos estão por fazer; os cancelados ficam fora. */
function contagemDosTickets(ag: ResumoDaDemanda): BoardDeDemandas["demandas"][number]["tickets"] {
  const executados = ag.tickets.filter((t) => t.estado === "concluido" || t.estado === "falhou").length;
  const porFazer = ag.tickets.filter((t) => t.estado === "aberto" || t.estado === "em_execucao").length;
  return { executados, por_fazer: porFazer };
}

/** O board: as demandas fora das arquivadas e, no total, o trabalho global ativo. */
export function consultarBoardDeDemandas(
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  relogio: Relogio,
  situacaoDa: SituacaoDaSessao = situacoesDoBanco(banco),
): BoardDeDemandas {
  return lerEmSnapshot(banco, () => {
    const agora = relogio.agora();
    const todas = cicloDeVida.andamentos();
    const pedidos = lerPedidosDasMetricas(banco, cicloDeVida, gestaoDeDemandas);
    const origemDasMetricas = {
      banco,
      cicloDeVida,
      repositorio: montarRepositorio({ banco }),
      pedidos,
    };
    const custos = custosDasDemandas(
      todas.map(({ demanda }) => ({ id: demanda.id, projeto: demanda.projeto })),
      pedidos,
      custosConhecidosDasDemandas(origemDasMetricas),
      agora,
      conclusoesDasArquivadas(
        cicloDeVida.andamentos({
          demandas: pedidos.filter((pedido) => pedido.estado === "arquivada").map((pedido) => pedido.id),
        }),
      ),
    );
    const comPiAtivo = ticketsComPiAtivo(banco);
    const { demanda: cicloDaDemanda } = cicloDeVida.etapas();
    const predecessoras = predecessorasDasDemandas(
      cicloDeVida,
      gestaoDeDemandas,
      todas.map((ag) => ag.demanda.id),
    );
    const emAndamento = todas.filter((ag) => !cicloDaDemanda.ehTerminal(ag.demanda.estado));
    const pendencias = pendenciasDasDemandas(
      cicloDeVida,
      gestaoDeDemandas,
      emAndamento,
      sessoesDasDemandas(banco, cicloDeVida, emAndamento, { escopo: "ativas" }),
      situacaoDa,
      agora,
    );
    return {
      demandas: todas.map((ag) => {
        const { id, projeto, titulo, estado } = ag.demanda;
        return {
          id,
          projeto,
          titulo,
          estado,
          terminal: cicloDaDemanda.ehTerminal(estado),
          rodadas: ag.rodadas.map((r) => {
            const pr = prDoGateDaRodada(cicloDeVida, ag, r.rodada_id);
            return { ref: enderecosNaDemanda(id).rodada(r.rodada_id), estado: r.estado, ...(pr && { pr }) };
          }),
          bloqueios: bloqueiosDaDemanda(cicloDeVida.etapas(), predecessorasDe(predecessoras, id)),
          pendencias: pendencias.filter((p) => p.demanda === id),
          tickets: contagemDosTickets(ag),
          custo: encontrado(
            custos.get(id),
            `a demanda ${id} não tem custo calculado`,
            "passe todas as demandas do board à leitura de custos",
          ),
        };
      }),
      trabalho: todas.flatMap((ag) => emExecucao(ag, comPiAtivo)),
    };
  });
}
