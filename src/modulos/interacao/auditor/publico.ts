/** A API do subdomínio Auditor: os eventos da interação do Auditor com o chat e com os artefatos, e a gravação e leitura deles. */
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
  gravarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeArtefato,
  lerEventosDeInteracao,
} from "./armazenamento/eventos_de_interacao.ts";
