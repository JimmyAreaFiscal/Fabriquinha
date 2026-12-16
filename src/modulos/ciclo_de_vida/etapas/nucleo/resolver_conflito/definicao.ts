import {
  type DefinicaoDaEtapa,
  evidenciasDeVerificacao,
  EXTENSOES_DO_AGENTE,
  VERIFICACOES_DE_CODIGO,
} from "../definicao/definicao_da_etapa.ts";
import { FERRAMENTAS_DO_AGENTE } from "../../../../sessoes/publico.ts";

export const DEFINICAO_DO_RESOLVER_CONFLITO = {
  nome: "resolver_conflito",
  objetivo: "Resolver o conflito de integração da demanda, com as mesmas verificações do Implementar.",
  escopo: "demanda",
  fase: "desenvolvimento",
  executor: "agente_autonomo",
  evidencias: evidenciasDeVerificacao("resolver_conflito"),
  verificacoes: VERIFICACOES_DE_CODIGO,
  metricas: ["uso"],
  capacidades: { skills: [], extensoes: EXTENSOES_DO_AGENTE, ferramentas: FERRAMENTAS_DO_AGENTE },
  exibicao: {
    rotulo: "Resolução de conflito",
    acao: "Resolver conflito",
    tituloPadrao: "Resolver o conflito",
    nasMetricas: { titulo: "Resolver conflito", modo: "Gerenciado" },
  },
  instrucao: new URL("resolver_conflito.md", import.meta.url),
  papel: "resolve_o_conflito_da_integracao",
  devolveAoAgente: true,
  recebeSoOObjetivoDaDemanda: true,
} as const satisfies DefinicaoDaEtapa;
