/**
 * O quadro da cena no SVG do céu: um elemento por linha, órbita, lua, entrega, polo e planeta, que nasce quando entra
 * no quadro, é atualizado enquanto está nele e sai quando some. Os testes de ponta a ponta (e2e/) o exercitam.
 */
import type {
  LinhaDesenhada,
  OrbitaDesenhada,
  PlanetaDesenhado,
  PoloDesenhado,
  PontoDesenhado,
  QuadroDaCena,
} from "../cena.ts";
import { parteDaMesa } from "./parte-da-mesa.ts";

const SVG = "http://www.w3.org/2000/svg";
const PROPORCAO_DO_HALO = 1.9;
const PROPORCAO_DO_ANEL_DE_QUEM_AGUARDA = 1.32;

/** Três casas: com o zoom no máximo, um décimo de unidade do céu já são três pixels. */
const medida = (valor: number): string => valor.toFixed(3);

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

function circuloDaClasse(classe: string): SVGCircleElement {
  const circulo = elementoSvg("circle");
  circulo.setAttribute("class", classe);
  return circulo;
}

/** As partes do planeta, de baixo para cima: quem recebe o clique, o halo, a esfera, os anéis e o nome. */
interface PartesDoPlaneta {
  titulo: SVGTitleElement;
  alvoDoClique: SVGCircleElement;
  halo: SVGCircleElement;
  corpo: SVGCircleElement;
  sombra: SVGCircleElement;
  anelDeQuemAguarda: SVGCircleElement;
  anelDoFoco: SVGCircleElement;
  anelDaSelecao: SVGCircleElement;
  rotulo: SVGTextElement;
}

const partesDosPlanetas = new WeakMap<SVGElement, PartesDoPlaneta>();

function criarPlaneta(planeta: PlanetaDesenhado): SVGElement {
  const grupo = elementoSvg("g");
  definirAtributos(grupo, { tabindex: "0", role: "button" });
  grupo.dataset.demanda = planeta.demanda;
  const partes: PartesDoPlaneta = {
    titulo: elementoSvg("title"),
    alvoDoClique: circuloDaClasse("planeta-alvo"),
    halo: circuloDaClasse("planeta-halo"),
    corpo: circuloDaClasse("planeta-corpo"),
    sombra: circuloDaClasse("planeta-sombra"),
    anelDeQuemAguarda: circuloDaClasse("planeta-anel"),
    anelDoFoco: circuloDaClasse("planeta-foco"),
    anelDaSelecao: circuloDaClasse("planeta-selecao"),
    rotulo: elementoSvg("text"),
  };
  grupo.append(
    partes.titulo,
    partes.alvoDoClique,
    partes.halo,
    partes.corpo,
    partes.sombra,
    partes.anelDeQuemAguarda,
    partes.anelDoFoco,
    partes.anelDaSelecao,
    partes.rotulo,
  );
  partesDosPlanetas.set(grupo, partes);
  return grupo;
}

function atualizarPlaneta(grupo: SVGElement, planeta: PlanetaDesenhado): void {
  definirAtributos(grupo, {
    class: planeta.classe,
    transform: `translate(${medida(planeta.x)} ${medida(planeta.y)})`,
    "aria-label": planeta.descricao,
  });
  const partes = partesDosPlanetas.get(grupo);
  if (!partes) return;
  if (partes.titulo.textContent !== planeta.descricao) partes.titulo.textContent = planeta.descricao;
  definirAtributos(partes.alvoDoClique, { r: medida(planeta.raioDoAlvoDoClique) });
  definirAtributos(partes.halo, { r: medida(planeta.raio * PROPORCAO_DO_HALO) });
  definirAtributos(partes.corpo, { r: medida(planeta.raio) });
  definirAtributos(partes.sombra, { r: medida(planeta.raio) });
  definirAtributos(partes.anelDeQuemAguarda, { r: medida(planeta.raio * PROPORCAO_DO_ANEL_DE_QUEM_AGUARDA) });
  definirAtributos(partes.anelDoFoco, { r: medida(planeta.raioDoAnelDaSelecao) });
  definirAtributos(partes.anelDaSelecao, { r: medida(planeta.raioDoAnelDaSelecao) });
  definirAtributos(partes.rotulo, {
    x: medida(planeta.xDoRotulo),
    y: medida(planeta.yDoRotulo),
    "text-anchor": planeta.ancoraDoRotulo,
  });
  if (partes.rotulo.textContent !== planeta.rotulo) partes.rotulo.textContent = planeta.rotulo;
}

function criarPolo(): SVGElement {
  const grupo = elementoSvg("g");
  grupo.append(elementoSvg("circle"), elementoSvg("text"));
  return grupo;
}

function atualizarPolo(grupo: SVGElement, polo: PoloDesenhado): void {
  definirAtributos(grupo, { class: polo.classe, transform: `translate(${medida(polo.x)} ${medida(polo.y)})` });
  const [circulo, rotulo] = grupo.children as unknown as [SVGCircleElement, SVGTextElement];
  definirAtributos(circulo, { r: "10" });
  definirAtributos(rotulo, { y: polo.chave === "polo:voce" ? "-18" : "26" });
  if (rotulo.textContent !== polo.rotulo) rotulo.textContent = polo.rotulo;
}

const atualizarLinha = (linha: SVGElement, desenhada: LinhaDesenhada): void => {
  definirAtributos(linha, {
    class: desenhada.classe,
    x1: medida(desenhada.x1),
    y1: medida(desenhada.y1),
    x2: medida(desenhada.x2),
    y2: medida(desenhada.y2),
    opacity: desenhada.opacidade.toFixed(2),
  });
};

const atualizarOrbita = (elipse: SVGElement, orbita: OrbitaDesenhada): void => {
  definirAtributos(elipse, {
    class: "orbita-dos-dependentes",
    cx: medida(orbita.x),
    cy: medida(orbita.y),
    rx: medida(orbita.raioHorizontal),
    ry: medida(orbita.raioVertical),
  });
};

const atualizarPonto = (circulo: SVGElement, ponto: PontoDesenhado): void => {
  definirAtributos(circulo, {
    class: ponto.classe,
    cx: medida(ponto.x),
    cy: medida(ponto.y),
    r: medida(ponto.raio),
    opacity: ponto.opacidade.toFixed(2),
  });
};

/** Copia o quadro para as camadas do céu que estão em `raiz`. */
export function desenharQuadro(raiz: ParentNode, quadro: QuadroDaCena): void {
  const camada = (nome: string): SVGGElement => parteDaMesa(raiz, `[data-camada="${nome}"]`, SVGGElement);
  reconciliarCamada(camada("linhas"), quadro.linhas, () => elementoSvg("line"), atualizarLinha);
  reconciliarCamada(camada("orbitas"), quadro.orbitas, () => elementoSvg("ellipse"), atualizarOrbita);
  reconciliarCamada(camada("pontos"), quadro.pontos, () => elementoSvg("circle"), atualizarPonto);
  reconciliarCamada(camada("polos"), quadro.polos, criarPolo, atualizarPolo);
  reconciliarCamada(camada("planetas"), quadro.planetas, criarPlaneta, atualizarPlaneta);
}
