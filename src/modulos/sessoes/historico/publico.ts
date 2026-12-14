/** A API do subdomínio Histórico: a conversa guardada de uma sessão, as perguntas respondidas, o texto e os passos de cada mensagem. */
export {
  type Mensagem,
  type PassoDaConversa,
  passosDaConversa,
  perguntasRespondidasNaConversa,
  texto,
} from "./nucleo/conversa.ts";
export { lerConversaDoArquivo } from "./infra/arquivo_da_conversa.ts";
