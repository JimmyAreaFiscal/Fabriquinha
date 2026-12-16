import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

/**
 * Como o Auditor respondeu a uma pergunta com opções: a recomendada, outra opção, texto livre (Other) ou sem recomendação a comparar.
 * @testes os testes escolhem o tipo esperado; os consumidores entram nos tickets seguintes
 */
export type TipoDeResposta = "recomendada" | "outra" | "texto_livre" | "sem_recomendacao";

/** Onde e quando o Auditor interagiu: a sessão da etapa que perguntou ou recebeu a mensagem, e o projeto e a demanda dela. */
interface ContextoDaInteracao {
  sessao: string;
  etapa: string;
  projeto: string;
  demanda: string;
  instante: string;
}

/**
 * A resposta do Auditor a uma pergunta com opções; `recomendada` é a opção que o agente marcou, ou `null` quando não marcou nenhuma.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
export interface EventoDeRespostaAPergunta extends ContextoDaInteracao {
  tipo: "resposta_a_pergunta";
  pergunta: string;
  recomendada: string | null;
  tipoDeResposta: TipoDeResposta;
}

/**
 * Uma mensagem livre digitada pelo Auditor no chat da sessão, que conta como ajuste na conversa.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
export interface EventoDeMensagemLivre extends ContextoDaInteracao {
  tipo: "mensagem_livre";
}

export type EventoDeInteracao = EventoDeRespostaAPergunta | EventoDeMensagemLivre;

/**
 * Classifica a resposta do Auditor. Sem recomendada, é `sem_recomendacao`; escolha fora das opções é `texto_livre`; e só
 * a recomendada sozinha é `recomendada`, na múltipla escolha também. Resposta cancelada não é resposta: recusa.
 * @testes os consumidores entram nos tickets seguintes
 */
export function classificarRespostaAPergunta({
  opcoes,
  recomendada,
  escolhidas,
}: {
  opcoes: readonly string[];
  recomendada: string | null;
  escolhidas: readonly string[];
}): TipoDeResposta {
  if (escolhidas.length === 0)
    throw new ErroDeRegra("não há escolha a classificar", "grave a resposta só quando o Auditor escolheu algo");
  if (recomendada === null) return "sem_recomendacao";
  if (escolhidas.some((escolhida) => !opcoes.includes(escolhida))) return "texto_livre";
  return escolhidas.length === 1 && escolhidas[0] === recomendada ? "recomendada" : "outra";
}

/** Quanto a parte é do total, em %; `null` quando não há total a comparar. */
export const percentualDaParteNoTotal = (parte: number, total: number): number | null =>
  total === 0 ? null : (100 * parte) / total;
