/** Caminhos do web (F7 §4.4): as páginas do cliente e o roteamento delas. O casamento de padrões é de `compartilhado`. */
import { casar, type Parametros } from "./compartilhado/caminhos.ts";

export type Pagina =
  | "inicio"
  | "mesa"
  | "projeto"
  | "heatmap"
  | "metricas"
  | "uso"
  | "historico"
  | "ambientes"
  | "personas"
  | "persona"
  | "chat"
  | "configuracao"
  | "sdlc"
  | "skills"
  | "demandas"
  | "demanda";

/**
 * As páginas do F7 §4.4. `/` e `/demandas` só redirecionam para `/home` (app.ts); `/projects` sem nome escolhe o
 * projeto (ticket 29).
 */
const PAGINAS: readonly (readonly [string, Pagina])[] = [
  ["/home", "inicio"],
  ["/mesa", "mesa"],
  ["/projects", "projeto"],
  ["/projects/:projeto", "projeto"],
  ["/projects/:projeto/heatmap", "heatmap"],
  ["/projects/:projeto/sdlc", "sdlc"],
  ["/projects/:projeto/demandas", "demandas"],
  ["/demandas/:demanda", "demanda"],
  ["/metrics", "metricas"],
  ["/uso", "uso"],
  ["/history", "historico"],
  ["/ambientes", "ambientes"],
  ["/personas", "personas"],
  ["/personas/:id", "persona"],
  ["/sessions/:sessao", "chat"],
  ["/config", "configuracao"],
  ["/skills", "skills"],
];

interface Rota {
  pagina: Pagina;
  params: Parametros;
}

/** A página do caminho, ou `undefined` se nenhuma casa. */
export function rotear(caminho: string): Rota | undefined {
  for (const [padrao, pagina] of PAGINAS) {
    const params = casar(padrao, caminho);
    if (params) return { pagina, params };
  }
  return undefined;
}
