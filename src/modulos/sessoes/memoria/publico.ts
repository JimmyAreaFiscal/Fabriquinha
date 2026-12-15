export {
  ARQUIVO_DA_MEMORIA,
  type ArquivoAtualDaMemoria,
  nomeValidoDoArquivoDaMemoria,
  OrigemDaMemoria,
  type VersaoDaMemoria,
} from "./nucleo/memoria.ts";
export {
  aprenderNaMemoria,
  editarArquivoDaMemoria,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarMemoriaDaPersona,
  reverterArquivoDaMemoria,
} from "./aplicacao/memoria_da_persona.ts";
export { apagarFeedbackPendente, editarFeedbackPendente, registrarFeedbackDaPersona } from "./aplicacao/feedback.ts";
export { consolidarFatosDaMemoria } from "./aplicacao/consolidacao_da_memoria.ts";
export { lembrarFatos, refletirFato } from "./aplicacao/fatos_da_persona.ts";
export {
  arquivarFatoPeloUsuario,
  desfazerAprendizadoDaPersona,
  listarAprendizadosDaPersona,
} from "./aplicacao/aprendizados_da_persona.ts";
export { type FatoLembrado, NovoFato } from "./nucleo/fato.ts";
export { entregarMemoriaDaPersona } from "./aplicacao/entrega_da_memoria.ts";
export {
  listarEntradasDaPersona,
  listarReprocessamentosDaPersona,
  registrarEntradaDaMemoria,
} from "./aplicacao/registro_de_entradas.ts";
export { type ExecucaoDoReprocessamento, reprocessarMemoriasDaDemanda } from "./aplicacao/reprocessamento.ts";
