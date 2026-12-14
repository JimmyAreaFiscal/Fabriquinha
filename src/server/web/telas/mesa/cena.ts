/**
 * A cena da constelação no céu de 1200 × 600: os corpos da física que cada leitura da constelação pede (o planeta de
 * cada demanda, o céu das entregas e os polos das Etapas trabalhando), as luas que orbitam cada planeta e o quadro que
 * o montador desenha. Sem DOM: o montador só copia o quadro para o SVG.
 */
import { caminhoDaDemanda } from "../../apresentacao/render.ts";
import { colunasDoPlaneta, type Constelacao, type PlanetaDaDemanda } from "./constelacao.ts";
import { avancarFisica, type Corpo, type Ponto } from "./fisica.ts";

export const LARGURA_DO_CEU = 1200;
export const ALTURA_DO_CEU = 600;
export const Y_DO_EIXO = 552;

const X_DA_PRIMEIRA_COLUNA = 60;
const LARGURA_DAS_COLUNAS = 940;
const Y_DO_PRIMEIRO_PLANETA = 130;
const DISTANCIA_ENTRE_PLANETAS_DA_COLUNA = 95;
const DESNIVEL_DAS_COLUNAS_IMPARES = 40;
const Y_MAIS_BAIXO_DOS_PLANETAS = 430;
const Y_DOS_POLOS_DAS_ETAPAS = 482;
const CENTRO_DAS_ENTREGAS: Ponto = { x: 1105, y: 270 };
/** @testes o teste confere que a linha de quem aguarda chega ao polo Você */
export const POSICAO_DE_VOCE: Ponto = { x: 530, y: 44 };
const DURACAO_DO_BRILHO_DE_NASCIMENTO_MS = 900;
const PASSOS_PARA_ASSENTAR = 160;
const RAIO_DO_PLANETA = 8;
const RAIO_DA_LUA = 2.8;
const RAIO_DA_PRIMEIRA_ORBITA = 18;
const DISTANCIA_ENTRE_ORBITAS = 10;
const LUAS_NA_PRIMEIRA_ORBITA = 6;
const LUAS_A_MAIS_POR_ORBITA = 4;
/** As órbitas são elipses achatadas, para o sistema parecer visto de lado. */
const ACHATAMENTO_DA_ORBITA = 0.6;
const VELOCIDADE_DA_PRIMEIRA_ORBITA = 0.0009;
const DISTANCIA_DO_ROTULO_AO_SISTEMA = 6;

export const xDaColuna = (indice: number, totalDeColunas: number): number =>
  X_DA_PRIMEIRA_COLUNA + (indice * LARGURA_DAS_COLUNAS) / Math.max(1, totalDeColunas - 1);

/** Onde o planeta da demanda descansa: na coluna dele, os da mesma coluna um abaixo do outro. */
/** @testes o teste confere o espaçamento e o limite de baixo da coluna */
export const alvoDoPlaneta = (indiceDaColuna: number, ordemNaColuna: number, totalDeColunas: number): Ponto => ({
  x: xDaColuna(indiceDaColuna, totalDeColunas),
  y: Math.min(
    Y_MAIS_BAIXO_DOS_PLANETAS,
    Y_DO_PRIMEIRO_PLANETA +
      ordemNaColuna * DISTANCIA_ENTRE_PLANETAS_DA_COLUNA +
      (indiceDaColuna % 2) * DESNIVEL_DAS_COLUNAS_IMPARES,
  ),
});

/** A órbita da lua de posição `posicao` (a partir de 0): as de dentro enchem primeiro, cada uma com 4 lugares a mais. */
/** @testes o teste confere quantas luas cabem em cada órbita */
export function orbitaDaLua(posicao: number): { orbita: number; lugar: number; lugaresNaOrbita: number } {
  let orbita = 0;
  let primeiraDaOrbita = 0;
  let lugaresNaOrbita = LUAS_NA_PRIMEIRA_ORBITA;
  while (posicao >= primeiraDaOrbita + lugaresNaOrbita) {
    primeiraDaOrbita += lugaresNaOrbita;
    orbita += 1;
    lugaresNaOrbita += LUAS_A_MAIS_POR_ORBITA;
  }
  return { orbita, lugar: posicao - primeiraDaOrbita, lugaresNaOrbita };
}

const raioDaOrbita = (orbita: number): number => RAIO_DA_PRIMEIRA_ORBITA + orbita * DISTANCIA_ENTRE_ORBITAS;

/** A metade da altura do sistema do planeta: a da órbita mais de fora, ou a do próprio planeta sem lua. */
const metadeDaAlturaDoSistema = (totalDeLuas: number): number =>
  totalDeLuas === 0 ? RAIO_DO_PLANETA : raioDaOrbita(orbitaDaLua(totalDeLuas - 1).orbita) * ACHATAMENTO_DA_ORBITA;

/** O lugar da k-ésima entrega numa espiral em volta do centro do céu das entregas. */
/** @testes o teste confere que a espiral cabe à direita das colunas */
export const alvoDaEntrega = (posicao: number): Ponto => ({
  x: CENTRO_DAS_ENTREGAS.x + Math.cos(posicao * 2.4) * 13 * Math.sqrt(posicao + 1),
  y: CENTRO_DAS_ENTREGAS.y + Math.sin(posicao * 2.4) * 19 * Math.sqrt(posicao + 1),
});

interface EstrelaDoFundo {
  x: number;
  y: number;
  raio: number;
  duracao: string;
  atraso: string;
}

/** As estrelas que só cintilam no fundo, sempre nos mesmos lugares. */
export function estrelasDoFundo(): EstrelaDoFundo[] {
  let semente = 7;
  const proximoAleatorio = (): number => {
    semente = (semente * 9301 + 49297) % 233280;
    return semente / 233280;
  };
  return Array.from({ length: 70 }, () => ({
    x: Math.round(proximoAleatorio() * LARGURA_DO_CEU),
    y: Math.round(proximoAleatorio() * (Y_DO_EIXO - 20)),
    raio: proximoAleatorio() < 0.2 ? 1 : 0.6,
    duracao: `${(2 + proximoAleatorio() * 4).toFixed(1)}s`,
    atraso: `${(proximoAleatorio() * 4).toFixed(1)}s`,
  }));
}

export interface LinhaDesenhada {
  chave: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  classe: string;
  opacidade: number;
}

export interface PontoDesenhado {
  chave: string;
  x: number;
  y: number;
  raio: number;
  classe: string;
}

export interface PlanetaDesenhado extends PontoDesenhado {
  href: string;
  rotulo: string;
  yDoRotulo: number;
  descricao: string;
}

export interface PoloDesenhado {
  chave: string;
  x: number;
  y: number;
  rotulo: string;
  classe: string;
}

export interface QuadroDaCena {
  linhas: LinhaDesenhada[];
  pontos: PontoDesenhado[];
  planetas: PlanetaDesenhado[];
  polos: PoloDesenhado[];
}

interface PlanetaNaCena {
  planeta: PlanetaDaDemanda;
  corpo: Corpo;
  /** Quando cada lua apareceu, na ordem das luas: as executadas primeiro. */
  nascimentoDasLuas: number[];
  polosQueTrabalham: { etapa: string; corpo: Corpo }[];
}

interface EntregaNaCena {
  demanda: string;
  corpo: Corpo;
}

interface PoloNaCena {
  etapa: string;
  rotulo: string;
  corpo: Corpo;
}

const TAMANHO_DO_ROTULO = 30;
const rotuloCurto = (titulo: string): string =>
  titulo.length > TAMANHO_DO_ROTULO ? `${titulo.slice(0, TAMANHO_DO_ROTULO - 1)}…` : titulo;

const quantosTickets = (quantidade: number): string =>
  `${String(quantidade)} ${quantidade === 1 ? "ticket" : "tickets"}`;

/** Quantos tickets as luas do planeta contam, para quem não vê as luas. */
function descricaoDasLuas({ luasExecutadas, luasPorFazer }: PlanetaDaDemanda): string {
  const executados = luasExecutadas === 1 ? "executado" : "executados";
  if (luasExecutadas === 0) return luasPorFazer === 0 ? "sem tickets" : `${quantosTickets(luasPorFazer)} por fazer`;
  if (luasPorFazer === 0) return `${quantosTickets(luasExecutadas)} ${executados}`;
  return `${quantosTickets(luasExecutadas)} ${executados} e ${String(luasPorFazer)} por fazer`;
}

const linhaEntre = (chave: string, de: Ponto, ate: Ponto, classe: string, opacidade = 1): LinhaDesenhada => ({
  chave,
  x1: de.x,
  y1: de.y,
  x2: ate.x,
  y2: ate.y,
  classe,
  opacidade,
});

export class CenaDaConstelacao {
  private planetas = new Map<string, PlanetaNaCena>();
  private entregas: EntregaNaCena[] = [];
  private polos = new Map<string, PoloNaCena>();
  private aguardamVoce = 0;
  private jaLeu = false;
  private corposCriados = 0;

  /** Todos os corpos da física: polos, entregas e planetas; as luas só orbitam o planeta, fora da física. */
  corpos(): Corpo[] {
    return [
      ...[...this.polos.values()].map((polo) => polo.corpo),
      ...this.entregas.map((entrega) => entrega.corpo),
      ...[...this.planetas.values()].map((naCena) => naCena.corpo),
    ];
  }

  /** Cria, mira e larga os corpos para a leitura nova; o que nasce depois da primeira leitura brilha ao nascer. */
  sincronizar(constelacao: Constelacao, agora: number): void {
    const nasceuEm = this.jaLeu ? agora : Number.NEGATIVE_INFINITY;
    this.polos = this.polosDa(constelacao, nasceuEm);
    this.entregas = this.entregasDa(constelacao, nasceuEm);
    this.planetas = this.planetasDa(constelacao, nasceuEm);
    this.aguardamVoce = constelacao.aguardamVoce;
    this.jaLeu = true;
  }

  avancar(agora: number): void {
    avancarFisica(this.corpos(), agora);
  }

  /** Leva os corpos até perto do descanso de uma vez, sem animação: a primeira leitura e o céu pausado. */
  assentar(agora: number): void {
    const corpos = this.corpos();
    for (let passo = 0; passo < PASSOS_PARA_ASSENTAR; passo += 1) avancarFisica(corpos, agora);
  }

  private criarCorpo(origem: Ponto, nasceuEm: number, resto: Partial<Corpo> = {}): Corpo {
    this.corposCriados += 1;
    return { x: origem.x, y: origem.y, vx: 0, vy: 0, massa: 1, fase: this.corposCriados * 1.7, nasceuEm, ...resto };
  }

  private polosDa(constelacao: Constelacao, nasceuEm: number): Map<string, PoloNaCena> {
    const polos = new Map<string, PoloNaCena>();
    for (const { etapa, rotulo } of constelacao.etapasTrabalhando) {
      const xDosPlanetasDaEtapa = constelacao.planetas
        .filter((planeta) => planeta.etapasEmExecucao.includes(etapa))
        .map((planeta) => xDaColuna(planeta.indiceDaColuna, constelacao.colunas.length));
      const xMedio =
        xDosPlanetasDaEtapa.length > 0
          ? xDosPlanetasDaEtapa.reduce((soma, x) => soma + x, 0) / xDosPlanetasDaEtapa.length
          : X_DA_PRIMEIRA_COLUNA + LARGURA_DAS_COLUNAS / 2;
      const alvo = { x: xMedio, y: Y_DOS_POLOS_DAS_ETAPAS };
      const corpo = this.polos.get(etapa)?.corpo ?? this.criarCorpo(alvo, nasceuEm, { massa: 3 });
      corpo.alvo = alvo;
      polos.set(etapa, { etapa, rotulo, corpo });
    }
    return polos;
  }

  private entregasDa(constelacao: Constelacao, nasceuEm: number): EntregaNaCena[] {
    const entregaAnterior = new Map(this.entregas.map((entrega) => [entrega.demanda, entrega.corpo]));
    return constelacao.entregues.map((demanda, posicao) => {
      const alvo = alvoDaEntrega(posicao);
      const corpo =
        entregaAnterior.get(demanda) ?? this.criarCorpo(this.planetas.get(demanda)?.corpo ?? alvo, nasceuEm);
      corpo.alvo = alvo;
      return { demanda, corpo };
    });
  }

  private planetasDa(constelacao: Constelacao, nasceuEm: number): Map<string, PlanetaNaCena> {
    const planetas = new Map<string, PlanetaNaCena>();
    const planetasNaColuna = new Map<number, number>();
    for (const planeta of constelacao.planetas) {
      const ordemNaColuna = planetasNaColuna.get(planeta.indiceDaColuna) ?? 0;
      planetasNaColuna.set(planeta.indiceDaColuna, ordemNaColuna + 1);
      const alvo = alvoDoPlaneta(planeta.indiceDaColuna, ordemNaColuna, constelacao.colunas.length);
      const anterior = this.planetas.get(planeta.demanda);
      const corpo = anterior?.corpo ?? this.criarCorpo({ x: alvo.x - 40, y: alvo.y + 30 }, nasceuEm, { massa: 2 });
      corpo.alvo = alvo;
      const totalDeLuas = planeta.luasExecutadas + planeta.luasPorFazer;
      const nascimentoDasLuas = anterior?.nascimentoDasLuas.slice(0, totalDeLuas) ?? [];
      while (nascimentoDasLuas.length < totalDeLuas) nascimentoDasLuas.push(nasceuEm);
      const polosQueTrabalham = planeta.etapasEmExecucao.flatMap((etapa) => {
        const polo = this.polos.get(etapa);
        return polo ? [{ etapa, corpo: polo.corpo }] : [];
      });
      planetas.set(planeta.demanda, { planeta, corpo, nascimentoDasLuas, polosQueTrabalham });
    }
    return planetas;
  }

  /** O que desenhar no instante `agora`: linhas, luas e entregas, os planetas das demandas e os polos. */
  quadro(agora: number): QuadroDaCena {
    const quadro: QuadroDaCena = { linhas: [], pontos: [], planetas: [], polos: [] };
    const brilhoDoNascimento = (nasceuEm: number): number =>
      Math.max(0, 1 - (agora - nasceuEm) / DURACAO_DO_BRILHO_DE_NASCIMENTO_MS);
    this.desenharEntregas(quadro, brilhoDoNascimento);
    for (const naCena of this.planetas.values()) this.desenharPlaneta(naCena, quadro, agora, brilhoDoNascimento);
    for (const { etapa, rotulo, corpo } of this.polos.values()) {
      quadro.polos.push({ chave: `polo:${etapa}`, x: corpo.x, y: corpo.y, rotulo, classe: "polo polo-etapa" });
    }
    quadro.polos.push({
      chave: "polo:voce",
      ...POSICAO_DE_VOCE,
      rotulo: "Você",
      classe: this.aguardamVoce > 0 ? "polo polo-voce polo-ativo" : "polo polo-voce",
    });
    return quadro;
  }

  private desenharEntregas(quadro: QuadroDaCena, brilhoDoNascimento: (nasceuEm: number) => number): void {
    this.entregas.forEach(({ demanda, corpo }, posicao) => {
      const anterior = this.entregas[posicao - 1];
      if (anterior)
        quadro.linhas.push(linhaEntre(`entrega:${demanda}:anterior`, anterior.corpo, corpo, "linha-entrega"));
      const tresAntes = posicao % 3 === 0 ? this.entregas[posicao - 3] : undefined;
      if (tresAntes) {
        quadro.linhas.push(linhaEntre(`entrega:${demanda}:atalho`, tresAntes.corpo, corpo, "linha-entrega", 0.6));
      }
      const raio = 2.2 * (1 + 1.5 * brilhoDoNascimento(corpo.nasceuEm));
      quadro.pontos.push({ chave: `entrega:${demanda}`, x: corpo.x, y: corpo.y, raio, classe: "ponto-entrega" });
    });
  }

  /** As luas giram em volta do planeta, as de dentro mais depressa; as por fazer ficam vazadas. */
  private desenharLuas(
    { planeta, corpo, nascimentoDasLuas }: PlanetaNaCena,
    quadro: QuadroDaCena,
    agora: number,
    brilhoDoNascimento: (nasceuEm: number) => number,
  ): void {
    nascimentoDasLuas.forEach((nasceuEm, posicao) => {
      const { orbita, lugar, lugaresNaOrbita } = orbitaDaLua(posicao);
      const velocidade = VELOCIDADE_DA_PRIMEIRA_ORBITA / (1 + orbita * 0.5);
      const angulo = corpo.fase + agora * velocidade + (lugar * 2 * Math.PI) / lugaresNaOrbita;
      const raioDaOrbitaDaLua = raioDaOrbita(orbita);
      quadro.pontos.push({
        chave: `lua:${planeta.demanda}:${String(posicao)}`,
        x: corpo.x + Math.cos(angulo) * raioDaOrbitaDaLua,
        y: corpo.y + Math.sin(angulo) * raioDaOrbitaDaLua * ACHATAMENTO_DA_ORBITA,
        raio: RAIO_DA_LUA * (1 + 1.5 * brilhoDoNascimento(nasceuEm)),
        classe: posicao < planeta.luasExecutadas ? "lua" : "lua lua-por-fazer",
      });
    });
  }

  private desenharPlaneta(
    naCena: PlanetaNaCena,
    quadro: QuadroDaCena,
    agora: number,
    brilhoDoNascimento: (nasceuEm: number) => number,
  ): void {
    const { planeta, corpo, nascimentoDasLuas, polosQueTrabalham } = naCena;
    this.desenharLuas(naCena, quadro, agora, brilhoDoNascimento);
    const ondulacao = 0.6 + 0.4 * Math.sin(agora * 0.004 + corpo.fase);
    const { colunaQueAguardaVoce } = planeta;
    const aguardaVoce = colunaQueAguardaVoce !== undefined;
    if (aguardaVoce) {
      quadro.linhas.push(linhaEntre(`${planeta.demanda}:voce`, corpo, POSICAO_DE_VOCE, "linha-voce", ondulacao));
    }
    for (const polo of polosQueTrabalham) {
      const chave = `${planeta.demanda}:agente:${polo.etapa}`;
      quadro.linhas.push(linhaEntre(chave, corpo, polo.corpo, "linha-agente", ondulacao));
    }
    for (const bloqueio of planeta.bloqueios) {
      const bloqueadora = this.planetas.get(bloqueio)?.corpo;
      if (bloqueadora) {
        quadro.linhas.push(linhaEntre(`${planeta.demanda}:bloqueio:${bloqueio}`, bloqueadora, corpo, "linha-bloqueio"));
      }
    }
    quadro.planetas.push({
      chave: `planeta:${planeta.demanda}`,
      x: corpo.x,
      y: corpo.y,
      raio: RAIO_DO_PLANETA * (1 + 0.8 * brilhoDoNascimento(corpo.nasceuEm)),
      classe: aguardaVoce ? "planeta planeta-aguarda" : "planeta",
      href: caminhoDaDemanda(planeta.demanda),
      rotulo: `${planeta.demanda} ${rotuloCurto(planeta.titulo)}`,
      yDoRotulo: -(metadeDaAlturaDoSistema(nascimentoDasLuas.length) + DISTANCIA_DO_ROTULO_AO_SISTEMA),
      descricao: [
        planeta.demanda,
        planeta.titulo,
        planeta.projeto,
        colunasDoPlaneta(planeta),
        descricaoDasLuas(planeta),
        ...(aguardaVoce ? [`aguarda você em ${colunaQueAguardaVoce}`] : []),
      ].join(" · "),
    });
  }
}
