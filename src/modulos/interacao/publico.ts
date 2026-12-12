/** A fachada do domínio Interação: os eventos que medem como o Auditor responde às perguntas, conversa com os agentes e abre os artefatos. */
export {
  CLASSES_DE_ARTEFATO,
  classificarRespostaAPergunta,
  type EventoDeAberturaDeArtefato,
  type EventoDeArtefato,
  type EventoDeFimDeArtefato,
  type EventoDeInteracao,
  type EventoDeMensagemLivre,
  type EventoDeRespostaAPergunta,
  gravarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeArtefato,
  lerEventosDeInteracao,
  problemaNoEventoDeArtefato,
  TIPO_DE_ARTEFATO_PR,
  type TipoDeResposta,
} from "./auditor/publico.ts";
