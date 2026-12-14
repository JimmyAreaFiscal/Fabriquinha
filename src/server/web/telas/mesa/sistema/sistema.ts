/**
 * A geometria dos sistemas da constelação: o planeta livre tem o tamanho cheio e as luas dos tickets; o que gira em
 * volta dele é menor e sem luas à mostra, e o que gira em volta deste, menor ainda. Daqui saem o raio de cada nível, a
 * órbita das luas, a órbita dos planetas dependentes e quanto o sistema inteiro ocupa. Funções puras, sem DOM.
 */
import type { PlanetaDaDemanda } from "../constelacao.ts";

export const RAIO_DA_LUA = 2.8;
/** As órbitas são elipses achatadas, para o sistema parecer visto de lado. */
export const ACHATAMENTO_DA_ORBITA = 0.6;

const RAIO_DO_PLANETA_LIVRE = 8;
const RAIO_DO_DEPENDENTE = 5;
const RAIO_DO_DEPENDENTE_DE_DEPENDENTE = 3.5;
const RAIO_DOS_NIVEIS_MAIS_FUNDOS = 3;
const VELOCIDADE_DO_DEPENDENTE = 0.00035;
const VELOCIDADE_DO_DEPENDENTE_DE_DEPENDENTE = 0.0011;
const VELOCIDADE_DOS_NIVEIS_MAIS_FUNDOS = 0.0018;
const RAIO_DA_PRIMEIRA_ORBITA_DAS_LUAS = 18;
const DISTANCIA_ENTRE_ORBITAS_DAS_LUAS = 10;
const LUAS_NA_PRIMEIRA_ORBITA = 6;
const LUAS_A_MAIS_POR_ORBITA = 4;
const FOLGA_ENTRE_AS_LUAS_E_OS_DEPENDENTES = 10;
const FOLGA_ENTRE_O_DEPENDENTE_E_OS_DELE = 4;

/** O raio do planeta pelo nível: o livre é o maior, e cada nível de dependência encolhe até o mínimo. */
export function raioDoNivel(nivel: number): number {
  if (nivel <= 0) return RAIO_DO_PLANETA_LIVRE;
  if (nivel === 1) return RAIO_DO_DEPENDENTE;
  return nivel === 2 ? RAIO_DO_DEPENDENTE_DE_DEPENDENTE : RAIO_DOS_NIVEIS_MAIS_FUNDOS;
}

/** A velocidade angular (rad/ms) com que o planeta do nível gira em volta do dele: os de dentro giram mais depressa. */
export function velocidadeDaOrbitaDoNivel(nivel: number): number {
  if (nivel <= 1) return VELOCIDADE_DO_DEPENDENTE;
  return nivel === 2 ? VELOCIDADE_DO_DEPENDENTE_DE_DEPENDENTE : VELOCIDADE_DOS_NIVEIS_MAIS_FUNDOS;
}

/** A órbita da lua de posição `posicao` (a partir de 0): as de dentro enchem primeiro, cada uma com 4 lugares a mais. */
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

export const raioDaOrbitaDaLua = (orbita: number): number =>
  RAIO_DA_PRIMEIRA_ORBITA_DAS_LUAS + orbita * DISTANCIA_ENTRE_ORBITAS_DAS_LUAS;

/** As medidas do sistema de um planeta, em unidades do céu, com o planeta no tamanho do nível dele. */
export interface SistemaDoPlaneta {
  nivel: number;
  raio: number;
  /** As demandas que giram em volta do planeta, na ordem da constelação. */
  satelites: readonly string[];
  /** Só o planeta livre mostra as luas dos tickets. */
  mostraLuas: boolean;
  /** O raio da órbita da lua mais de fora; sem lua à mostra, o do próprio planeta. */
  raioComLuas: number;
  /** O raio da órbita em que os dependentes giram; sem dependente, 0. */
  raioDaOrbitaDosSatelites: number;
  /** Do centro do planeta à borda do sistema inteiro, na horizontal. */
  extensao: number;
  metadeDaAltura: number;
}

/** O sistema de cada planeta da constelação, medido dos dependentes mais de fora para dentro. */
export function sistemasDosPlanetas(planetas: readonly PlanetaDaDemanda[]): Map<string, SistemaDoPlaneta> {
  const satelitesDaDemanda = Map.groupBy(
    planetas.filter((planeta) => planeta.orbita !== undefined),
    (planeta) => planeta.orbita,
  );
  const sistemas = new Map<string, SistemaDoPlaneta>();
  const medirSistema = (planeta: PlanetaDaDemanda): SistemaDoPlaneta => {
    const satelites = satelitesDaDemanda.get(planeta.demanda) ?? [];
    const maiorExtensaoDosSatelites = Math.max(0, ...satelites.map((satelite) => medirSistema(satelite).extensao));
    const raio = raioDoNivel(planeta.nivel);
    const totalDeLuas = planeta.luasExecutadas + planeta.luasPorFazer;
    const mostraLuas = planeta.nivel === 0 && totalDeLuas > 0;
    const raioComLuas = mostraLuas ? raioDaOrbitaDaLua(orbitaDaLua(totalDeLuas - 1).orbita) : raio;
    const metadeDaAlturaSemSatelites = mostraLuas ? raioComLuas * ACHATAMENTO_DA_ORBITA : raio;
    if (satelites.length === 0) {
      return {
        nivel: planeta.nivel,
        raio,
        satelites: [],
        mostraLuas,
        raioComLuas,
        raioDaOrbitaDosSatelites: 0,
        extensao: raioComLuas,
        metadeDaAltura: metadeDaAlturaSemSatelites,
      };
    }
    const folga = planeta.nivel === 0 ? FOLGA_ENTRE_AS_LUAS_E_OS_DEPENDENTES : FOLGA_ENTRE_O_DEPENDENTE_E_OS_DELE;
    const raioDaOrbitaDosSatelites = raioComLuas + folga + maiorExtensaoDosSatelites;
    return {
      nivel: planeta.nivel,
      raio,
      satelites: satelites.map((satelite) => satelite.demanda),
      mostraLuas,
      raioComLuas,
      raioDaOrbitaDosSatelites,
      extensao: raioDaOrbitaDosSatelites + maiorExtensaoDosSatelites,
      metadeDaAltura: Math.max(
        metadeDaAlturaSemSatelites,
        raioDaOrbitaDosSatelites * ACHATAMENTO_DA_ORBITA + maiorExtensaoDosSatelites,
      ),
    };
  };
  for (const planeta of planetas) sistemas.set(planeta.demanda, medirSistema(planeta));
  return sistemas;
}
