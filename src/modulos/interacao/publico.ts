/** A fachada do domínio Interação: os eventos que medem como o Auditor responde às perguntas e conversa com os agentes. */
export {
  classificarRespostaAPergunta,
  type EventoDeInteracao,
  type EventoDeMensagemLivre,
  type EventoDeRespostaAPergunta,
  gravarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeInteracao,
  type TipoDeResposta,
} from "./auditor/publico.ts";
