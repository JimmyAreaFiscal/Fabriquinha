import { consultarMetricasDasDemandas, consultarMetricasDosMeses } from "./consulta_metricas.ts";
import { FiltroDeMetricas, InteracaoDoAuditor, MetricasDasDemandas, MetricasDosMeses } from "../contrato/metricas.ts";
import type { Rota } from "../rotas.ts";
import { consultarUsoDaFabriquinha } from "./uso_da_fabriquinha.ts";

const filtro = (query: URLSearchParams) => FiltroDeMetricas.parse(Object.fromEntries(query));

export const ROTAS_DAS_METRICAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/metricas",
    operacao: { nome: "metricas ver", descricao: "Métricas do SDLC mês a mês", consulta: FiltroDeMetricas },
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarMetricasDosMeses(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: MetricasDosMeses,
  },
  {
    metodo: "GET",
    caminho: "/api/metricas/demandas",
    operacao: { nome: "metricas demandas", descricao: "Métricas de cada demanda", consulta: FiltroDeMetricas },
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarMetricasDasDemandas(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: MetricasDasDemandas,
  },
  {
    metodo: "GET",
    caminho: "/api/metricas/interacao-do-auditor",
    operacao: { nome: "metricas uso", descricao: "Como o Auditor usa a Fabriquinha", consulta: FiltroDeMetricas },
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarUsoDaFabriquinha(banco, cicloDeVida, demandas, filtro(query), relogio),
    resposta: InteracaoDoAuditor,
  },
];
