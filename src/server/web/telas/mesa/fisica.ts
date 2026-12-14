/**
 * A física da constelação: cada corpo é atraído pelo seu alvo, repele os vizinhos próximos e deriva de leve, para o céu
 * nunca ficar parado. Um passo a cada 40 ms; função pura sobre os corpos.
 */

export interface Ponto {
  x: number;
  y: number;
}

export interface Corpo extends Ponto {
  vx: number;
  vy: number;
  /** Quanto o corpo empurra os vizinhos: o polo da Etapa empurra mais que o planeta, e este mais que a entrega. */
  massa: number;
  /** A defasagem da deriva, para os corpos não derivarem juntos. */
  fase: number;
  nasceuEm: number;
  alvo?: Ponto;
}

export const INTERVALO_DO_PASSO_MS = 40;

const ATRACAO_DO_ALVO = 0.018;
const FORCA_DA_REPULSAO = 26;
const ALCANCE_DA_REPULSAO_AO_QUADRADO = 3600;
const AMORTECIMENTO = 0.82;
const FORCA_DA_DERIVA = 0.03;

function forcaDaRepulsao(corpo: Corpo, vizinhos: readonly Corpo[]): Ponto {
  const forca = { x: 0, y: 0 };
  for (const vizinho of vizinhos) {
    const dx = corpo.x - vizinho.x;
    const dy = corpo.y - vizinho.y;
    const distanciaAoQuadrado = dx * dx + dy * dy;
    if (vizinho === corpo || distanciaAoQuadrado > ALCANCE_DA_REPULSAO_AO_QUADRADO || distanciaAoQuadrado < 0.01) {
      continue;
    }
    const distancia = Math.sqrt(distanciaAoQuadrado);
    const intensidade = (FORCA_DA_REPULSAO / distanciaAoQuadrado) * vizinho.massa;
    forca.x += (dx / distancia) * intensidade;
    forca.y += (dy / distancia) * intensidade;
  }
  return forca;
}

/** Um passo da física em todos os corpos, no instante `agora` (ms), que move a deriva. */
export function avancarFisica(corpos: readonly Corpo[], agora: number): void {
  for (const corpo of corpos) {
    const forca = {
      x: Math.sin(agora * 0.0008 + corpo.fase) * FORCA_DA_DERIVA,
      y: Math.cos(agora * 0.0007 + corpo.fase) * FORCA_DA_DERIVA,
    };
    if (corpo.alvo) {
      forca.x += (corpo.alvo.x - corpo.x) * ATRACAO_DO_ALVO;
      forca.y += (corpo.alvo.y - corpo.y) * ATRACAO_DO_ALVO;
    }
    const repulsao = forcaDaRepulsao(corpo, corpos);
    corpo.vx = (corpo.vx + forca.x + repulsao.x) * AMORTECIMENTO;
    corpo.vy = (corpo.vy + forca.y + repulsao.y) * AMORTECIMENTO;
    corpo.x += corpo.vx;
    corpo.y += corpo.vy;
  }
}
