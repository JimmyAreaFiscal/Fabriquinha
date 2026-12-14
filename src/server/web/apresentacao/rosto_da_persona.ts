/**
 * O rosto ilustrado da persona como as telas o mostram: um `<img>` da rota `GET /api/personas/:id/rosto.svg`, no lugar
 * das iniciais, o mesmo na lista, no detalhe, no andamento da demanda e no SDLC.
 */
import { escapar } from "./render.ts";

type TamanhoDoRosto = "na-lista" | "no-detalhe" | "no-selo" | "na-etapa";

let versaoDosRostos = "";

/** Depois de trocar um rosto, os `<img>` novos pedem a versão: o navegador reaproveita a imagem de mesma URL na página. */
export function usarVersaoDosRostos(versao: string): void {
  versaoDosRostos = versao;
}

export function rostoDaPersona(id: number, nome: string, tamanho: TamanhoDoRosto): string {
  const consultaDaVersao = versaoDosRostos ? `?v=${versaoDosRostos}` : "";
  return `<img class="avatar-persona avatar-${tamanho}" src="/api/personas/${String(id)}/rosto.svg${consultaDaVersao}" alt="Rosto de ${escapar(nome)}">`;
}
