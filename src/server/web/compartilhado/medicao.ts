/**
 * Qual artefato foi aberto ou chegou ao fim, como `POST /api/interacao/eventos` o recebe.
 * @testes os consumidores entram nos tickets seguintes
 */
export interface EventoDeArtefatoMedido {
  tipo: "abertura_de_artefato" | "fim_de_artefato";
  demanda: string;
  tipoDeArtefato: string;
  ticket?: string;
  rodada?: string;
  anexo?: string;
  classe: "html" | "video" | "texto" | "imagem" | "dados" | "pr";
}

/** O aviso que o HTML medido dá ao `parent` quando a rolagem chega ao fim; o servidor injeta o mesmo texto no script. */
export const MARCA_DO_FIM_DA_ROLAGEM = "fabriquinha:fim-da-rolagem";

/**
 * Onde o servidor grava os eventos de artefato.
 * @testes o teste confere o endereço; os consumidores entram nos tickets seguintes
 */
export const ENDERECO_DOS_EVENTOS = "/api/interacao/eventos";

/**
 * A visita à página, o clique num elemento interativo dela e o fim da visita, como `POST /api/interacao/eventos` os
 * recebe. O clique guarda só o tipo do elemento, nunca o texto.
 */
export type EventoDeVisitaMedido = { visita: string; projeto?: string; demanda?: string } & (
  | { tipo: "visita_de_tela"; pagina: string }
  | { tipo: "clique_na_visita"; elemento: "botao" | "link" | "chip" | "aba" }
  | { tipo: "fim_da_visita" }
);

function enviar(evento: EventoDeArtefatoMedido | EventoDeVisitaMedido, navegador: Pick<Navigator, "sendBeacon">): void {
  try {
    navegador.sendBeacon(ENDERECO_DOS_EVENTOS, new Blob([JSON.stringify(evento)], { type: "application/json" }));
  } catch {
    return;
  }
}

/**
 * Manda o evento ao servidor sem esperar e sem lançar: medir não pode impedir o artefato de abrir, nem mostrar erro. O
 * `sendBeacon` sobrevive ao fechamento da aba, que é como o Auditor deixa o visualizador.
 * Roda no navegador: módulo puro, sem imports.
 * @testes os consumidores entram nos tickets seguintes
 */
export function medirArtefato(
  evento: EventoDeArtefatoMedido,
  navegador: Pick<Navigator, "sendBeacon"> = navigator,
): void {
  enviar(evento, navegador);
}

/** Manda o evento de visita como `medirArtefato` manda o de artefato: sem esperar e sem lançar. */
export function medirVisita(evento: EventoDeVisitaMedido, navegador: Pick<Navigator, "sendBeacon"> = navigator): void {
  enviar(evento, navegador);
}
