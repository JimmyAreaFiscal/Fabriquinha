import type { EventoDeVisitaMedido } from "./medicao.ts";

type TipoDeElemento = Extract<EventoDeVisitaMedido, { tipo: "clique_na_visita" }>["elemento"];

interface ElementoClicavel {
  matches(seletor: string): boolean;
}

interface AlvoDoClique {
  closest(seletor: string): ElementoClicavel | null;
}

/** Onde a visita acontece: a página do roteador (ou o visualizador) e o projeto ou a demanda que a URL traz. */
interface PaginaVisitada {
  pagina: string;
  projeto?: string;
  demanda?: string;
}

interface Ambiente {
  janela: Pick<Window, "addEventListener" | "innerHeight" | "scrollY">;
  documento: { documentElement: Pick<HTMLElement, "scrollHeight"> };
  medir: (evento: EventoDeVisitaMedido) => void;
  gerarIdDaVisita: () => string;
}

interface VisitaAberta {
  contexto: { visita: string; projeto?: string; demanda?: string };
  fimMarcado: boolean;
}

const SELETOR_DE_ELEMENTO_INTERATIVO = "button, a, [role=tab]";

const SELETORES_POR_TIPO_DE_ELEMENTO: readonly (readonly [TipoDeElemento, string])[] = [
  ["aba", "[role=tab], .abas a"],
  ["chip", ".dm-chip"],
  ["link", "a"],
];

/** Um id aleatório por visita; `getRandomValues` existe também fora de contexto seguro, onde `randomUUID` não existe. */
export function gerarIdDaVisita(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(8)), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function tipoDoElementoInterativoClicado(alvo: EventTarget | null): TipoDeElemento | undefined {
  if (alvo === null || !("closest" in alvo)) return undefined;
  const elemento = (alvo as AlvoDoClique).closest(SELETOR_DE_ELEMENTO_INTERATIVO);
  if (elemento === null) return undefined;
  return SELETORES_POR_TIPO_DE_ELEMENTO.find(([, seletor]) => elemento.matches(seletor))?.[0] ?? "botao";
}

/**
 * Mede por visita a página desenhada, os cliques em botão, link, chip e aba, e se ela foi rolada até o fim (ou coube
 * inteira na janela). Devolve a função que abre a visita: o `app.ts` a chama a cada página desenhada, na carga, na troca
 * pela History API e no voltar e avançar. Nenhum tempo é medido, nem o texto do elemento clicado.
 * Roda no navegador: o `medir` não lança, então medir nunca atrapalha a navegação.
 */
export function iniciarVisitas({
  janela,
  documento,
  medir,
  gerarIdDaVisita: gerarId,
}: Ambiente): (pagina: PaginaVisitada, desenhada: Promise<unknown>) => void {
  let visitaAtual: VisitaAberta | undefined;

  function marcarFimSeChegou(visita: VisitaAberta): void {
    const chegouAoFim = janela.scrollY + janela.innerHeight >= documento.documentElement.scrollHeight - 1;
    if (visitaAtual !== visita || visita.fimMarcado || !chegouAoFim) return;
    visita.fimMarcado = true;
    medir({ tipo: "fim_da_visita", ...visita.contexto });
  }

  janela.addEventListener(
    "click",
    (evento) => {
      const elemento = tipoDoElementoInterativoClicado(evento.target);
      if (visitaAtual && elemento) medir({ tipo: "clique_na_visita", elemento, ...visitaAtual.contexto });
    },
    true,
  );
  janela.addEventListener(
    "scroll",
    () => {
      if (visitaAtual) marcarFimSeChegou(visitaAtual);
    },
    { passive: true },
  );

  return ({ pagina, projeto, demanda }, desenhada) => {
    const visita: VisitaAberta = { contexto: { visita: gerarId(), projeto, demanda }, fimMarcado: false };
    visitaAtual = visita;
    medir({ tipo: "visita_de_tela", pagina, ...visita.contexto });
    const aoTerminarDeDesenhar = (): void => {
      marcarFimSeChegou(visita);
    };
    desenhada.then(aoTerminarDeDesenhar, aoTerminarDeDesenhar);
  };
}
