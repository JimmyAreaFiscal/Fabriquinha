/**
 * As páginas da web que contam como tela ou aba: as do roteador e o visualizador de artefatos.
 * @testes os consumidores entram nos tickets seguintes
 */
export const PAGINAS_VISITAVEIS = [
  "inicio",
  "mesa",
  "projeto",
  "heatmap",
  "sdlc",
  "demandas",
  "demanda",
  "metricas",
  "uso",
  "historico",
  "ambientes",
  "chat",
  "configuracao",
  "personas",
  "persona",
  "skills",
  "visualizador",
] as const;
/** @testes os consumidores entram nos tickets seguintes */
export type PaginaVisitavel = (typeof PAGINAS_VISITAVEIS)[number];

/**
 * O tipo do elemento interativo clicado; o texto do elemento nunca é guardado.
 * @testes os testes escolhem o tipo; os consumidores entram nos tickets seguintes
 */
export const TIPOS_DE_ELEMENTO_CLICADO = ["botao", "link", "chip", "aba"] as const;
type TipoDeElementoClicado = (typeof TIPOS_DE_ELEMENTO_CLICADO)[number];

/**
 * A qual visita o evento pertence, e onde e quando ele aconteceu: o projeto e a demanda existem só nas páginas de um
 * projeto ou de uma demanda; as páginas globais não têm nenhum dos dois.
 */
interface ContextoDaVisita {
  visita: string;
  projeto?: string;
  demanda?: string;
  instante: string;
}

/**
 * O Auditor chegou à página: carga inicial ou troca de página pela History API, inclusive voltar e avançar.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
interface EventoDeVisitaDeTela extends ContextoDaVisita {
  tipo: "visita_de_tela";
  pagina: PaginaVisitavel;
}

/**
 * O Auditor clicou num elemento interativo da visita.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
interface EventoDeCliqueNaVisita extends ContextoDaVisita {
  tipo: "clique_na_visita";
  elemento: TipoDeElementoClicado;
}

/**
 * A página da visita foi rolada até o fim, ou coube inteira na janela.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
interface EventoDeFimDaVisita extends ContextoDaVisita {
  tipo: "fim_da_visita";
}

export type EventoDeVisita = EventoDeVisitaDeTela | EventoDeCliqueNaVisita | EventoDeFimDaVisita;

/** As páginas que não são de um projeto nem de uma demanda. */
export const PAGINAS_GLOBAIS: readonly PaginaVisitavel[] = [
  "inicio",
  "mesa",
  "metricas",
  "uso",
  "historico",
  "ambientes",
  "configuracao",
];
const PAGINAS_DE_PROJETO: readonly PaginaVisitavel[] = ["heatmap", "sdlc", "demandas"];

/**
 * O que está errado na visita à página, ou `undefined` se ela vale: a página de demanda tem a demanda, as de projeto (heatmap,
 * sdlc e demandas) têm o projeto, e as globais não têm nenhum dos dois.
 * @testes os consumidores entram nos tickets seguintes
 */
export function problemaNaVisitaDeTela({
  pagina,
  projeto,
  demanda,
}: Pick<EventoDeVisitaDeTela, "pagina" | "projeto" | "demanda">): string | undefined {
  if (PAGINAS_GLOBAIS.includes(pagina) && (projeto !== undefined || demanda !== undefined))
    return "a página global não é de um projeto nem de uma demanda";
  if (pagina === "demanda" && demanda === undefined) return "a página de demanda precisa da demanda";
  if (PAGINAS_DE_PROJETO.includes(pagina) && projeto === undefined) return "a página de projeto precisa do projeto";
  return undefined;
}
