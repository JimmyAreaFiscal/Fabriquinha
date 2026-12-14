/**
 * O rosto ilustrado da persona como as telas o mostram: um `<img>` da rota `GET /api/personas/:id/rosto.svg`, no lugar
 * das iniciais, o mesmo na lista, no detalhe, no andamento da demanda e no SDLC.
 */
import { escapar } from "./render.ts";

type TamanhoDoRosto = "na-lista" | "no-detalhe" | "no-selo" | "na-etapa";

export function rostoDaPersona(id: number, nome: string, tamanho: TamanhoDoRosto): string {
  return `<img class="avatar-persona avatar-${tamanho}" src="/api/personas/${String(id)}/rosto.svg" alt="Rosto de ${escapar(nome)}">`;
}
