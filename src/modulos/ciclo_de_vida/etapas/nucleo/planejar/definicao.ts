import { type DefinicaoDaEtapa, evidenciaExigida, EXTENSOES_DO_AGENTE } from "../definicao/definicao_da_etapa.ts";
import { FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES } from "../../../../sessoes/publico.ts";

export const DEFINICAO_DO_PLANEJAR = {
  nome: "planejar",
  objetivo: "Dividir a demanda em rodadas e tickets que cubram todos os critérios de aceite.",
  escopo: "demanda",
  fase: "planejamento",
  executor: "agente_autonomo",
  evidencias: [evidenciaExigida("planejar", "plano", "agente")],
  verificacoes: [],
  metricas: ["uso", "conformidade_com_o_plano"],
  capacidades: {
    skills: ["artefato-plano"],
    extensoes: EXTENSOES_DO_AGENTE,
    ferramentas: FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES,
  },
  exibicao: {
    rotulo: "Planejamento",
    acao: "Planejar",
    tituloPadrao: "Planejar a demanda",
    nasMetricas: { titulo: "Planejar", modo: "Gerenciado" },
    comoEstado: {
      rotulo: "Planejamento",
      tom: "rodando",
      colunaNoInicio: "Planejamento",
      colunaNoProjeto: "Planejamento",
    },
  },
  instrucao: new URL("planejar.md", import.meta.url),
  gate: {
    nome: "gate_planejamento",
    rotulo: "aprovação do planejamento",
    decisor: "auditor",
    esperaEmEstadoProprio: true,
    reprovadoVaiPara: "planejar",
  },
  papel: "planeja_a_demanda",
  devolveAoAgente: true,
} as const satisfies DefinicaoDaEtapa;
