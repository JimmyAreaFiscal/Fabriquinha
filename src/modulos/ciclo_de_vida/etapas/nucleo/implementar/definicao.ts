import {
  type DefinicaoDaEtapa,
  evidenciasDeVerificacao,
  EXTENSOES_DO_AGENTE,
  VERIFICACOES_DE_CODIGO,
} from "../definicao/definicao_da_etapa.ts";
import { FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES } from "../../../../sessoes/publico.ts";

export const DEFINICAO_DO_IMPLEMENTAR = {
  nome: "implementar",
  objetivo: "Implementar o ticket, com testes, até as verificações passarem.",
  escopo: "rodada",
  fase: "desenvolvimento",
  executor: "agente_autonomo",
  evidencias: evidenciasDeVerificacao("implementar"),
  verificacoes: VERIFICACOES_DE_CODIGO,
  metricas: ["uso", "alteracoes_posteriores"],
  capacidades: { skills: [], extensoes: EXTENSOES_DO_AGENTE, ferramentas: FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES },
  exibicao: {
    rotulo: "Implementação",
    acao: "Implementar",
    tituloPadrao: "Implementar",
    nasMetricas: { titulo: "Implementar", modo: "Gerenciado" },
    comoEstado: {
      rotulo: "Desenvolvimento",
      tom: "rodando",
      colunaNoInicio: "Desenvolvimento",
      colunaNoProjeto: "Desenvol\u00advimento",
    },
  },
  instrucao: new URL("implementar.md", import.meta.url),
  papel: "implementa_a_rodada",
  devolveAoAgente: true,
  recebeSoOObjetivoDaDemanda: true,
} as const satisfies DefinicaoDaEtapa;
