import { secao } from "../prompt/secoes_do_prompt.ts";
import { textoDoDesenhoAprovado } from "../prompt/secoes_do_plano.ts";
import { type ContextoDoPrompt } from "../prompt/contexto_do_prompt.ts";

/** Planejar: o desenho que o Auditor aprovou com a demanda e o HTML anexo; o plano parte dele. */
export function secaoDoPromptDoPlanejar(contexto: ContextoDoPrompt): string {
  return secao("Desenho aprovado", textoDoDesenhoAprovado(contexto, { comArquivosPrevistos: true }));
}
