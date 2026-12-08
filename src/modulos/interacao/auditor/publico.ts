/** A API do subdomínio Auditor: os eventos da interação do Auditor com o chat e a gravação e leitura deles. */
export {
  classificarRespostaAPergunta,
  type EventoDeInteracao,
  type EventoDeMensagemLivre,
  type EventoDeRespostaAPergunta,
  type TipoDeResposta,
} from "./nucleo/interacao_do_auditor.ts";
export {
  gravarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeInteracao,
} from "./armazenamento/eventos_de_interacao.ts";
