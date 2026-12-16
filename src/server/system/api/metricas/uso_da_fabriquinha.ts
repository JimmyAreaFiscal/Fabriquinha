import type { DatabaseSync } from "node:sqlite";
import { type CicloDeVida, consultarInteracaoDoAuditor } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../modulos/demandas/publico.ts";
import { montarRepositorio } from "../../../../modulos/repositorio/publico.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";
import type { FiltroDeMetricas } from "../contrato/metricas.ts";
import { lerPedidosDasMetricas } from "../demandas/leituras/pedidos_das_metricas.ts";
import { lerFatosDeUso, usoDaEtapa } from "./metrica_de_uso.ts";

/**
 * A consulta da tela Uso da Fabriquinha: a interação do Auditor no período do `filtro` e, de cada Etapa do fluxo, quanto
 * ela custou e o que entregou, lado a lado com o que o Auditor abriu. O custo da Etapa vale no mesmo período em que a
 * interação foi medida, para os dois se compararem.
 */
export const consultarUsoDaFabriquinha = (
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  filtro: FiltroDeMetricas,
  relogio: Relogio,
) =>
  lerEmSnapshot(banco, () => {
    const { artefatosPorEtapa, ...interacao } = consultarInteracaoDoAuditor(banco, cicloDeVida, filtro, relogio);
    const origemDasMetricas = {
      banco,
      cicloDeVida,
      repositorio: montarRepositorio({ banco }),
      pedidos: lerPedidosDasMetricas(banco, cicloDeVida, gestaoDeDemandas),
    };
    const usoDaEtapaNoPeriodoMedido = usoDaEtapa(
      lerFatosDeUso(
        banco,
        cicloDeVida.metricas(origemDasMetricas, { ...interacao.periodoMedido, projeto: filtro.projeto }),
      ),
      cicloDeVida.etapas().porEtapa,
    );
    return {
      ...interacao,
      fluxo: artefatosPorEtapa.map(({ etapa, artefatos }) => {
        const usoDaEtapaDoFluxo = usoDaEtapaNoPeriodoMedido(etapa);
        return {
          etapa,
          execucoes: usoDaEtapaDoFluxo.execucoes,
          sessoesExternas: usoDaEtapaDoFluxo.custoExterno.sessoes,
          custo: usoDaEtapaDoFluxo.custo,
          artefatos,
        };
      }),
    };
  });
