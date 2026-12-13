import { MARCA_DO_FIM_DA_ROLAGEM } from "./compartilhado/medicao.ts";

/** O elemento do `index.html`, do tipo pedido; faltar é defeito do próprio cliente. */
export function elemento<T extends Element>(seletor: string, tipo: new () => T): T {
  const achado = document.querySelector(seletor);
  if (!(achado instanceof tipo)) throw new Error(`o index.html não tem ${seletor}`);
  return achado;
}

/** Mostra a mensagem no aviso abaixo da navegação, como o servidor a mandou; sem mensagem, esconde o aviso. */
export function avisar(mensagem?: string): void {
  const aviso = elemento("[data-aviso]", HTMLElement);
  aviso.textContent = mensagem ?? "";
  aviso.hidden = mensagem === undefined;
}

/** Erro de uma chamada à API, com o status e a mensagem do corpo `{ erro }` (F7 §4.2). */
export class ErroDaApi extends Error {
  override name = "ErroDaApi";
  readonly status: number;
  constructor(status: number, mensagem: string) {
    super(mensagem);
    this.status = status;
  }
}

/** O evento de uma ação do Auditor que deu certo: a navegação reconta quem aguarda na hora, sem esperar os 5 s. */
export const MUDOU = "fabriquinha:mudou";

/**
 * Chama a API e devolve o JSON (`undefined` no 204). Erro sai como `ErroDaApi`; o 401 também vira o aviso que manda
 * rodar `fabriquinha abrir`, porque nenhuma página funciona sem entrar. Com o `signal` da página em `init`, a chamada
 * é cancelada quando o Auditor sai dela. Uma mutação que deu certo dispara `MUDOU`.
 */
export async function api<T>(caminho: string, init?: RequestInit): Promise<T> {
  const resposta = await fetch(caminho, init);
  if (resposta.ok && (init?.method ?? "GET") !== "GET") dispatchEvent(new Event(MUDOU));
  if (resposta.status === 204) return undefined as T;
  const corpo = (await resposta.json()) as unknown;
  if (resposta.ok) return corpo as T;
  const mensagem = (corpo as { erro?: string }).erro ?? resposta.statusText;
  if (resposta.status === 401) avisar(mensagem);
  throw new ErroDaApi(resposta.status, mensagem);
}

/**
 * O erro no aviso, como o servidor o mandou. O 401 a `api` já avisou; o cancelamento é de uma página que o Auditor
 * deixou, e não é erro.
 */
export function mostrarErro(erro: unknown): void {
  if (erro instanceof ErroDaApi && erro.status === 401) return;
  if (erro instanceof DOMException && erro.name === "AbortError") return;
  avisar(erro instanceof Error ? erro.message : String(erro));
}

/**
 * Troca de aba dentro da caixa: ela fica fora do `main`, então o clique é tratado aqui, uma vez, no corpo dela. A aba
 * clicada fica selecionada e só o painel dela aparece.
 */
function ativarAbasDaCaixa(corpo: HTMLElement): void {
  corpo.addEventListener("click", (evento) => {
    const aba = evento.target instanceof Element ? evento.target.closest<HTMLElement>("[data-aba]") : null;
    const grupo = aba?.closest("[data-abas]");
    if (!aba || !grupo) return;
    for (const outra of grupo.querySelectorAll<HTMLElement>("[data-aba]")) {
      outra.setAttribute("aria-selected", String(outra === aba));
    }
    for (const painel of grupo.querySelectorAll<HTMLElement>("[data-painel]")) {
      painel.hidden = painel.dataset.painel !== aba.dataset.aba;
    }
  });
}

const abasAtivadas = new WeakSet<HTMLElement>();

interface ConteudoDaCaixa {
  titulo: string;
  /** Linha discreta ao lado do título (tipo, etapa, ticket). */
  meta?: string;
  /** HTML já escapado por quem chama. */
  corpo: string;
  /** Endereço para **abrir em nova aba**, quando o conteúdo é um arquivo. */
  aba?: string;
  /** Endereço para **baixar**. */
  baixar?: string;
  /** Caixa estreita e da altura do conteúdo, para um formulário curto. */
  estreita?: boolean;
  /** Chamado uma vez quando o conteúdo rolou até o fim ou coube na caixa sem rolar. */
  aoChegarAoFim?: () => void;
  /** HTML dos controles do conteúdo no cabeçalho, antes do **abrir em nova aba**; saem com o conteúdo. */
  controles?: string;
}

const MARCA_DOS_CONTROLES_DA_CAIXA = "data-controle-da-caixa";
const caixasQueLimpamOsControles = new WeakSet<HTMLDialogElement>();

/** Tira do cabeçalho os controles do conteúdo: ao fechar a caixa, ao trocar o conteúdo e quando a página sai. */
export function removerControlesDaCaixa(): void {
  for (const controle of document.querySelectorAll(`[data-caixa] [${MARCA_DOS_CONTROLES_DA_CAIXA}]`)) controle.remove();
}

/** Põe os controles do conteúdo no começo do cabeçalho, marcados para sair com ele. */
function colocarControlesDaCaixa(caixa: HTMLDialogElement, controles: string): void {
  const modelo = document.createElement("template");
  modelo.innerHTML = controles;
  for (const controle of modelo.content.children) controle.setAttribute(MARCA_DOS_CONTROLES_DA_CAIXA, "");
  caixa.querySelector(".caixa-cabeca .direita")?.prepend(modelo.content);
}

let vigiaDoFimDaCaixa: AbortController | undefined;

/**
 * Avisa uma vez quando o conteúdo da caixa chegou ao fim. O iframe rola por conta própria: quem avisa é o script que o
 * servidor injeta no HTML medido, por `postMessage`. Nos demais conteúdos, a rolagem do corpo da caixa ou o conteúdo
 * que já cabe nela.
 */
function vigiarFimDaCaixa(caixa: HTMLDialogElement, corpo: HTMLElement, aoChegarAoFim: () => void): void {
  const vigia = new AbortController();
  vigiaDoFimDaCaixa = vigia;
  const { signal } = vigia;
  const chegouAoFim = (): void => {
    vigia.abort();
    aoChegarAoFim();
  };
  caixa.addEventListener(
    "close",
    () => {
      vigia.abort();
    },
    { signal, once: true },
  );
  const iframe = corpo.querySelector("iframe");
  if (iframe) {
    addEventListener(
      "message",
      (aviso) => {
        if (aviso.source === iframe.contentWindow && aviso.data === MARCA_DO_FIM_DA_ROLAGEM) chegouAoFim();
      },
      { signal },
    );
    return;
  }
  const conferirFim = (): void => {
    if (corpo.scrollTop + corpo.clientHeight >= corpo.scrollHeight - 1) chegouAoFim();
  };
  corpo.addEventListener("scroll", conferirFim, { signal });
  corpo.addEventListener("load", conferirFim, { signal, capture: true });
  conferirFim();
}

/** Abre a caixa (F7 §4.4) sobre a página; fecha com Esc, com o ✕ ou clicando fora. */
export function abrirCaixa({
  titulo,
  meta,
  corpo,
  aba,
  baixar,
  estreita = false,
  aoChegarAoFim,
  controles,
}: ConteudoDaCaixa): void {
  elemento("[data-caixa-titulo]", HTMLElement).textContent = titulo;
  elemento("[data-caixa-meta]", HTMLElement).textContent = meta ?? "";
  for (const [seletor, href] of [
    ["[data-caixa-aba]", aba],
    ["[data-caixa-baixar]", baixar],
  ] as const) {
    const link = elemento(seletor, HTMLAnchorElement);
    link.hidden = href === undefined;
    link.href = href ?? "";
  }
  vigiaDoFimDaCaixa?.abort();
  const corpoDaCaixa = elemento("[data-caixa-corpo]", HTMLElement);
  if (!abasAtivadas.has(corpoDaCaixa)) {
    ativarAbasDaCaixa(corpoDaCaixa);
    abasAtivadas.add(corpoDaCaixa);
  }
  corpoDaCaixa.innerHTML = corpo;
  corpoDaCaixa.scrollTop = 0;
  const caixa = elemento("[data-caixa]", HTMLDialogElement);
  if (!caixasQueLimpamOsControles.has(caixa)) {
    caixa.addEventListener("close", removerControlesDaCaixa);
    caixasQueLimpamOsControles.add(caixa);
  }
  removerControlesDaCaixa();
  if (controles !== undefined) colocarControlesDaCaixa(caixa, controles);
  caixa.classList.toggle("estreita", estreita);
  caixa.showModal();
  if (aoChegarAoFim) vigiarFimDaCaixa(caixa, corpoDaCaixa, aoChegarAoFim);
}

/** Vai para outra página da Fabriquinha sem recarregar, como um clique num link: o app.ts redesenha no `popstate`. */
export function irPara(caminho: string): void {
  history.pushState(null, "", caminho);
  dispatchEvent(new PopStateEvent("popstate"));
  scrollTo(0, 0);
}
