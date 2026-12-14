/**
 * Mesa de Trabalho no DOM: lê `GET /api/inicio` e `GET /api/demandas`, monta a constelação e a anima no SVG a cada
 * quadro, com as luas girando em volta dos planetas. O app.ts a chama de novo a cada 5 s: a leitura nova só mira os corpos, sem redesenhar a página, e o que mudou
 * entra na linha "Agora". Os testes de ponta a ponta (e2e/) o exercitam.
 */
import type { BoardDeDemandas } from "../../../system/api/contrato/demanda.ts";
import type { DadosDoInicio } from "../../../system/api/contrato/inicio.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, irPara } from "../../dom.ts";
import {
  CenaDaConstelacao,
  type LinhaDesenhada,
  type PlanetaDesenhado,
  type PoloDesenhado,
  type PontoDesenhado,
  type QuadroDaCena,
} from "./cena.ts";
import { type Constelacao, type EventoDaMesa, eventosDaMudanca, montarConstelacao } from "./constelacao.ts";
import { INTERVALO_DO_PASSO_MS } from "./fisica.ts";
import { eventosRecentes, paginaDaMesa, resumoDaMesa, rotuloDaPausa } from "./mesa.ts";

const SVG = "http://www.w3.org/2000/svg";
const PASSOS_MAXIMOS_POR_QUADRO = 5;
const EVENTOS_GUARDADOS = 3;

interface MesaAberta {
  sinal: AbortSignal;
  raiz: HTMLElement;
  cena: CenaDaConstelacao;
  constelacao: Constelacao;
  eventos: EventoDaMesa[];
  pausado: boolean;
}

let mesaAberta: MesaAberta | undefined;

const comUmaCasa = (valor: number): string => String(Math.round(valor * 10) / 10);

/** O elemento da Mesa, do tipo pedido; faltar é defeito da própria página que mesa.ts desenhou. */
function parteDaMesa<T extends Element>(raiz: ParentNode, seletor: string, tipo: abstract new () => T): T {
  const achado = raiz.querySelector(seletor);
  if (!(achado instanceof tipo)) throw new Error(`a Mesa de Trabalho não tem ${seletor}`);
  return achado;
}

function definirAtributos(elemento: Element, atributos: Record<string, string>): void {
  for (const [nome, valor] of Object.entries(atributos)) {
    if (elemento.getAttribute(nome) !== valor) elemento.setAttribute(nome, valor);
  }
}

/** Mantém na camada um elemento por chave: cria o que falta, atualiza o que existe e tira o que sumiu do quadro. */
function reconciliarCamada<Item extends { chave: string }>(
  camada: SVGGElement,
  itens: readonly Item[],
  criar: (item: Item) => SVGElement,
  atualizar: (elemento: SVGElement, item: Item) => void,
): void {
  const existentes = new Map<string, SVGElement>();
  for (const filho of camada.children) existentes.set((filho as SVGElement).dataset.chave ?? "", filho as SVGElement);
  const vistos = new Set<string>();
  for (const item of itens) {
    let elemento = existentes.get(item.chave);
    if (!elemento) {
      elemento = criar(item);
      elemento.dataset.chave = item.chave;
      camada.append(elemento);
    }
    atualizar(elemento, item);
    vistos.add(item.chave);
  }
  for (const [chave, elemento] of existentes) if (!vistos.has(chave)) elemento.remove();
}

const elementoSvg = <Nome extends keyof SVGElementTagNameMap>(nome: Nome): SVGElementTagNameMap[Nome] =>
  document.createElementNS(SVG, nome);

function criarPlaneta(planeta: PlanetaDesenhado): SVGElement {
  const link = elementoSvg("a");
  link.setAttribute("href", planeta.href);
  const titulo = elementoSvg("title");
  const rotulo = elementoSvg("text");
  rotulo.setAttribute("x", "12");
  link.append(titulo, elementoSvg("circle"), rotulo);
  return link;
}

function atualizarPlaneta(link: SVGElement, planeta: PlanetaDesenhado): void {
  definirAtributos(link, {
    class: planeta.classe,
    transform: `translate(${comUmaCasa(planeta.x)} ${comUmaCasa(planeta.y)})`,
    "aria-label": planeta.descricao,
  });
  const [titulo, circulo, rotulo] = link.children;
  if (titulo && titulo.textContent !== planeta.descricao) titulo.textContent = planeta.descricao;
  if (circulo) definirAtributos(circulo, { r: comUmaCasa(planeta.raio) });
  if (rotulo) {
    definirAtributos(rotulo, { y: comUmaCasa(planeta.yDoRotulo) });
    if (rotulo.textContent !== planeta.rotulo) rotulo.textContent = planeta.rotulo;
  }
}

function criarPolo(): SVGElement {
  const grupo = elementoSvg("g");
  const rotulo = elementoSvg("text");
  grupo.append(elementoSvg("circle"), rotulo);
  return grupo;
}

function atualizarPolo(grupo: SVGElement, polo: PoloDesenhado): void {
  definirAtributos(grupo, { class: polo.classe, transform: `translate(${comUmaCasa(polo.x)} ${comUmaCasa(polo.y)})` });
  const [circulo, rotulo] = grupo.children;
  if (circulo) definirAtributos(circulo, { r: "10" });
  if (rotulo) {
    definirAtributos(rotulo, { y: polo.chave === "polo:voce" ? "-18" : "26" });
    if (rotulo.textContent !== polo.rotulo) rotulo.textContent = polo.rotulo;
  }
}

const atualizarLinha = (linha: SVGElement, desenhada: LinhaDesenhada): void => {
  definirAtributos(linha, {
    class: desenhada.classe,
    x1: comUmaCasa(desenhada.x1),
    y1: comUmaCasa(desenhada.y1),
    x2: comUmaCasa(desenhada.x2),
    y2: comUmaCasa(desenhada.y2),
    opacity: desenhada.opacidade.toFixed(2),
  });
};

const atualizarPonto = (circulo: SVGElement, ponto: PontoDesenhado): void => {
  definirAtributos(circulo, {
    class: ponto.classe,
    cx: comUmaCasa(ponto.x),
    cy: comUmaCasa(ponto.y),
    r: comUmaCasa(ponto.raio),
  });
};

function desenharQuadro(raiz: HTMLElement, quadro: QuadroDaCena): void {
  const camada = (nome: string): SVGGElement => parteDaMesa(raiz, `[data-camada="${nome}"]`, SVGGElement);
  reconciliarCamada(camada("linhas"), quadro.linhas, () => elementoSvg("line"), atualizarLinha);
  reconciliarCamada(camada("pontos"), quadro.pontos, () => elementoSvg("circle"), atualizarPonto);
  reconciliarCamada(camada("polos"), quadro.polos, criarPolo, atualizarPolo);
  reconciliarCamada(camada("planetas"), quadro.planetas, criarPlaneta, atualizarPlaneta);
}

function desenharTextos(mesa: MesaAberta): void {
  parteDaMesa(mesa.raiz, "[data-resumo]", HTMLElement).innerHTML = resumoDaMesa(mesa.constelacao);
  parteDaMesa(mesa.raiz, "[data-eventos]", HTMLElement).innerHTML = eventosRecentes(mesa.eventos);
  parteDaMesa(mesa.raiz, "[data-vazia]", HTMLElement).hidden = mesa.constelacao.planetas.length > 0;
  const botao = parteDaMesa(mesa.raiz, "[data-pausar]", HTMLButtonElement);
  botao.textContent = rotuloDaPausa(mesa.pausado);
  botao.setAttribute("aria-pressed", String(mesa.pausado));
}

/** Pausado, o céu assenta de uma vez e fica parado; andando, o laço de quadros o move. */
function assentarSePausado(mesa: MesaAberta): void {
  if (!mesa.pausado) return;
  mesa.cena.assentar(Date.now());
  const instanteDepoisDoBrilhoDeNascimento = Date.now() + 1000;
  desenharQuadro(mesa.raiz, mesa.cena.quadro(instanteDepoisDoBrilhoDeNascimento));
}

function animar(mesa: MesaAberta): void {
  let ultimoInstante = performance.now();
  let tempoAcumulado = 0;
  const desenharProximoQuadro = (instante: number): void => {
    if (mesa.sinal.aborted) return;
    if (!mesa.pausado) {
      tempoAcumulado += instante - ultimoInstante;
      for (let passo = 0; tempoAcumulado >= INTERVALO_DO_PASSO_MS && passo < PASSOS_MAXIMOS_POR_QUADRO; passo += 1) {
        mesa.cena.avancar(Date.now());
        tempoAcumulado -= INTERVALO_DO_PASSO_MS;
      }
      tempoAcumulado = Math.min(tempoAcumulado, INTERVALO_DO_PASSO_MS);
      desenharQuadro(mesa.raiz, mesa.cena.quadro(Date.now()));
    }
    ultimoInstante = instante;
    requestAnimationFrame(desenharProximoQuadro);
  };
  requestAnimationFrame(desenharProximoQuadro);
}

/** O clique simples num planeta abre a demanda sem recarregar; com modificador, o navegador decide (outra aba). */
function abrirDemandaPeloClique(evento: MouseEvent): void {
  const link = evento.target instanceof Element ? evento.target.closest("a") : null;
  if (!link || evento.button !== 0 || evento.metaKey || evento.ctrlKey || evento.shiftKey || evento.altKey) return;
  evento.preventDefault();
  irPara(link.getAttribute("href") ?? "/mesa");
}

function abrirMesa(main: HTMLElement, sinal: AbortSignal, constelacao: Constelacao): MesaAberta {
  const pausado = matchMedia("(prefers-reduced-motion: reduce)").matches;
  main.innerHTML = paginaDaMesa(constelacao, pausado);
  const raiz = parteDaMesa(main, "[data-mesa]", HTMLElement);
  const cena = new CenaDaConstelacao();
  cena.sincronizar(constelacao, Date.now());
  cena.assentar(Date.now());
  const mesa: MesaAberta = { sinal, raiz, cena, constelacao, eventos: [], pausado };
  desenharQuadro(raiz, cena.quadro(Date.now()));
  parteDaMesa(raiz, "[data-camada='planetas']", SVGGElement).addEventListener("click", abrirDemandaPeloClique, {
    signal: sinal,
  });
  parteDaMesa(raiz, "[data-pausar]", HTMLButtonElement).addEventListener(
    "click",
    () => {
      mesa.pausado = !mesa.pausado;
      desenharTextos(mesa);
      assentarSePausado(mesa);
    },
    { signal: sinal },
  );
  animar(mesa);
  return mesa;
}

function atualizarMesa(mesa: MesaAberta, constelacao: Constelacao): void {
  mesa.eventos = [...eventosDaMudanca(mesa.constelacao, constelacao).reverse(), ...mesa.eventos].slice(
    0,
    EVENTOS_GUARDADOS,
  );
  mesa.constelacao = constelacao;
  mesa.cena.sincronizar(constelacao, Date.now());
  desenharTextos(mesa);
  assentarSePausado(mesa);
}

/** A página `/mesa`: a primeira leitura monta o céu; as seguintes, na mesma visita, só atualizam a constelação. */
export async function montarMesa(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const [dados, board] = await Promise.all([
    api<DadosDoInicio>("/api/inicio", { signal }),
    api<BoardDeDemandas>("/api/demandas", { signal }),
  ]);
  const constelacao = montarConstelacao(dados, board);
  if (mesaAberta?.sinal === signal && main.contains(mesaAberta.raiz)) atualizarMesa(mesaAberta, constelacao);
  else mesaAberta = abrirMesa(main, signal, constelacao);
}
