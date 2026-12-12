/** A API do subdomínio Auditor: os eventos da interação do Auditor com o chat, os artefatos e as telas da web, e a gravação e leitura deles. */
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
  gravarEventoDeInteracao,
  inicioDaMedicao,
  lerEventosDeArtefato,
  lerEventosDeInteracao,
  lerEventosDeVisita,
} from "./armazenamento/eventos_de_interacao.ts";
