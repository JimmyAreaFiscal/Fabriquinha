import type { RegrasDoDominio } from "../motor.ts";

export const ARQUIVO_DO_CATALOGO = "modulos/ciclo_de_vida/etapas/nucleo/catalogo.ts";
export const PASTAS_QUE_CITAM_NOME_DE_ETAPA = [
  "modulos/ciclo_de_vida/etapas/",
  "modulos/ciclo_de_vida/conducao/",
  "modulos/ciclo_de_vida/previsao/",
];
export const ARQUIVOS_QUE_CITAM_NOME_DE_ETAPA = ["modulos/demandas/projetos/nucleo/projeto.ts"];
export const ARQUIVO_QUE_SUBMETE_EVIDENCIA = "modulos/ciclo_de_vida/processo/aplicacao/submissao_de_evidencia.ts";
export const ARMAZENAMENTO_DE_EVIDENCIA = "armazenamento/evidencia_demanda.ts";
export const ENTRADAS_DO_ARMAZENAMENTO_DE_EVIDENCIA = [
  ARMAZENAMENTO_DE_EVIDENCIA,
  "ciclo_de_vida/evidencias/publico.ts",
  "ciclo_de_vida/publico.ts",
];
export const PASTA_DA_INTERFACE_DO_CICLO_DE_VIDA = "modulos/ciclo_de_vida/coordenacao/aplicacao/";

export const REGRAS_DO_CICLO_DE_VIDA: RegrasDoDominio = {
  dependeDe: ["sessoes", "repositorio", "ambiente"],
  subdominios: {
    etapas: [],
    planejamento: ["etapas"],
    skills: ["etapas"],
    processo: ["etapas", "planejamento", "evidencias"],
    evidencias: ["etapas", "planejamento"],
    verificacoes: ["etapas"],
    conducao: ["processo", "evidencias", "verificacoes", "etapas", "planejamento", "metricas_de_qualidade", "skills"],
    despacho: ["processo", "planejamento", "conducao", "etapas"],
    metricas_de_qualidade: ["etapas", "planejamento", "processo", "evidencias", "verificacoes"],
    previsao: ["etapas", "planejamento", "processo", "despacho"],
    coordenacao: [
      "etapas",
      "planejamento",
      "processo",
      "evidencias",
      "verificacoes",
      "conducao",
      "despacho",
      "metricas_de_qualidade",
      "previsao",
    ],
  },
  processoDoHost: {
    pastasLiberadas: [],
    importamChildProcess: [],
    chamadoresDiretos: ["modulos/ciclo_de_vida/verificacoes/infra/tipos_de_verificacao/sonar.ts"],
  },
};
