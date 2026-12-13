/**
 * A cena da constelação no céu de 1200 × 600: os corpos da física que cada leitura da constelação pede (a estrela de
 * cada demanda, o rastro dela, o céu das entregas e os polos das Etapas trabalhando) e o quadro que o montador desenha.
 * Sem DOM: o montador só copia o quadro para o SVG.
 */
import { caminhoDaDemanda } from "../../apresentacao/render.ts";
import type { Constelacao, EstrelaDaDemanda } from "./constelacao.ts";
import { avancarFisica, type Corpo, type Ponto } from "./fisica.ts";

export const LARGURA_DO_CEU = 1200;
export const ALTURA_DO_CEU = 600;
export const Y_DO_EIXO = 552;

const X_DA_PRIMEIRA_COLUNA = 60;
const LARGURA_DAS_COLUNAS = 940;
const Y_DA_PRIMEIRA_ESTRELA = 130;
const DISTANCIA_ENTRE_ESTRELAS_DA_COLUNA = 95;
const DESNIVEL_DAS_COLUNAS_IMPARES = 40;
const Y_MAIS_BAIXO_DAS_ESTRELAS = 430;
const Y_DOS_POLOS_DAS_ETAPAS = 482;
const CENTRO_DAS_ENTREGAS: Ponto = { x: 1105, y: 270 };
/** @testes o teste confere que a linha de quem aguarda chega ao polo Você */
export const POSICAO_DE_VOCE: Ponto = { x: 530, y: 44 };
const DURACAO_DO_BRILHO_DE_NASCIMENTO_MS = 900;
const PASSOS_PARA_ASSENTAR = 160;

export const xDaColuna = (indice: number, totalDeColunas: number): number =>
  X_DA_PRIMEIRA_COLUNA + (indice * LARGURA_DAS_COLUNAS) / Math.max(1, totalDeColunas - 1);

/** Onde a estrela da demanda descansa: na coluna dela, as da mesma coluna uma abaixo da outra. */
/** @testes o teste confere o espaçamento e o limite de baixo da coluna */
export const alvoDaEstrela = (indiceDaColuna: number, ordemNaColuna: number, totalDeColunas: number): Ponto => ({
  x: xDaColuna(indiceDaColuna, totalDeColunas),
  y: Math.min(
    Y_MAIS_BAIXO_DAS_ESTRELAS,
    Y_DA_PRIMEIRA_ESTRELA +
      ordemNaColuna * DISTANCIA_ENTRE_ESTRELAS_DA_COLUNA +
      (indiceDaColuna % 2) * DESNIVEL_DAS_COLUNAS_IMPARES,
  ),
});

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

export interface EstrelaDesenhada extends PontoDesenhado {
  href: string;
  rotulo: string;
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
  estrelas: EstrelaDesenhada[];
  polos: PoloDesenhado[];
}

type LigacaoDaEstrela = { tipo: "voce" } | { tipo: "agente"; polo: Corpo } | { tipo: "nenhuma" };

interface EstrelaNaCena {
  estrela: EstrelaDaDemanda;
  corpo: Corpo;
  rastro: Corpo[];
  ligacao: LigacaoDaEstrela;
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
  private estrelas = new Map<string, EstrelaNaCena>();
  private entregas: EntregaNaCena[] = [];
  private polos = new Map<string, PoloNaCena>();
  private aguardamVoce = 0;
  private jaLeu = false;
  private corposCriados = 0;

  /** Todos os corpos da física: polos, entregas, estrelas e rastros. */
  corpos(): Corpo[] {
    return [
      ...[...this.polos.values()].map((polo) => polo.corpo),
      ...this.entregas.map((entrega) => entrega.corpo),
      ...[...this.estrelas.values()].flatMap((naCena) => [naCena.corpo, ...naCena.rastro]),
    ];
  }

  /** Cria, mira e larga os corpos para a leitura nova; o que nasce depois da primeira leitura brilha ao nascer. */
  sincronizar(constelacao: Constelacao, agora: number): void {
    const nasceuEm = this.jaLeu ? agora : Number.NEGATIVE_INFINITY;
    this.polos = this.polosDa(constelacao, nasceuEm);
    this.entregas = this.entregasDa(constelacao, nasceuEm);
    this.estrelas = this.estrelasDa(constelacao, nasceuEm);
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

  private corpoDeOutraEstrelaDaDemanda(demanda: string): Corpo | undefined {
    return [...this.estrelas.values()].find((naCena) => naCena.estrela.demanda === demanda)?.corpo;
  }

  private polosDa(constelacao: Constelacao, nasceuEm: number): Map<string, PoloNaCena> {
    const polos = new Map<string, PoloNaCena>();
    for (const { etapa, rotulo } of constelacao.etapasTrabalhando) {
      const xDasEstrelasDaEtapa = constelacao.estrelas
        .filter((estrela) => estrela.etapaEmExecucao === etapa)
        .map((estrela) => xDaColuna(estrela.indiceDaColuna, constelacao.colunas.length));
      const xMedio =
        xDasEstrelasDaEtapa.length > 0
          ? xDasEstrelasDaEtapa.reduce((soma, x) => soma + x, 0) / xDasEstrelasDaEtapa.length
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
        entregaAnterior.get(demanda) ?? this.criarCorpo(this.corpoDeOutraEstrelaDaDemanda(demanda) ?? alvo, nasceuEm);
      corpo.alvo = alvo;
      return { demanda, corpo };
    });
  }

  private estrelasDa(constelacao: Constelacao, nasceuEm: number): Map<string, EstrelaNaCena> {
    const estrelas = new Map<string, EstrelaNaCena>();
    const estrelasNaColuna = new Map<number, number>();
    for (const estrela of constelacao.estrelas) {
      const ordemNaColuna = estrelasNaColuna.get(estrela.indiceDaColuna) ?? 0;
      estrelasNaColuna.set(estrela.indiceDaColuna, ordemNaColuna + 1);
      const alvo = alvoDaEstrela(estrela.indiceDaColuna, ordemNaColuna, constelacao.colunas.length);
      const anterior = this.estrelas.get(estrela.ref);
      const origem = this.corpoDeOutraEstrelaDaDemanda(estrela.demanda) ?? { x: alvo.x - 40, y: alvo.y + 30 };
      const corpo = anterior?.corpo ?? this.criarCorpo(origem, nasceuEm, { massa: 2 });
      corpo.alvo = alvo;
      const rastro = anterior?.rastro.slice(0, estrela.tamanhoDoRastro) ?? [];
      while (rastro.length < estrela.tamanhoDoRastro) {
        const pai = rastro.at(-1) ?? corpo;
        rastro.push(
          this.criarCorpo({ x: pai.x - 6, y: pai.y + (rastro.length % 2 === 0 ? 4 : -4) }, nasceuEm, { pai }),
        );
      }
      estrelas.set(estrela.ref, { estrela, corpo, rastro, ligacao: this.ligacaoDa(estrela) });
    }
    return estrelas;
  }

  private ligacaoDa(estrela: EstrelaDaDemanda): LigacaoDaEstrela {
    if (estrela.aguardaVoce) return { tipo: "voce" };
    const polo = estrela.etapaEmExecucao === undefined ? undefined : this.polos.get(estrela.etapaEmExecucao);
    return polo ? { tipo: "agente", polo: polo.corpo } : { tipo: "nenhuma" };
  }

  /** O que desenhar no instante `agora`: linhas, rastros e entregas, as estrelas das demandas e os polos. */
  quadro(agora: number): QuadroDaCena {
    const quadro: QuadroDaCena = { linhas: [], pontos: [], estrelas: [], polos: [] };
    const brilhoDoNascimento = (corpo: Corpo): number =>
      Math.max(0, 1 - (agora - corpo.nasceuEm) / DURACAO_DO_BRILHO_DE_NASCIMENTO_MS);
    this.desenharEntregas(quadro, brilhoDoNascimento);
    for (const naCena of this.estrelas.values()) this.desenharEstrela(naCena, quadro, agora, brilhoDoNascimento);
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

  private desenharEntregas(quadro: QuadroDaCena, brilhoDoNascimento: (corpo: Corpo) => number): void {
    this.entregas.forEach(({ demanda, corpo }, posicao) => {
      const anterior = this.entregas[posicao - 1];
      if (anterior)
        quadro.linhas.push(linhaEntre(`entrega:${demanda}:anterior`, anterior.corpo, corpo, "linha-entrega"));
      const tresAntes = posicao % 3 === 0 ? this.entregas[posicao - 3] : undefined;
      if (tresAntes) {
        quadro.linhas.push(linhaEntre(`entrega:${demanda}:atalho`, tresAntes.corpo, corpo, "linha-entrega", 0.6));
      }
      const raio = 2.2 * (1 + 1.5 * brilhoDoNascimento(corpo));
      quadro.pontos.push({ chave: `entrega:${demanda}`, x: corpo.x, y: corpo.y, raio, classe: "ponto-entrega" });
    });
  }

  private desenharEstrela(
    { estrela, corpo, rastro, ligacao }: EstrelaNaCena,
    quadro: QuadroDaCena,
    agora: number,
    brilhoDoNascimento: (corpo: Corpo) => number,
  ): void {
    rastro.forEach((pontoDoRastro, posicao) => {
      const chave = `rastro:${estrela.ref}:${String(posicao)}`;
      quadro.linhas.push(linhaEntre(chave, rastro[posicao - 1] ?? corpo, pontoDoRastro, "linha-rastro"));
      const raio = 1.6 * (1 + 1.5 * brilhoDoNascimento(pontoDoRastro));
      quadro.pontos.push({ chave, x: pontoDoRastro.x, y: pontoDoRastro.y, raio, classe: "ponto-rastro" });
    });
    const ondulacao = 0.6 + 0.4 * Math.sin(agora * 0.004 + corpo.fase);
    if (ligacao.tipo === "voce") {
      quadro.linhas.push(linhaEntre(`${estrela.ref}:voce`, corpo, POSICAO_DE_VOCE, "linha-voce", ondulacao));
    }
    if (ligacao.tipo === "agente") {
      quadro.linhas.push(linhaEntre(`${estrela.ref}:agente`, corpo, ligacao.polo, "linha-agente", ondulacao));
    }
    for (const bloqueio of estrela.bloqueios) {
      const bloqueadora = this.corpoDeOutraEstrelaDaDemanda(bloqueio);
      if (bloqueadora) {
        quadro.linhas.push(linhaEntre(`${estrela.ref}:bloqueio:${bloqueio}`, bloqueadora, corpo, "linha-bloqueio"));
      }
    }
    quadro.estrelas.push({
      chave: `estrela:${estrela.ref}`,
      x: corpo.x,
      y: corpo.y,
      raio: 6 * (1 + 0.8 * brilhoDoNascimento(corpo)),
      classe: estrela.aguardaVoce ? "estrela estrela-aguarda" : "estrela",
      href: caminhoDaDemanda(estrela.demanda),
      rotulo: `${estrela.ref} ${rotuloCurto(estrela.titulo)}`,
      descricao: [
        estrela.ref,
        estrela.titulo,
        estrela.projeto,
        estrela.rotuloDaColuna,
        ...(estrela.aguardaVoce ? ["aguarda você"] : []),
      ].join(" · "),
    });
  }
}
