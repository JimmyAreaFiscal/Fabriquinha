/**
 * A câmera do céu: o zoom e o centro da parte do céu à mostra. Solta, obedece à roda do mouse, aos botões e ao arraste,
 * sem sair do céu; seguindo um planeta, aproxima até o sistema dele caber na parte do palco que o painel não cobre e o
 * acompanha; voltando, afasta até o céu inteiro. Sem DOM: o montador só copia a vista para o `viewBox` do SVG.
 */
import { ALTURA_DO_CEU, LARGURA_DO_CEU } from "../cena.ts";
import type { Ponto } from "../fisica.ts";
import { ACHATAMENTO_DA_ORBITA, RAIO_DA_LUA, type SistemaDoPlaneta } from "../sistema/sistema.ts";

/** A parte do céu à mostra: com zoom 1 o céu inteiro cabe no palco; com 2, metade da largura dele. */
export interface Vista {
  zoom: number;
  centro: Ponto;
}

/** O palco em pixels e quanto dele o painel da demanda cobre: à direita na tela larga, embaixo na estreita. */
export interface PalcoDoCeu {
  largura: number;
  altura: number;
  cobertoADireita: number;
  cobertoEmbaixo: number;
}

/** @testes o teste confere que o zoom para no mínimo */
export const ZOOM_MINIMO = 0.5;
/** @testes o teste confere que o zoom para no máximo */
export const ZOOM_MAXIMO = 30;

const CENTRO_DO_CEU: Ponto = { x: LARGURA_DO_CEU / 2, y: ALTURA_DO_CEU / 2 };
const TEMPO_DA_APROXIMACAO_MS = 260;
const TEMPO_PARA_ALCANCAR_O_PLANETA_MS = 90;
const DIFERENCA_DE_ZOOM_JA_ALCANCADO = 0.02;
const FOLGA_HORIZONTAL_DO_ENQUADRAMENTO = 1.06;
const FOLGA_VERTICAL_DO_ENQUADRAMENTO = 1.15;
const PIXELS_POR_UNIDADE_NO_PALCO_DE_REFERENCIA = 0.9;
const ESPACO_DO_ROTULO_ABAIXO_DO_SISTEMA_EM_PIXELS = 28;

const limitarEntre = (valor: number, minimo: number, maximo: number): number =>
  Math.min(maximo, Math.max(minimo, valor));

const limitarZoom = (zoom: number): number => limitarEntre(zoom, ZOOM_MINIMO, ZOOM_MAXIMO);

/** Quantos pixels do palco uma unidade do céu ocupa com zoom 1. */
const pixelsPorUnidadeDoCeu = ({ largura, altura }: PalcoDoCeu): number =>
  Math.min(largura / LARGURA_DO_CEU, altura / ALTURA_DO_CEU);

/**
 * O zoom em que a altura do céu enche o palco. No palco da proporção do céu é 1; no mais alto que ela, como o da tela
 * estreita, o céu inteiro ficaria pequeno demais, e com este zoom ele ocupa a altura toda e sobra para os lados.
 */
export const zoomQueEncheAAlturaDoPalco = ({ largura, altura }: PalcoDoCeu): number =>
  largura > 0 ? limitarZoom(Math.max(1, (altura * LARGURA_DO_CEU) / (largura * ALTURA_DO_CEU))) : 1;

/**
 * Por quanto dividir o texto e as folgas do céu, que são medidos em pixels do palco de referência. Com o zoom, os
 * rótulos crescem menos que os planetas; e no palco menor ou maior que o de referência, como o da tela estreita e o da
 * tela cheia, eles ficam do mesmo tamanho na tela. O palco ainda sem tamanho vale como o de referência.
 */
export const escalaDosRotulos = (zoom: number, palco: PalcoDoCeu): number =>
  (zoom ** 0.9 * (pixelsPorUnidadeDoCeu(palco) || PIXELS_POR_UNIDADE_NO_PALCO_DE_REFERENCIA)) /
  PIXELS_POR_UNIDADE_NO_PALCO_DE_REFERENCIA;

/** O `viewBox` do SVG para a vista. */
export function caixaDaVista({ zoom, centro }: Vista): string {
  const largura = LARGURA_DO_CEU / zoom;
  const altura = ALTURA_DO_CEU / zoom;
  return [centro.x - largura / 2, centro.y - altura / 2, largura, altura].map((medida) => medida.toFixed(3)).join(" ");
}

/**
 * O zoom com que só o sistema do planeta aparece: ele, as luas e os planetas que giram em volta, na parte do palco que
 * o painel não cobre, com lugar para o rótulo embaixo. O planeta sem nada em volta ocupa boa parte dela; o dependente
 * fica um pouco mais afastado.
 */
export function zoomParaEnquadrar(sistema: SistemaDoPlaneta, palco: PalcoDoCeu): number {
  const alcance = Math.max(
    sistema.raio * (sistema.nivel === 0 ? 2.4 : 4),
    sistema.mostraLuas ? sistema.raioComLuas + RAIO_DA_LUA + 2 : 0,
    sistema.satelites.length > 0 ? sistema.extensao + 2 : 0,
  );
  const metadeVertical = Math.max(sistema.raio * 1.6, alcance * ACHATAMENTO_DA_ORBITA + 4);
  const larguraLivre = palco.largura - palco.cobertoADireita;
  const alturaLivre = palco.altura - palco.cobertoEmbaixo - 2 * ESPACO_DO_ROTULO_ABAIXO_DO_SISTEMA_EM_PIXELS;
  const pixelsPorUnidade = Math.min(
    larguraLivre / (2 * alcance * FOLGA_HORIZONTAL_DO_ENQUADRAMENTO),
    alturaLivre / (2 * metadeVertical * FOLGA_VERTICAL_DO_ENQUADRAMENTO),
  );
  return limitarZoom(pixelsPorUnidade / pixelsPorUnidadeDoCeu(palco));
}

export class CameraDoCeu {
  private zoom = 1;
  private centro: Ponto = { ...CENTRO_DO_CEU };
  private modo: "solta" | "seguindo" | "voltando" = "solta";
  private zoomAoSeguir = 1;
  private zoomDeRepouso = 1;

  vista(): Vista {
    return { zoom: this.zoom, centro: { ...this.centro } };
  }

  estaSeguindo(): boolean {
    return this.modo === "seguindo";
  }

  /** Passa a acompanhar o planeta selecionado, com o zoom que enquadra o sistema dele. */
  seguirPlaneta(zoomDoEnquadramento: number): void {
    this.modo = "seguindo";
    this.zoomAoSeguir = limitarZoom(zoomDoEnquadramento);
  }

  /** Afasta até o céu em repouso: no meio do céu, com o zoom de repouso. */
  voltarAoCeuInteiro(): void {
    this.modo = "voltando";
  }

  /** Muda o zoom do céu em repouso; a câmera que estava parada nele passa para o novo, e a que o Auditor moveu fica. */
  repousarEm(zoom: number): void {
    const paradaNoRepouso =
      this.modo === "solta" &&
      this.zoom === this.zoomDeRepouso &&
      this.centro.x === CENTRO_DO_CEU.x &&
      this.centro.y === CENTRO_DO_CEU.y;
    this.zoomDeRepouso = limitarZoom(zoom);
    if (paradaNoRepouso) this.zoom = this.zoomDeRepouso;
  }

  /**
   * Multiplica o zoom por `fator`, mantendo `ponto` do céu no mesmo lugar do palco. Seguindo um planeta, só muda o
   * zoom com que ele é acompanhado.
   */
  ampliar(fator: number, ponto: Ponto = this.centro): void {
    if (this.modo === "seguindo") {
      this.zoomAoSeguir = limitarZoom(this.zoomAoSeguir * fator);
      return;
    }
    this.modo = "solta";
    const zoomNovo = limitarZoom(this.zoom * fator);
    this.centro = {
      x: ponto.x - ((ponto.x - this.centro.x) * this.zoom) / zoomNovo,
      y: ponto.y - ((ponto.y - this.centro.y) * this.zoom) / zoomNovo,
    };
    this.zoom = zoomNovo;
    this.conterNoCeu();
  }

  /** O arraste solta a câmera e leva o centro da vista para `centro`, sem sair do céu. */
  arrastarPara(centro: Ponto): void {
    this.modo = "solta";
    this.centro = { ...centro };
    this.conterNoCeu();
  }

  /**
   * Um quadro da câmera, `intervaloMs` depois do anterior: aproxima do planeta seguido, que está em `planetaSeguido`,
   * ou afasta até o céu inteiro. O planeta que saiu do céu solta a câmera.
   */
  avancar(intervaloMs: number, planetaSeguido: Ponto | undefined, palco: PalcoDoCeu): void {
    if (this.modo === "solta") return;
    if (this.modo === "voltando") {
      this.aproximarDaVista({ zoom: this.zoomDeRepouso, centro: CENTRO_DO_CEU }, intervaloMs, false);
      const chegouAoCeuInteiro =
        Math.abs(this.zoom - this.zoomDeRepouso) < 0.002 * this.zoomDeRepouso &&
        Math.abs(this.centro.x - CENTRO_DO_CEU.x) < 0.5 &&
        Math.abs(this.centro.y - CENTRO_DO_CEU.y) < 0.5;
      if (chegouAoCeuInteiro) {
        this.zoom = this.zoomDeRepouso;
        this.centro = { ...CENTRO_DO_CEU };
        this.modo = "solta";
      }
      return;
    }
    if (planetaSeguido === undefined) {
      this.modo = "solta";
      this.conterNoCeu();
      return;
    }
    const pixelsPorUnidade = this.zoomAoSeguir * pixelsPorUnidadeDoCeu(palco);
    const centroDaParteLivreDoPalco = {
      x: planetaSeguido.x + palco.cobertoADireita / 2 / pixelsPorUnidade,
      y: planetaSeguido.y + palco.cobertoEmbaixo / 2 / pixelsPorUnidade,
    };
    this.aproximarDaVista({ zoom: this.zoomAoSeguir, centro: centroDaParteLivreDoPalco }, intervaloMs, true);
  }

  /** Com o zoom já no lugar, o centro alcança depressa o planeta que se move; antes disso, os dois andam juntos. */
  private aproximarDaVista(alvo: Vista, intervaloMs: number, alcancaOPlanetaDepressa: boolean): void {
    const avanco = 1 - Math.exp(-intervaloMs / TEMPO_DA_APROXIMACAO_MS);
    this.zoom *= (alvo.zoom / this.zoom) ** avanco;
    const zoomJaAlcancado = Math.abs(this.zoom - alvo.zoom) / alvo.zoom < DIFERENCA_DE_ZOOM_JA_ALCANCADO;
    const avancoDoCentro =
      alcancaOPlanetaDepressa && zoomJaAlcancado
        ? 1 - Math.exp(-intervaloMs / TEMPO_PARA_ALCANCAR_O_PLANETA_MS)
        : avanco;
    this.centro = {
      x: this.centro.x + (alvo.centro.x - this.centro.x) * avancoDoCentro,
      y: this.centro.y + (alvo.centro.y - this.centro.y) * avancoDoCentro,
    };
  }

  /** Solta, a vista não passa da borda do céu; mais afastada que o céu inteiro, fica centrada nele. */
  private conterNoCeu(): void {
    if (this.zoom < 1) {
      this.centro = { ...CENTRO_DO_CEU };
      return;
    }
    const metadeDaLargura = LARGURA_DO_CEU / this.zoom / 2;
    const metadeDaAltura = ALTURA_DO_CEU / this.zoom / 2;
    this.centro = {
      x: limitarEntre(this.centro.x, metadeDaLargura, LARGURA_DO_CEU - metadeDaLargura),
      y: limitarEntre(this.centro.y, metadeDaAltura, ALTURA_DO_CEU - metadeDaAltura),
    };
  }
}
