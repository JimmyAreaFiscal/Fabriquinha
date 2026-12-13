import { juntarSecoes } from "../prompt/secoes_do_prompt.ts";
import { secaoDoDesenhoAprovado, secaoDoPlanoDaDemanda, secaoDoPlanoDaRodada } from "../prompt/secoes_do_plano.ts";
import { type ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";

/** O plano da rodada do ticket (da demanda inteira quando ele não tem rodada) e o desenho aprovado; o resolver_conflito os herda. */
export const secaoDoPromptDoImplementar = (contexto: ContextoDoPrompt): string =>
  juntarSecoes([
    contexto.ticket.rodada_id === undefined ? secaoDoPlanoDaDemanda(contexto) : secaoDoPlanoDaRodada(contexto),
    secaoDoDesenhoAprovado(contexto),
  ]);
