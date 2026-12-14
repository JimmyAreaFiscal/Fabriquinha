/**
 * A API de Métricas de Qualidade (MELHORIAS §11): calcula as métricas do processo a partir dos fatos, por Etapa, demanda,
 * projeto e período. Cada Métrica lê os fatos dela em lote, de Planejamento, Processo e Evidências e do Repositório, e os
 * pedidos chegam como dado de quem pede. Guarda só os eventos de como o Auditor responde, conversa, abre os artefatos e
 * usa as telas da web (`eventos_de_interacao` e `inicio_da_medicao`), e mede como ele age nos gates.
 */
export type { DefinicaoDaMetrica, PedidoDasMetricas, Recorte } from "./nucleo/metrica.ts";
export { Periodo } from "./nucleo/periodo.ts";
export { produtividadeDaRodada, type ProdutividadeRodada } from "./nucleo/produtividade_rodada.ts";
export {
  DEMANDA_DO_FATO,
  type ParteDoFato,
  type ValorDaMetrica,
  type ValoresPorParte,
} from "./aplicacao/calculo_de_metrica.ts";
export type { OrigemDosFatos } from "./aplicacao/leitura_dos_fatos.ts";
export { metricasDoCicloDeVida, type MetricasDoProcesso } from "./aplicacao/metricas_do_processo.ts";
export { metricasPorPersona, type MetricasDaPersona } from "./aplicacao/metricas/metrica_por_persona.ts";
export {
  CLASSES_DE_ARTEFATO,
  type EventoDeAberturaDeArtefato,
  type EventoDeArtefato,
  type EventoDeFimDeArtefato,
  problemaNoEventoDeArtefato,
  TIPO_DE_ARTEFATO_PR,
} from "./nucleo/abertura_de_artefato.ts";
export {
  classificarRespostaAPergunta,
  type EventoDeInteracao,
  type EventoDeMensagemLivre,
  type EventoDeRespostaAPergunta,
  type TipoDeResposta,
} from "./nucleo/interacao_do_auditor.ts";
export {
  type EventoDeVisita,
  type PaginaVisitavel,
  PAGINAS_VISITAVEIS,
  problemaNaVisitaDeTela,
  TIPOS_DE_ELEMENTO_CLICADO,
} from "./nucleo/visita_de_tela.ts";
export {
  registrarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeArtefato,
  lerEventosDeInteracao,
  lerEventosDeVisita,
} from "./armazenamento/eventos_de_interacao.ts";
export { consultarInteracaoDoAuditor } from "./aplicacao/interacao_do_auditor.ts";
