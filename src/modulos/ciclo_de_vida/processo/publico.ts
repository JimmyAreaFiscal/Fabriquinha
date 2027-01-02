export {
  CICLO_DA_DEMANDA,
  CICLO_DA_RODADA,
  CICLO_DO_TICKET,
  EstadoDemanda,
  estadoDaDemandaNaEtapa,
  estadoDaRodadaNaEtapa,
  EstadoRodada,
  EstadoTicket,
  etapaDoEstado,
  etapaSeguinte,
  gateQueEsperaGenteNaRodada,
  PRIMEIRA_ETAPA_DA_DEMANDA,
  PRIMEIRA_ETAPA_DA_RODADA,
} from "./nucleo/ciclos/ciclos.ts";
export {
  comReaberturaDoAuditor,
  comTentativaAberta,
  comTentativaEncerrada,
  type CondicaoDeRetomada,
  type ContextoDaRetomada,
  desdeAReabertura,
  montarRetornoAoAgente,
  motivoDaFalhaDoTicket,
  POLITICA_DE_TENTATIVAS,
  type RetornoAoAgente,
  retomadaPrevista,
  type RetomadaPrevista,
  retornoAoAgenteDoTicket,
  Tentativa,
  tentativaAnteriorEmMemoria,
  tentativasDoTicket,
} from "./nucleo/tentativa.ts";
export { tempoDoProcesso, type TempoDoProcesso } from "./nucleo/tempo_do_processo.ts";
export { ProgressoEncerramento } from "./nucleo/progresso_do_encerramento.ts";
export { Decisao, EntradaDoGate, type EntradaReprovada } from "./nucleo/gate.ts";
export {
  AgregadoDemanda,
  Demanda,
  prDaDemanda,
  ProblemaDaDemanda,
  type PullRequestDoEspaco,
  type ResumoDaDemanda,
  RodadaDemanda,
  TicketDemanda,
  TipoDemanda,
} from "./nucleo/agregado/agregado_demanda.ts";
export {
  ancoraNaDemanda,
  ancoraNaRodada,
  Gate,
  MOTIVO_APROVACAO_AUTOMATICA_PR,
} from "./nucleo/agregado/gate_da_demanda.ts";
export { materializar } from "./nucleo/agregado/materializacao_do_plano.ts";
export {
  type AcaoEsperada,
  faseDaEtapa,
  type FasePendencia,
  type Pendencia,
  pendenciasDoProcesso,
  type TipoPendencia,
  type TrabalhoVivo,
} from "./nucleo/agregado/pendencia.ts";
export {
  type ContextoDemanda,
  exigirDemandaEmAndamento,
  exigirSemFalha,
  exigirSemPendencias,
  materializarPlano,
  mudarTicket,
  planoSubmetido,
  reabrirTicket,
  tentativasAposSair,
  ticketDaDemanda,
} from "./nucleo/transicoes/transicoes_demanda.ts";
export {
  montarMotivoFalhaDaTerceiraReprovacao,
  REPROVACOES_ATE_O_AUDITOR,
  rodadasComEstadoMudado,
} from "./nucleo/transicoes/transicoes_rodada.ts";
export {
  LIMITE_DE_REABERTURAS_AUTOMATICAS,
  podeTentarEncerramento,
  reaberturasAutomaticasSeguidas,
} from "./nucleo/transicoes/transicoes_encerramento.ts";
export {
  abrirTentativaDoTicket,
  aprovarPRIntegradoDaRodada,
  concluirEncerramentoDaDemanda,
  concluirResolucaoDoConflito,
  concluirSessaoDeAjustes,
  concluirTicketDeImplementacao,
  conferirPRDaRodada,
  decidirGateNaDemanda,
  devolverTicketAoAgente,
  ensaiarConclusaoDaSessaoDeAjustes,
  falharTicketEmExecucao,
  registrarBaseAtualizadaDoEncerramento,
  registrarConflitoDoEncerramento,
  registrarEsperaDoAvalDoAuditor,
  registrarEsperaDoAvalNaRodada,
  registrarCorrecoesDaRodada,
  registrarFalhaDoEncerramento,
  registrarFalhaDoTicket,
  registrarIntegracaoFinal,
  registrarPartidaDaDemanda,
  registrarPRDaRodada,
  registrarTentativaDoEncerramento,
  reservarTicketSelecionado,
  retomarEncerramentoAnteriorDaDemanda,
  retomarFalhaDeInfraestruturaDoTicket,
  solicitarIntegracaoFinal,
} from "./aplicacao/transicoes/transicoes_pedidas.ts";
export { submeterEvidencia } from "./aplicacao/submissao_de_evidencia.ts";
export { iniciarRevisaoIntegral } from "./aplicacao/transicoes/revisao_integral.ts";
export { visaoDaDemanda } from "./aplicacao/visao_da_demanda.ts";
export {
  arquivar,
  arquivarConcluidas,
  comCampoInvalidoComoErroDeRegra,
  comInstrucaoParaComentarioSemMudanca,
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  descartarRespostaReprovada,
  devolverRodadaPelaRespostaReprovada,
  pedirReescritaDaResposta,
  criarProcessoDoPedido,
  declararUso,
  type EntradaEvidencia,
  levarAoGateDaDemanda,
  reabrir,
  registrarProblemaDaDemanda,
  submeterEvidenciaDaEntradaExterna,
} from "./aplicacao/gestao_do_processo.ts";
export { cancelarProcessosEmCascata } from "./aplicacao/transicoes/cancelamento_em_cascata.ts";
export { arquivarDemanda, cancelarDemanda } from "./nucleo/transicoes/cancelamento_demanda.ts";
export { ComentarioDoPR, lerComentariosDoPR, gravarComentarioDoPR } from "./armazenamento/comentarios_do_pr.ts";
export {
  andamentoDasDemandasEmLote,
  apagarDesenvolvimentoDasDemandas,
  carregarDemanda,
  demandasNosEstados,
  gravarDemandaNova,
  listarResumosDasDemandas,
  resumosDasDemandas,
  situacaoDasDemandas,
} from "./armazenamento/agregado_da_demanda.ts";
export { problemasEmLote } from "./armazenamento/problemas_da_demanda.ts";
export {
  ligarLeituraDosPedidosRecebidos,
  type PedidoRecebido,
  pedidosRecebidosEmLote,
} from "./armazenamento/pedidos_recebidos.ts";
export {
  decisoesEmLote,
  demandasComDecisaoAprovadaDoGate,
  lerTentativasDasDemandas,
  tentativasReprovadasEmLote,
} from "./armazenamento/estado_do_processo.ts";
export {
  CorrecaoDoPlano,
  correcaoDasRodadasNovas,
  correcaoDosTicketsDaRodada,
  lerPlanoGravado,
  materializarVersaoDoPlano,
  OrigemDaVersao,
  Plano,
  validarPlanoDaDemanda,
} from "./nucleo/plano.ts";
export { criarTicket, estaOcupado, ticketAtualDaEtapa } from "./nucleo/item_de_trabalho.ts";
export {
  apagarItensDasDemandas,
  apagarItensQueSumiram,
  carregarItensDoPlanejamento,
  carregarResumoDosItensDoPlanejamento,
  gravarItensNovosEMudados,
  planosDasDemandas,
  type ResumoDoTicket,
  type TamanhoDaDemanda,
  tamanhosDasDemandas,
  ticketsConcluidos,
  ticketsDasDemandas,
  ticketsEmExecucaoDasEtapas,
} from "./armazenamento/itens_do_planejamento.ts";
export {
  donoDoTicket,
  donosDosTickets,
  listarSessoesDosTickets,
  metricasDosTickets,
  type ResumoDaSessaoDoTicket,
  type TicketDaSessao,
  ticketDoDono,
  type UsoDosTickets,
} from "./aplicacao/sessoes_dos_tickets.ts";
