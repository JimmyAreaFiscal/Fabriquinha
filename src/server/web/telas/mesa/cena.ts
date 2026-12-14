/**
 * A cena da constelação no céu de 1200 × 600: os corpos da física que cada leitura da constelação pede (o planeta de
 * cada demanda livre, o céu das entregas e os polos das Etapas trabalhando), as luas que orbitam cada planeta, os
 * planetas das demandas bloqueadas, que giram em volta do planeta de quem as bloqueia, e o quadro que o montador
 * desenha. O planeta que muda de lugar (foi liberado, passou a girar em volta de outro) voa em arco até o lugar novo.
 * Sem DOM: o montador só copia o quadro para o SVG.
 */
import { colunasDoPlaneta, type Constelacao, type PlanetaDaDemanda } from "./constelacao.ts";
import { avancarFisica, INTERVALO_DO_PASSO_MS, type Corpo, type Ponto } from "./fisica.ts";
import {
  ACHATAMENTO_DA_ORBITA,
  orbitaDaLua,
  RAIO_DA_LUA,
  raioDaOrbitaDaLua,
  raioDoNivel,
  type SistemaDoPlaneta,
  sistemasDosPlanetas,
  velocidadeDaOrbitaDoNivel,
} from "./sistema/sistema.ts";

export const LARGURA_DO_CEU = 1200;
export const ALTURA_DO_CEU = 600;
export const Y_DO_EIXO = 552;

const X_DA_PRIMEIRA_COLUNA = 60;
const LARGURA_DAS_COLUNAS = 940;
const Y_DO_PRIMEIRO_PLANETA = 130;
const DISTANCIA_MINIMA_ENTRE_PLANETAS_DA_COLUNA = 95;
const FOLGA_ENTRE_SISTEMAS_DA_COLUNA = 34;
const DESNIVEL_DAS_COLUNAS_IMPARES = 40;
const Y_MAIS_BAIXO_DOS_PLANETAS = 430;
const Y_DOS_POLOS_DAS_ETAPAS = 482;
const CENTRO_DAS_ENTREGAS: Ponto = { x: 1105, y: 270 };
/** @testes o teste confere que a linha de quem aguarda chega ao polo Você */
export const POSICAO_DE_VOCE: Ponto = { x: 530, y: 44 };
const DURACAO_DO_BRILHO_DE_NASCIMENTO_MS = 900;
const PASSOS_PARA_ASSENTAR = 160;
const VELOCIDADE_DA_PRIMEIRA_ORBITA = 0.0009;
const DURACAO_DO_VOO_MS = 1700;
const ALTURA_MAXIMA_DO_ARCO_DO_VOO = 40;
const TEMPO_PARA_MUDAR_DE_TAMANHO_MS = 380;
const AVANCO_DO_TAMANHO_POR_PASSO = 1 - Math.exp(-INTERVALO_DO_PASSO_MS / TEMPO_PARA_MUDAR_DE_TAMANHO_MS);
const OPACIDADE_MINIMA_DAS_LUAS_A_MOSTRA = 0.01;
const RAIO_MINIMO_DA_ORBITA_A_MOSTRA = 1;
const FOLGA_DO_ALVO_DO_CLIQUE_EM_PIXELS = 5;
const FOLGA_DO_ANEL_DA_SELECAO_EM_PIXELS = 2;
const DISTANCIA_DO_ROTULO_EM_PIXELS = 12;
const FOLGA_DO_ROTULO_DO_DEPENDENTE_EM_PIXELS = 9;
const DESCIDA_DO_ROTULO_ABAIXO_DO_DEPENDENTE_EM_PIXELS = 8;

/** O valor de uma chave que o mapa tem com certeza: os mapas da cena são montados com todos os planetas da constelação. */
const valorDaChavePresente = <Chave, Valor>(mapa: ReadonlyMap<Chave, Valor>, chave: Chave): Valor =>
  mapa.get(chave) as Valor;

export const xDaColuna = (indice: number, totalDeColunas: number): number =>
  X_DA_PRIMEIRA_COLUNA + (indice * LARGURA_DAS_COLUNAS) / Math.max(1, totalDeColunas - 1);

/**
 * Onde cada planeta livre descansa: na coluna dele, os da mesma coluna um abaixo do outro, com espaço para o sistema
 * de cada um (as luas e os planetas que giram em volta), até o limite de baixo da coluna.
 */
/** @testes o teste confere o espaçamento e o limite de baixo da coluna */
export function alvosDosPlanetasLivres(
  planetas: readonly PlanetaDaDemanda[],
  sistemas: ReadonlyMap<string, SistemaDoPlaneta>,
  totalDeColunas: number,
): Map<string, Ponto> {
  const alvos = new Map<string, Ponto>();
  const ultimoDaColuna = new Map<number, { y: number; metadeDaAltura: number }>();
  for (const planeta of planetas.filter((livre) => livre.orbita === undefined)) {
    const { metadeDaAltura } = valorDaChavePresente(sistemas, planeta.demanda);
    const anterior = ultimoDaColuna.get(planeta.indiceDaColuna);
    const y = anterior
      ? anterior.y +
        Math.max(
          DISTANCIA_MINIMA_ENTRE_PLANETAS_DA_COLUNA,
          anterior.metadeDaAltura + metadeDaAltura + FOLGA_ENTRE_SISTEMAS_DA_COLUNA,
        )
      : Y_DO_PRIMEIRO_PLANETA + (planeta.indiceDaColuna % 2) * DESNIVEL_DAS_COLUNAS_IMPARES;
    ultimoDaColuna.set(planeta.indiceDaColuna, { y, metadeDaAltura });
    alvos.set(planeta.demanda, {
      x: xDaColuna(planeta.indiceDaColuna, totalDeColunas),
      y: Math.min(Y_MAIS_BAIXO_DOS_PLANETAS, y),
    });
  }
  return alvos;
}

/** O lugar da k-ésima entrega numa espiral em volta do centro do céu das entregas. */
/** @testes o teste confere que a espiral cabe à direita das colunas */
export const alvoDaEntrega = (posicao: number): Ponto => ({
  x: CENTRO_DAS_ENTREGAS.x + Math.cos(posicao * 2.4) * 13 * Math.sqrt(posicao + 1),
  y: CENTRO_DAS_ENTREGAS.y + Math.sin(posicao * 2.4) * 19 * Math.sqrt(posicao + 1),
});

interface EstrelaDoFundo {
  x: number;
  y: number;
  espessura: number;
  duracao: string;
  atraso: string;
  /** As estrelas além das bordas do céu só aparecem com a vista afastada ou em tela cheia, e brilham menos. */
  foraDoCeu: boolean;
}

const QUANTIDADE_DE_ESTRELAS = 260;

/** As estrelas que só cintilam no fundo, sempre nos mesmos lugares, do céu e da faixa em volta dele. */
export function estrelasDoFundo(): EstrelaDoFundo[] {
  let semente = 7;
  const proximoAleatorio = (): number => {
    semente = (semente * 9301 + 49297) % 233280;
    return semente / 233280;
  };
  return Array.from({ length: QUANTIDADE_DE_ESTRELAS }, () => {
    const x = Math.round(-LARGURA_DO_CEU + proximoAleatorio() * 3 * LARGURA_DO_CEU);
    const y = Math.round(-ALTURA_DO_CEU + proximoAleatorio() * 3 * ALTURA_DO_CEU);
    return {
      x,
      y,
      espessura: proximoAleatorio() < 0.2 ? 2 : 1.2,
      duracao: `${(2 + proximoAleatorio() * 4).toFixed(1)}s`,
      atraso: `${(proximoAleatorio() * 4).toFixed(1)}s`,
      foraDoCeu: x < 0 || x > LARGURA_DO_CEU || y < 0 || y > Y_DO_EIXO - 20,
    };
  });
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
  opacidade: number;
}

/** A órbita em que os planetas dependentes giram em volta do planeta de quem os bloqueia. */
export interface OrbitaDesenhada {
  chave: string;
  x: number;
  y: number;
  raioHorizontal: number;
  raioVertical: number;
}

export interface PlanetaDesenhado {
  chave: string;
  demanda: string;
  x: number;
  y: number;
  raio: number;
  /** O raio do círculo invisível que recebe o clique: o do planeta mais uma folga fixa em pixels. */
  raioDoAlvoDoClique: number;
  raioDoAnelDaSelecao: number;
  classe: string;
  /** O nome à mostra: o do planeta livre sempre, o do dependente só quando selecionado. */
  rotulo: string;
  xDoRotulo: number;
  yDoRotulo: number;
  ancoraDoRotulo: "start" | "middle" | "end";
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
  orbitas: OrbitaDesenhada[];
  pontos: PontoDesenhado[];
  planetas: PlanetaDesenhado[];
  polos: PoloDesenhado[];
}

/** O voo do planeta que mudou de lugar: de onde saiu e quando. */
interface VooDoPlaneta {
  origem: Ponto;
  inicio: number;
}

/** O lugar do planeta que gira em volta de outro: em volta de qual e qual é a vez dele entre os que giram juntos. */
interface LugarNaOrbita {
  mestre: PlanetaNaCena;
  posicaoEntreOsIrmaos: number;
  quantidadeDeIrmaos: number;
}

/** O planeta livre tem um corpo da física; o que gira em volta de outro segue o dele, sem corpo. */
type LugarDoPlaneta = { corpo: Corpo } | LugarNaOrbita;

interface PlanetaNaCena {
  planeta: PlanetaDaDemanda;
  sistema: SistemaDoPlaneta;
  lugar: LugarDoPlaneta;
  /** A defasagem das órbitas do sistema e da ondulação das linhas, para os planetas não girarem juntos. */
  fase: number;
  nasceuEm: number;
  voo: VooDoPlaneta | undefined;
  /** O tamanho à mostra, que alcança aos poucos o do nível do planeta. */
  raio: number;
  raioDaOrbitaDosSatelites: number;
  metadeDaAltura: number;
  opacidadeDasLuas: number;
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

/** Devagar na saída e na chegada, depressa no meio do voo. */
const progressoSuaveDoVoo = (decorrido: number): number =>
  decorrido < 0.5 ? 4 * decorrido ** 3 : 1 - (-2 * decorrido + 2) ** 3 / 2;

const opacidadeDasLuasDoNivel = (nivel: number): number => (nivel === 0 ? 1 : 0);

function mesmoLugar(um: LugarDoPlaneta, outro: LugarDoPlaneta): boolean {
  if ("corpo" in um || "corpo" in outro) return "corpo" in um && "corpo" in outro;
  return (
    um.mestre.planeta.demanda === outro.mestre.planeta.demanda &&
    um.posicaoEntreOsIrmaos === outro.posicaoEntreOsIrmaos &&
    um.quantidadeDeIrmaos === outro.quantidadeDeIrmaos
  );
}

export class CenaDaConstelacao {
  private planetas = new Map<string, PlanetaNaCena>();
  private entregas: EntregaNaCena[] = [];
  private polos = new Map<string, PoloNaCena>();
  private aguardamVoce = 0;
  private jaLeu = false;
  private fasesCriadas = 0;
  private demandaSelecionada: string | undefined;

  /** Todos os corpos da física: polos, entregas e planetas livres; as luas e os dependentes só orbitam, fora dela. */
  corpos(): Corpo[] {
    return [
      ...[...this.polos.values()].map((polo) => polo.corpo),
      ...this.entregas.map((entrega) => entrega.corpo),
      ...[...this.planetas.values()].flatMap(({ lugar }) => ("corpo" in lugar ? [lugar.corpo] : [])),
    ];
  }

  /** Cria, mira e larga os corpos para a leitura nova; o que nasce depois da primeira leitura brilha ao nascer. */
  sincronizar(constelacao: Constelacao, agora: number): void {
    const nasceuEm = this.jaLeu ? agora : Number.NEGATIVE_INFINITY;
    const posicoesAntesDaLeitura = this.posicoesDosPlanetas(agora);
    this.polos = this.polosDa(constelacao, nasceuEm);
    this.entregas = this.entregasDa(constelacao, nasceuEm, posicoesAntesDaLeitura);
    this.planetas = this.planetasDa(constelacao, nasceuEm, agora, posicoesAntesDaLeitura);
    this.aguardamVoce = constelacao.aguardamVoce;
    this.jaLeu = true;
  }

  avancar(agora: number): void {
    avancarFisica(this.corpos(), agora);
    for (const naCena of this.planetas.values()) {
      const aproximar = (atual: number, alvo: number): number => atual + (alvo - atual) * AVANCO_DO_TAMANHO_POR_PASSO;
      naCena.raio = aproximar(naCena.raio, naCena.sistema.raio);
      naCena.raioDaOrbitaDosSatelites = aproximar(
        naCena.raioDaOrbitaDosSatelites,
        naCena.sistema.raioDaOrbitaDosSatelites,
      );
      naCena.metadeDaAltura = aproximar(naCena.metadeDaAltura, naCena.sistema.metadeDaAltura);
      naCena.opacidadeDasLuas = aproximar(naCena.opacidadeDasLuas, opacidadeDasLuasDoNivel(naCena.planeta.nivel));
    }
  }

  /**
   * Leva tudo até perto do descanso de uma vez, sem animação, voo nem brilho de nascimento: a primeira leitura e o céu
   * pausado, em que o relógio não anda para eles terminarem.
   */
  assentar(agora: number): void {
    for (const naCena of this.planetas.values()) {
      naCena.voo = undefined;
      naCena.nasceuEm = Number.NEGATIVE_INFINITY;
      naCena.nascimentoDasLuas.fill(Number.NEGATIVE_INFINITY);
    }
    for (const entrega of this.entregas) entrega.corpo.nasceuEm = Number.NEGATIVE_INFINITY;
    for (let passo = 0; passo < PASSOS_PARA_ASSENTAR; passo += 1) this.avancar(agora);
  }

  /** O planeta selecionado mostra o nome e o anel da seleção; `undefined` tira a seleção. */
  selecionar(demanda: string | undefined): void {
    this.demandaSelecionada = demanda;
  }

  /** Onde o planeta da demanda está no instante `agora`; a demanda que saiu do céu não tem lugar. */
  posicaoDoPlaneta(demanda: string, agora: number): Ponto | undefined {
    return this.posicoesDosPlanetas(agora).get(demanda);
  }

  sistemaDoPlaneta(demanda: string): SistemaDoPlaneta | undefined {
    return this.planetas.get(demanda)?.sistema;
  }

  private proximaFase(): number {
    this.fasesCriadas += 1;
    return this.fasesCriadas * 1.7;
  }

  private criarCorpo(origem: Ponto, nasceuEm: number, massa: number): Corpo {
    return { x: origem.x, y: origem.y, vx: 0, vy: 0, massa, fase: this.proximaFase(), nasceuEm };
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
      const corpo = this.polos.get(etapa)?.corpo ?? this.criarCorpo(alvo, nasceuEm, 3);
      corpo.alvo = alvo;
      polos.set(etapa, { etapa, rotulo, corpo });
    }
    return polos;
  }

  private entregasDa(
    constelacao: Constelacao,
    nasceuEm: number,
    posicoesAntesDaLeitura: ReadonlyMap<string, Ponto>,
  ): EntregaNaCena[] {
    const entregaAnterior = new Map(this.entregas.map((entrega) => [entrega.demanda, entrega.corpo]));
    return constelacao.entregues.map((demanda, posicao) => {
      const alvo = alvoDaEntrega(posicao);
      const corpo =
        entregaAnterior.get(demanda) ?? this.criarCorpo(posicoesAntesDaLeitura.get(demanda) ?? alvo, nasceuEm, 1);
      corpo.alvo = alvo;
      return { demanda, corpo };
    });
  }

  private planetasDa(
    constelacao: Constelacao,
    nasceuEm: number,
    agora: number,
    posicoesAntesDaLeitura: ReadonlyMap<string, Ponto>,
  ): Map<string, PlanetaNaCena> {
    const sistemas = sistemasDosPlanetas(constelacao.planetas);
    const alvos = alvosDosPlanetasLivres(constelacao.planetas, sistemas, constelacao.colunas.length);
    const planetas = new Map<string, PlanetaNaCena>();
    const dosMaisProximosDoLivreAosMaisDistantes = constelacao.planetas.toSorted((um, outro) => um.nivel - outro.nivel);
    for (const planeta of dosMaisProximosDoLivreAosMaisDistantes) {
      const sistema = valorDaChavePresente(sistemas, planeta.demanda);
      const anterior = this.planetas.get(planeta.demanda);
      const lugar = this.lugarDoPlaneta(planeta, anterior, { alvos, planetasJaNaCena: planetas, sistemas, nasceuEm });
      const mudouDeLugar = anterior !== undefined && !mesmoLugar(anterior.lugar, lugar);
      const totalDeLuas = planeta.luasExecutadas + planeta.luasPorFazer;
      const nascimentoDasLuas = anterior?.nascimentoDasLuas.slice(0, totalDeLuas) ?? [];
      while (nascimentoDasLuas.length < totalDeLuas) nascimentoDasLuas.push(nasceuEm);
      planetas.set(planeta.demanda, {
        planeta,
        sistema,
        lugar,
        fase: anterior?.fase ?? this.proximaFase(),
        nasceuEm: anterior?.nasceuEm ?? nasceuEm,
        voo: mudouDeLugar
          ? { origem: valorDaChavePresente(posicoesAntesDaLeitura, planeta.demanda), inicio: agora }
          : anterior?.voo,
        raio: anterior?.raio ?? sistema.raio,
        raioDaOrbitaDosSatelites: anterior?.raioDaOrbitaDosSatelites ?? sistema.raioDaOrbitaDosSatelites,
        metadeDaAltura: anterior?.metadeDaAltura ?? sistema.metadeDaAltura,
        opacidadeDasLuas: anterior?.opacidadeDasLuas ?? opacidadeDasLuasDoNivel(planeta.nivel),
        nascimentoDasLuas,
        polosQueTrabalham: planeta.etapasEmExecucao.flatMap((etapa) => {
          const polo = this.polos.get(etapa);
          return polo ? [{ etapa, corpo: polo.corpo }] : [];
        }),
      });
    }
    return new Map(
      constelacao.planetas.map((planeta) => [planeta.demanda, valorDaChavePresente(planetas, planeta.demanda)]),
    );
  }

  /**
   * O lugar do planeta nesta leitura. O livre tem corpo: o que já tinha, o que nasce ao lado do lugar dele ou, no que
   * acaba de ser liberado, um já no lugar, até onde ele voa. O bloqueado gira em volta do planeta de quem o bloqueia.
   */
  private lugarDoPlaneta(
    planeta: PlanetaDaDemanda,
    anterior: PlanetaNaCena | undefined,
    leitura: {
      alvos: ReadonlyMap<string, Ponto>;
      planetasJaNaCena: ReadonlyMap<string, PlanetaNaCena>;
      sistemas: ReadonlyMap<string, SistemaDoPlaneta>;
      nasceuEm: number;
    },
  ): LugarDoPlaneta {
    if (planeta.orbita !== undefined) {
      const irmaos = valorDaChavePresente(leitura.sistemas, planeta.orbita).satelites;
      return {
        mestre: valorDaChavePresente(leitura.planetasJaNaCena, planeta.orbita),
        posicaoEntreOsIrmaos: irmaos.indexOf(planeta.demanda),
        quantidadeDeIrmaos: irmaos.length,
      };
    }
    const alvo = valorDaChavePresente(leitura.alvos, planeta.demanda);
    const corpoAnterior = anterior && "corpo" in anterior.lugar ? anterior.lugar.corpo : undefined;
    const origemDoQueNasce = anterior ? alvo : { x: alvo.x - 40, y: alvo.y + 30 };
    const corpo = corpoAnterior ?? this.criarCorpo(origemDoQueNasce, leitura.nasceuEm, 2);
    corpo.alvo = alvo;
    return { corpo };
  }

  /** Onde cada planeta está no instante `agora`: o livre no corpo dele, o dependente na órbita, e o que voa, no arco. */
  private posicoesDosPlanetas(agora: number): Map<string, Ponto> {
    const posicoes = new Map<string, Ponto>();
    const posicaoDe = (naCena: PlanetaNaCena): Ponto => {
      const jaCalculada = posicoes.get(naCena.planeta.demanda);
      if (jaCalculada) return jaCalculada;
      const posicao = this.posicaoNoVoo(naCena, this.lugarDeDescanso(naCena, agora, posicaoDe), agora);
      posicoes.set(naCena.planeta.demanda, posicao);
      return posicao;
    };
    for (const naCena of this.planetas.values()) posicaoDe(naCena);
    return posicoes;
  }

  private lugarDeDescanso(naCena: PlanetaNaCena, agora: number, posicaoDe: (mestre: PlanetaNaCena) => Ponto): Ponto {
    const { lugar } = naCena;
    if ("corpo" in lugar) return lugar.corpo;
    const { mestre, posicaoEntreOsIrmaos, quantidadeDeIrmaos } = lugar;
    const centro = posicaoDe(mestre);
    const angulo =
      mestre.fase +
      agora * velocidadeDaOrbitaDoNivel(naCena.planeta.nivel) +
      (posicaoEntreOsIrmaos * 2 * Math.PI) / quantidadeDeIrmaos;
    return {
      x: centro.x + Math.cos(angulo) * mestre.raioDaOrbitaDosSatelites,
      y: centro.y + Math.sin(angulo) * mestre.raioDaOrbitaDosSatelites * ACHATAMENTO_DA_ORBITA,
    };
  }

  /** Do ponto de onde o planeta saiu até o lugar novo, num arco que sobe mais quanto mais longe ele vai. */
  private posicaoNoVoo({ voo }: PlanetaNaCena, destino: Ponto, agora: number): Ponto {
    if (voo === undefined) return { x: destino.x, y: destino.y };
    const decorrido = Math.min(1, Math.max(0, (agora - voo.inicio) / DURACAO_DO_VOO_MS));
    const progresso = progressoSuaveDoVoo(decorrido);
    const distancia = Math.hypot(destino.x - voo.origem.x, destino.y - voo.origem.y);
    const alturaDoArco = Math.min(ALTURA_MAXIMA_DO_ARCO_DO_VOO, distancia / 4);
    return {
      x: voo.origem.x + (destino.x - voo.origem.x) * progresso,
      y: voo.origem.y + (destino.y - voo.origem.y) * progresso - Math.sin(Math.PI * decorrido) * alturaDoArco,
    };
  }

  /**
   * O que desenhar no instante `agora`: linhas, órbitas, luas e entregas, os planetas das demandas e os polos. O que
   * tem tamanho fixo na tela (a folga do clique, o anel da seleção, a distância do rótulo) é dividido por
   * `escalaDosRotulos`, que cresce com o zoom.
   */
  quadro(agora: number, escalaDosRotulos = 1): QuadroDaCena {
    const quadro: QuadroDaCena = { linhas: [], orbitas: [], pontos: [], planetas: [], polos: [] };
    const brilhoDoNascimento = (nasceuEm: number): number =>
      Math.max(0, 1 - (agora - nasceuEm) / DURACAO_DO_BRILHO_DE_NASCIMENTO_MS);
    this.desenharEntregas(quadro, brilhoDoNascimento);
    const posicoes = this.posicoesDosPlanetas(agora);
    for (const naCena of this.planetas.values()) {
      const posicao = valorDaChavePresente(posicoes, naCena.planeta.demanda);
      this.desenharOrbitaDosSatelites(naCena, posicao, quadro);
      this.desenharLuas(naCena, posicao, quadro, agora, brilhoDoNascimento);
      this.desenharLinhas(naCena, posicao, posicoes, quadro, agora);
      quadro.planetas.push(
        this.planetaDesenhado(naCena, posicao, posicoes, escalaDosRotulos, brilhoDoNascimento(naCena.nasceuEm)),
      );
    }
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
      quadro.pontos.push({
        chave: `entrega:${demanda}`,
        x: corpo.x,
        y: corpo.y,
        raio,
        classe: "ponto-entrega",
        opacidade: 1,
      });
    });
  }

  private desenharOrbitaDosSatelites(naCena: PlanetaNaCena, posicao: Ponto, quadro: QuadroDaCena): void {
    const temSatelites = naCena.sistema.satelites.length > 0;
    if (!temSatelites || naCena.raioDaOrbitaDosSatelites < RAIO_MINIMO_DA_ORBITA_A_MOSTRA) return;
    quadro.orbitas.push({
      chave: `orbita:${naCena.planeta.demanda}`,
      x: posicao.x,
      y: posicao.y,
      raioHorizontal: naCena.raioDaOrbitaDosSatelites,
      raioVertical: naCena.raioDaOrbitaDosSatelites * ACHATAMENTO_DA_ORBITA,
    });
  }

  /**
   * As luas giram em volta do planeta, as de dentro mais depressa; as por fazer ficam vazadas. As órbitas acompanham
   * o tamanho do planeta, e as luas somem aos poucos de quem passa a girar em volta de outro.
   */
  private desenharLuas(
    { planeta, fase, raio, opacidadeDasLuas, nascimentoDasLuas }: PlanetaNaCena,
    posicao: Ponto,
    quadro: QuadroDaCena,
    agora: number,
    brilhoDoNascimento: (nasceuEm: number) => number,
  ): void {
    if (opacidadeDasLuas <= OPACIDADE_MINIMA_DAS_LUAS_A_MOSTRA) return;
    const proporcaoDoPlanetaLivre = raio / raioDoNivel(0);
    nascimentoDasLuas.forEach((nasceuEm, posicaoDaLua) => {
      const { orbita, lugar, lugaresNaOrbita } = orbitaDaLua(posicaoDaLua);
      const velocidade = VELOCIDADE_DA_PRIMEIRA_ORBITA / (1 + orbita * 0.5);
      const angulo = fase + agora * velocidade + (lugar * 2 * Math.PI) / lugaresNaOrbita;
      const raioDaOrbita = raioDaOrbitaDaLua(orbita) * proporcaoDoPlanetaLivre;
      const executada = posicaoDaLua < planeta.luasExecutadas;
      quadro.pontos.push({
        chave: `lua:${planeta.demanda}:${String(posicaoDaLua)}`,
        x: posicao.x + Math.cos(angulo) * raioDaOrbita,
        y: posicao.y + Math.sin(angulo) * raioDaOrbita * ACHATAMENTO_DA_ORBITA,
        raio: RAIO_DA_LUA * (1 + 1.5 * brilhoDoNascimento(nasceuEm)),
        classe: executada ? "lua" : "lua lua-por-fazer",
        opacidade: opacidadeDasLuas * (executada ? 1 : 0.8),
      });
    });
  }

  /** As linhas do planeta: a quem aguarda você, às Etapas que trabalham nele e a quem mais o bloqueia sem ser orbitado. */
  private desenharLinhas(
    { planeta, fase, polosQueTrabalham }: PlanetaNaCena,
    posicao: Ponto,
    posicoes: ReadonlyMap<string, Ponto>,
    quadro: QuadroDaCena,
    agora: number,
  ): void {
    const ondulacao = 0.6 + 0.4 * Math.sin(agora * 0.004 + fase);
    if (planeta.colunaQueAguardaVoce !== undefined) {
      quadro.linhas.push(linhaEntre(`${planeta.demanda}:voce`, posicao, POSICAO_DE_VOCE, "linha-voce", ondulacao));
    }
    for (const polo of polosQueTrabalham) {
      const chave = `${planeta.demanda}:agente:${polo.etapa}`;
      quadro.linhas.push(linhaEntre(chave, posicao, polo.corpo, "linha-agente", ondulacao));
    }
    for (const bloqueio of planeta.bloqueios.filter((demanda) => demanda !== planeta.orbita)) {
      const bloqueadora = posicoes.get(bloqueio);
      if (bloqueadora) {
        quadro.linhas.push(
          linhaEntre(`${planeta.demanda}:bloqueio:${bloqueio}`, bloqueadora, posicao, "linha-bloqueio"),
        );
      }
    }
  }

  private planetaDesenhado(
    naCena: PlanetaNaCena,
    posicao: Ponto,
    posicoes: ReadonlyMap<string, Ponto>,
    escalaDosRotulos: number,
    brilhoDoNascimento: number,
  ): PlanetaDesenhado {
    const { planeta } = naCena;
    const { colunaQueAguardaVoce } = planeta;
    const selecionado = planeta.demanda === this.demandaSelecionada;
    const raio = naCena.raio * (1 + 0.8 * brilhoDoNascimento);
    const classes = [
      "planeta",
      ...(planeta.orbita === undefined ? [] : ["planeta-dependente"]),
      ...(colunaQueAguardaVoce === undefined ? [] : ["planeta-aguarda"]),
      ...(selecionado ? ["planeta-selecionado"] : []),
    ];
    return {
      chave: `planeta:${planeta.demanda}`,
      demanda: planeta.demanda,
      x: posicao.x,
      y: posicao.y,
      raio,
      raioDoAlvoDoClique: raio + FOLGA_DO_ALVO_DO_CLIQUE_EM_PIXELS / escalaDosRotulos,
      raioDoAnelDaSelecao: raio * 1.22 + FOLGA_DO_ANEL_DA_SELECAO_EM_PIXELS / escalaDosRotulos,
      classe: classes.join(" "),
      rotulo: planeta.orbita === undefined || selecionado ? planeta.demanda : "",
      ...this.lugarDoRotulo(naCena, posicao, posicoes, escalaDosRotulos),
      descricao: [
        planeta.demanda,
        planeta.titulo,
        planeta.projeto,
        colunasDoPlaneta(planeta),
        descricaoDasLuas(planeta),
        ...(planeta.orbita === undefined ? [] : [`em órbita de ${planeta.orbita}`]),
        ...(colunaQueAguardaVoce === undefined ? [] : [`aguarda você em ${colunaQueAguardaVoce}`]),
      ].join(" · "),
    };
  }

  /**
   * O rótulo do planeta livre fica embaixo do sistema dele; o do dependente, do lado de fora da órbita, para não cair
   * em cima do planeta em volta do qual ele gira. As coordenadas são relativas ao centro do planeta.
   */
  private lugarDoRotulo(
    naCena: PlanetaNaCena,
    posicao: Ponto,
    posicoes: ReadonlyMap<string, Ponto>,
    escalaDosRotulos: number,
  ): Pick<PlanetaDesenhado, "xDoRotulo" | "yDoRotulo" | "ancoraDoRotulo"> {
    const { lugar, raio, metadeDaAltura } = naCena;
    if ("corpo" in lugar) {
      const baseDoSistema = Math.max(raio * 1.3, metadeDaAltura * (raio / raioDoNivel(0)));
      return {
        xDoRotulo: 0,
        yDoRotulo: baseDoSistema + 3 + DISTANCIA_DO_ROTULO_EM_PIXELS / escalaDosRotulos,
        ancoraDoRotulo: "middle",
      };
    }
    const centroDoMestre = valorDaChavePresente(posicoes, lugar.mestre.planeta.demanda);
    const paraFora = { x: posicao.x - centroDoMestre.x, y: posicao.y - centroDoMestre.y };
    const distancia = Math.hypot(paraFora.x, paraFora.y) || 1;
    const folga = raio * 1.25 + FOLGA_DO_ROTULO_DO_DEPENDENTE_EM_PIXELS / escalaDosRotulos;
    const descida = paraFora.y > 0 ? DESCIDA_DO_ROTULO_ABAIXO_DO_DEPENDENTE_EM_PIXELS / escalaDosRotulos : 0;
    return {
      xDoRotulo: (paraFora.x / distancia) * folga,
      yDoRotulo: (paraFora.y / distancia) * folga + descida,
      ancoraDoRotulo: paraFora.x >= 0 ? "start" : "end",
    };
  }
}
