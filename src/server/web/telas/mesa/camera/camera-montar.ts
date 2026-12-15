/**
 * A câmera do céu no DOM: a roda do mouse e o duplo clique aproximam no ponto do cursor, o arraste move a vista, os
 * botões e as teclas + − 0 dão zoom e voltam ao céu inteiro, e o botão ou a tecla F põem o céu em tela cheia. A vista
 * da câmera vira o `viewBox` do SVG. Os testes de ponta a ponta (e2e/) o exercitam.
 */
import { rotuloDaTelaCheia } from "../mesa.ts";
import type { Ponto } from "../fisica.ts";
import { parteDaMesa } from "../quadro/parte-da-mesa.ts";
import {
  caixaDaVista,
  type CameraDoCeu,
  escalaDosRotulos,
  type PalcoDoCeu,
  type Vista,
  zoomQueEncheAAlturaDoPalco,
} from "./camera.ts";

const FATOR_DOS_BOTOES_DE_ZOOM = 1.4;
const FATOR_DO_DUPLO_CLIQUE = 1.8;
const ZOOM_POR_PIXEL_DA_RODA = 0.0015;
const ZOOM_POR_PIXEL_DO_GESTO_DE_PINCA = 0.01;
const PIXELS_PARA_O_CLIQUE_VIRAR_ARRASTE = 4;
const FOLGA_ENTRE_O_PAINEL_E_O_SISTEMA = 24;
const CLASSE_DO_CEU_EXPANDIDO = "mesa-ceu-expandido";
const CLASSE_DO_CEU_ARRASTADO = "mesa-ceu-arrastado";
export const CLASSE_DO_PAINEL_ABERTO = "mesa-painel-aberto";

/** O céu na página: a caixa que vai à tela cheia, o SVG, o painel da demanda e a barra de zoom. */
export interface CeuNaPagina {
  raiz: HTMLElement;
  ceu: HTMLElement;
  svg: SVGSVGElement;
  painel: HTMLElement;
}

interface ControlesDaCamera {
  camera: CameraDoCeu;
  sinal: AbortSignal;
  /** "Ver tudo" e a tecla 0: quem monta a Mesa fecha o painel e manda a câmera de volta ao céu inteiro. */
  aoPedirOCeuInteiro: () => void;
  /** Esc: quem monta a Mesa fecha o painel aberto e diz se havia um. */
  aoPedirParaFecharOPainel: () => boolean;
  /** A tela cheia e o redimensionamento mudam o palco: quem monta a Mesa mede de novo e reenquadra. */
  aoMudarOTamanhoDoPalco: () => void;
}

const telaEstreita = (): boolean => matchMedia("(max-width: 760px)").matches;

/** O palco em pixels e quanto dele o painel aberto cobre: à direita na tela larga, embaixo na estreita. */
export function medirPalco({ svg, painel }: CeuNaPagina): PalcoDoCeu {
  const painelAberto = painel.classList.contains(CLASSE_DO_PAINEL_ABERTO);
  const estreita = telaEstreita();
  return {
    largura: svg.clientWidth,
    altura: svg.clientHeight,
    cobertoADireita: painelAberto && !estreita ? painel.offsetWidth + FOLGA_ENTRE_O_PAINEL_E_O_SISTEMA : 0,
    cobertoEmbaixo: painelAberto && estreita ? painel.offsetHeight + FOLGA_ENTRE_O_PAINEL_E_O_SISTEMA : 0,
  };
}

/** O zoom do céu em repouso: o céu inteiro na tela larga; na estreita, a altura dele enchendo o palco. */
export const zoomDeRepousoNoPalco = (palco: PalcoDoCeu): number =>
  telaEstreita() ? zoomQueEncheAAlturaDoPalco(palco) : 1;

/** Põe a vista no `viewBox`, a escala dos rótulos em `--z` e a porcentagem do zoom na barra; o que não mudou, não toca. */
export function aplicarVistaNoCeu({ raiz, svg }: CeuNaPagina, vista: Vista, palco: PalcoDoCeu): void {
  const escala = escalaDosRotulos(vista.zoom, palco).toFixed(3);
  if (svg.style.getPropertyValue("--z") !== escala) svg.style.setProperty("--z", escala);
  const caixa = caixaDaVista(vista);
  if (svg.getAttribute("viewBox") === caixa) return;
  svg.setAttribute("viewBox", caixa);
  parteDaMesa(raiz, "[data-nivel-do-zoom]", HTMLOutputElement).textContent = `${String(Math.round(vista.zoom * 100))}%`;
}

/** O ponto do céu debaixo do cursor; com o SVG fora da tela, não há como saber. */
function pontoDoCeuSobOCursor(svg: SVGSVGElement, evento: MouseEvent): Ponto | undefined {
  const doCeuParaATela = svg.getScreenCTM();
  if (!doCeuParaATela) return undefined;
  const noCeu = new DOMPoint(evento.clientX, evento.clientY).matrixTransform(doCeuParaATela.inverse());
  return { x: noCeu.x, y: noCeu.y };
}

const sobreUmPlaneta = (evento: Event): boolean =>
  evento.target instanceof Element && evento.target.closest(".planeta") !== null;

function ligarZoomDoCursor({ svg }: CeuNaPagina, { camera, sinal }: ControlesDaCamera): void {
  svg.addEventListener(
    "wheel",
    (evento) => {
      evento.preventDefault();
      const zoomPorPixel = evento.ctrlKey ? ZOOM_POR_PIXEL_DO_GESTO_DE_PINCA : ZOOM_POR_PIXEL_DA_RODA;
      camera.ampliar(Math.exp(-evento.deltaY * zoomPorPixel), pontoDoCeuSobOCursor(svg, evento));
    },
    { passive: false, signal: sinal },
  );
  svg.addEventListener(
    "dblclick",
    (evento) => {
      if (!sobreUmPlaneta(evento)) camera.ampliar(FATOR_DO_DUPLO_CLIQUE, pontoDoCeuSobOCursor(svg, evento));
    },
    { signal: sinal },
  );
}

interface ArrasteDoCeu {
  cursorNoComeco: Ponto;
  centroNoComeco: Ponto;
  jaMoveu: boolean;
}

function ligarArraste({ ceu, svg }: CeuNaPagina, { camera, sinal }: ControlesDaCamera): void {
  let arraste: ArrasteDoCeu | undefined;
  svg.addEventListener(
    "pointerdown",
    (evento) => {
      if (evento.button !== 0 || sobreUmPlaneta(evento)) return;
      arraste = {
        cursorNoComeco: { x: evento.clientX, y: evento.clientY },
        centroNoComeco: camera.vista().centro,
        jaMoveu: false,
      };
      svg.setPointerCapture(evento.pointerId);
    },
    { signal: sinal },
  );
  svg.addEventListener(
    "pointermove",
    (evento) => {
      if (!arraste) return;
      const deslocamento = {
        x: evento.clientX - arraste.cursorNoComeco.x,
        y: evento.clientY - arraste.cursorNoComeco.y,
      };
      if (!arraste.jaMoveu) {
        if (Math.hypot(deslocamento.x, deslocamento.y) < PIXELS_PARA_O_CLIQUE_VIRAR_ARRASTE) return;
        arraste = {
          cursorNoComeco: { x: evento.clientX, y: evento.clientY },
          centroNoComeco: camera.vista().centro,
          jaMoveu: true,
        };
        ceu.classList.add(CLASSE_DO_CEU_ARRASTADO);
        return;
      }
      const doCeuParaATela = svg.getScreenCTM();
      if (!doCeuParaATela) return;
      const unidadesDoCeuPorPixel = 1 / doCeuParaATela.a;
      camera.arrastarPara({
        x: arraste.centroNoComeco.x - deslocamento.x * unidadesDoCeuPorPixel,
        y: arraste.centroNoComeco.y - deslocamento.y * unidadesDoCeuPorPixel,
      });
    },
    { signal: sinal },
  );
  const soltar = (): void => {
    arraste = undefined;
    ceu.classList.remove(CLASSE_DO_CEU_ARRASTADO);
  };
  svg.addEventListener("pointerup", soltar, { signal: sinal });
  svg.addEventListener("pointercancel", soltar, { signal: sinal });
}

const emTelaCheia = (ceu: HTMLElement): boolean =>
  document.fullscreenElement === ceu || ceu.classList.contains(CLASSE_DO_CEU_EXPANDIDO);

/** A tela cheia do navegador; onde ela não é permitida, o céu se expande por cima da página. */
async function alternarTelaCheia(ceu: HTMLElement, aoMudar: () => void): Promise<void> {
  if (document.fullscreenElement) {
    await document.exitFullscreen();
    return;
  }
  if (ceu.classList.contains(CLASSE_DO_CEU_EXPANDIDO)) {
    ceu.classList.remove(CLASSE_DO_CEU_EXPANDIDO);
    aoMudar();
    return;
  }
  try {
    await ceu.requestFullscreen();
  } catch {
    ceu.classList.add(CLASSE_DO_CEU_EXPANDIDO);
    aoMudar();
  }
}

function ligarTelaCheia({ raiz, ceu }: CeuNaPagina, { sinal, aoMudarOTamanhoDoPalco }: ControlesDaCamera): () => void {
  const botao = parteDaMesa(raiz, "[data-tela-cheia]", HTMLButtonElement);
  const aoMudar = (): void => {
    botao.textContent = rotuloDaTelaCheia(emTelaCheia(ceu));
    requestAnimationFrame(aoMudarOTamanhoDoPalco);
  };
  const alternar = (): void => {
    void alternarTelaCheia(ceu, aoMudar);
  };
  botao.addEventListener("click", alternar, { signal: sinal });
  document.addEventListener("fullscreenchange", aoMudar, { signal: sinal });
  addEventListener("resize", aoMudar, { signal: sinal });
  return alternar;
}

const escrevendoOuEmCaixaAberta = (evento: KeyboardEvent): boolean =>
  evento.ctrlKey ||
  evento.metaKey ||
  evento.altKey ||
  (evento.target instanceof Element && evento.target.closest("input, textarea, select, [contenteditable]") !== null) ||
  document.querySelector("dialog[open]") !== null;

/** Liga ao céu os controles da câmera, que se desligam quando a página sai (`sinal`). */
export function ligarControlesDaCamera(ceuNaPagina: CeuNaPagina, controles: ControlesDaCamera): void {
  const { raiz, ceu } = ceuNaPagina;
  const { camera, sinal, aoPedirOCeuInteiro, aoPedirParaFecharOPainel } = controles;
  ligarZoomDoCursor(ceuNaPagina, controles);
  ligarArraste(ceuNaPagina, controles);
  const alternarTelaCheiaDoCeu = ligarTelaCheia(ceuNaPagina, controles);
  const aproximar = (): void => {
    camera.ampliar(FATOR_DOS_BOTOES_DE_ZOOM);
  };
  const afastar = (): void => {
    camera.ampliar(1 / FATOR_DOS_BOTOES_DE_ZOOM);
  };
  const sairDoCeuExpandido = (): void => {
    if (ceu.classList.contains(CLASSE_DO_CEU_EXPANDIDO)) alternarTelaCheiaDoCeu();
  };
  const aoClicar = (seletor: string, acao: () => void): void => {
    parteDaMesa(raiz, seletor, HTMLButtonElement).addEventListener("click", acao, { signal: sinal });
  };
  aoClicar("[data-aproximar]", aproximar);
  aoClicar("[data-afastar]", afastar);
  aoClicar("[data-ver-tudo]", aoPedirOCeuInteiro);
  const teclas: Record<string, () => void> = {
    f: alternarTelaCheiaDoCeu,
    "+": aproximar,
    "=": aproximar,
    "-": afastar,
    "0": aoPedirOCeuInteiro,
    escape: () => {
      if (!aoPedirParaFecharOPainel()) sairDoCeuExpandido();
    },
  };
  document.addEventListener(
    "keydown",
    (evento) => {
      const acao = teclas[evento.key.toLowerCase()];
      if (acao === undefined || escrevendoOuEmCaixaAberta(evento)) return;
      evento.preventDefault();
      acao();
    },
    { signal: sinal },
  );
}
