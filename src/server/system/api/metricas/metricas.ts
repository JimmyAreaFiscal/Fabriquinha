import { consultarMetricasDasDemandas, consultarMetricasDosMeses } from "./consulta_metricas.ts";
import { FiltroDeMetricas, InteracaoDoAuditor, MetricasDasDemandas, MetricasDosMeses } from "../contrato/metricas.ts";
import type { Rota } from "../rotas.ts";
import { consultarUsoDaFabriquinha } from "./uso_da_fabriquinha.ts";

const filtro = (query: URLSearchParams) => FiltroDeMetricas.parse(Object.fromEntries(query));

export const ROTAS_DAS_METRICAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/metricas",
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarMetricasDosMeses(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: MetricasDosMeses,
  },
  {
    metodo: "GET",
    caminho: "/api/metricas/demandas",
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarMetricasDasDemandas(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: MetricasDasDemandas,
  },
  {
    metodo: "GET",
    caminho: "/api/metricas/interacao-do-auditor",
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarUsoDaFabriquinha(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: InteracaoDoAuditor,
  },
];
