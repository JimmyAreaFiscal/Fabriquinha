/**
 * A API do subdomínio Memória: os arquivos de tema de cada persona, com o histórico de versões, a origem de cada mudança
 * e a reversão para uma versão anterior, e as entradas brutas, com o feedback do usuário à persona autora.
 */
export {
  type ArquivoAtualDaMemoria,
  nomeValidoDoArquivoDaMemoria,
  OrigemDaMemoria,
  type VersaoDaMemoria,
} from "./nucleo/memoria.ts";
export {
  apagarArquivoDaMemoria,
  criarArquivoDaMemoria,
  editarArquivoDaMemoria,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarMemoriaDaPersona,
  reverterArquivoDaMemoria,
} from "./aplicacao/memoria_da_persona.ts";
export { apagarFeedbackPendente, editarFeedbackPendente, registrarFeedbackDaPersona } from "./aplicacao/feedback.ts";
export { entregarMemoriaDaPersona } from "./aplicacao/entrega_da_memoria.ts";
export {
  listarEntradasDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
} from "./aplicacao/registro_de_entradas.ts";
export { type ExecucaoDoReprocessamento, reprocessarMemoriasDaDemanda } from "./aplicacao/reprocessamento.ts";
