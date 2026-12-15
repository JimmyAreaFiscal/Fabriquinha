import { type DefinicaoDaEtapa, evidenciaExigida, EXTENSOES_DO_AGENTE } from "../definicao/definicao_da_etapa.ts";
import { FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES } from "../../../../sessoes/publico.ts";

export const DEFINICAO_DO_REVISAR_RODADA = {
  nome: "revisar_rodada",
  objetivo: "Conferir se a rodada atende os critérios que cita, sem deixar a fitness quebrada.",
  escopo: "rodada",
  fase: "desenvolvimento",
  executor: "agente_autonomo",
  evidencias: [
    evidenciaExigida("revisar_rodada", "arquivos_alterados", "fabriquinha"),
    evidenciaExigida("revisar_rodada", "matriz_fitness", "fabriquinha", true, "todas_fitness_passam"),
    evidenciaExigida("revisar_rodada", "explicacao_fitness", "agente"),
    evidenciaExigida("revisar_rodada", "comprovacao_criterios", "agente", true, "criterios_rodada_atendidos"),
  ],
  verificacoes: ["fitness"],
  metricas: ["uso", "exigencias_de_alteracao", "bugs_nos_arquivos_revisados"],
  capacidades: {
    skills: ["artefato-explicacao-fitness", "artefato-comprovacao-criterios"],
    extensoes: EXTENSOES_DO_AGENTE,
    ferramentas: FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES,
  },
  exibicao: {
    rotulo: "Revisão da rodada",
    acao: "Revisar rodada",
    tituloPadrao: "Revisar a rodada",
    nasMetricas: { titulo: "Revisar rodada", modo: "Gerenciado" },
    comoEstado: { rotulo: "Revisão", tom: "rodando", colunaNoInicio: "Revisão da rodada", colunaNoProjeto: "Revisão" },
  },
  instrucao: new URL("revisar_rodada.md", import.meta.url),
  gate: {
    nome: "gate_revisao_rodada",
    rotulo: "revisão da rodada",
    decisor: "agente",
    esperaEmEstadoProprio: false,
    reprovadoVaiPara: "implementar",
  },
  papel: "revisa_a_rodada",
} as const satisfies DefinicaoDaEtapa;
