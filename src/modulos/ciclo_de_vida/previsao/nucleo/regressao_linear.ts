/**
 * O modelo preditivo da duração de relógio de cada Etapa: mínimos quadrados sobre as variáveis de tamanho da demanda,
 * treinado com os tickets concluídos nos últimos 90 dias. Com poucas amostras do projeto, treina com os tickets da
 * Etapa em todos os projetos, tendo a média da Etapa no projeto como variável; sem amostra na janela, usa a média
 * histórica da Etapa.
 */
import type { EtapaTicket } from "../../etapas/publico.ts";

/** As variáveis de tamanho de um ticket: o que a demanda e a rodada dele planejam. */
export interface Tamanho {
  arquivos: number;
  rodadas: number;
  criterios: number;
  ticketsDaRodada: number;
}

/** Um ticket concluído: quanto tempo de relógio a Etapa levou, quando terminou e o tamanho que tinha. */
export interface AmostraDeEtapa {
  etapa: EtapaTicket;
  projeto: string;
  duracaoMs: number;
  concluidaEmMs: number;
  tamanho: Tamanho;
}

/** A duração prevista, em milissegundos, de um ticket da Etapa no projeto, com o tamanho dado. */
type PrevisorDeDuracao = (projeto: string, tamanho: Tamanho) => number;

/** O modelo de cada Etapa que tem algum ticket concluído; a Etapa sem histórico nenhum não tem. */
export type ModelosDasEtapas = ReadonlyMap<EtapaTicket, PrevisorDeDuracao>;

const JANELA_DO_TREINO_MS = 90 * 24 * 3_600_000;
const MINIMO_DE_AMOSTRAS = 3;
const PENALIDADE_DE_CRISTA = 1e-6;
const PRECISAO_DO_DESVIO = 1e-9;

const elemento = <T>(lista: readonly T[], indice: number): T => lista[indice] as T;
const soma = (valores: readonly number[]): number => valores.reduce((total, valor) => total + valor, 0);
const media = (valores: readonly number[]): number => soma(valores) / valores.length;

const variaveisDoTamanho = ({ arquivos, rodadas, criterios, ticketsDaRodada }: Tamanho): number[] => [
  arquivos,
  rodadas,
  criterios,
  ticketsDaRodada,
];

/** Resolve o sistema pela eliminação de Gauss; cada linha traz os coeficientes e, no fim, o termo independente. */
function resolverSistema(linhas: readonly number[][]): number[] {
  const [pivo, ...demais] = linhas;
  if (pivo === undefined) return [];
  const reduzidas = demais.map((linha) => {
    const fator = elemento(linha, 0) / elemento(pivo, 0);
    return linha.slice(1).map((valor, coluna) => valor - fator * elemento(pivo, coluna + 1));
  });
  const resto = resolverSistema(reduzidas);
  const contribuicaoDoResto = soma(resto.map((valor, coluna) => valor * elemento(pivo, coluna + 1)));
  return [(elemento(pivo, pivo.length - 1) - contribuicaoDoResto) / elemento(pivo, 0), ...resto];
}

/**
 * Ajusta o alvo às variáveis por mínimos quadrados, com variáveis padronizadas e uma penalidade mínima de crista: a
 * variável constante sai do ajuste e as colineares dividem o peso, então o sistema sempre tem solução.
 */
function ajustarMinimosQuadrados(
  linhas: readonly number[][],
  alvos: readonly number[],
): (variaveis: readonly number[]) => number {
  const colunas = elemento(linhas, 0).map((_, coluna) => linhas.map((linha) => elemento(linha, coluna)));
  const medias = colunas.map(media);
  const desvios = colunas.map((valores, coluna) =>
    Math.sqrt(media(valores.map((valor) => (valor - elemento(medias, coluna)) ** 2))),
  );
  const variaveisUteis = desvios.flatMap((desvio, coluna) =>
    desvio > PRECISAO_DO_DESVIO * Math.max(1, Math.abs(elemento(medias, coluna))) ? [coluna] : [],
  );
  const padronizar = (variaveis: readonly number[]): number[] =>
    variaveisUteis.map(
      (coluna) => (elemento(variaveis, coluna) - elemento(medias, coluna)) / elemento(desvios, coluna),
    );
  const padronizadas = linhas.map(padronizar);
  const mediaDoAlvo = media(alvos);
  const sistema = variaveisUteis.map((_, a) => [
    ...variaveisUteis.map(
      (__, b) =>
        soma(padronizadas.map((linha) => elemento(linha, a) * elemento(linha, b))) +
        (a === b ? PENALIDADE_DE_CRISTA * alvos.length : 0),
    ),
    soma(padronizadas.map((linha, i) => elemento(linha, a) * (elemento(alvos, i) - mediaDoAlvo))),
  ]);
  const pesos = resolverSistema(sistema);
  return (variaveis) =>
    mediaDoAlvo + soma(padronizar(variaveis).map((valor, coluna) => valor * elemento(pesos, coluna)));
}

const ajustarAsAmostras = (
  amostras: readonly AmostraDeEtapa[],
  variaveisExtras: (amostra: AmostraDeEtapa) => number[],
) =>
  ajustarMinimosQuadrados(
    amostras.map((amostra) => [...variaveisDoTamanho(amostra.tamanho), ...variaveisExtras(amostra)]),
    amostras.map((amostra) => amostra.duracaoMs),
  );

/** O modelo de uma Etapa, treinado com as amostras da janela: o do projeto, o de todos os projetos ou a média. */
function modeloDaEtapa(janela: readonly AmostraDeEtapa[]): PrevisorDeDuracao {
  const duracoes = (amostras: readonly AmostraDeEtapa[]) => amostras.map((amostra) => amostra.duracaoMs);
  const mediaGeral = media(duracoes(janela));
  const porProjeto = Map.groupBy(janela, (amostra) => amostra.projeto);
  const mediaDaEtapaNoProjeto = (projeto: string): number => {
    const doProjeto = porProjeto.get(projeto);
    return doProjeto === undefined ? mediaGeral : media(duracoes(doProjeto));
  };
  const modelosDosProjetos = new Map(
    [...porProjeto]
      .filter(([, doProjeto]) => doProjeto.length >= MINIMO_DE_AMOSTRAS)
      .map(([projeto, doProjeto]) => [projeto, ajustarAsAmostras(doProjeto, () => [])] as const),
  );
  const modeloDeTodosOsProjetos =
    janela.length >= MINIMO_DE_AMOSTRAS
      ? ajustarAsAmostras(janela, (amostra) => [mediaDaEtapaNoProjeto(amostra.projeto)])
      : undefined;
  return (projeto, tamanho) => {
    const variaveis = variaveisDoTamanho(tamanho);
    const previsto =
      modelosDosProjetos.get(projeto)?.(variaveis) ??
      modeloDeTodosOsProjetos?.([...variaveis, mediaDaEtapaNoProjeto(projeto)]) ??
      mediaGeral;
    return Math.max(0, previsto);
  };
}

/**
 * Treina o modelo de cada Etapa que tem amostra. A janela é a dos últimos 90 dias até `agoraMs`; a Etapa sem amostra
 * nela cai na média de todas as amostras dela.
 */
export function treinarModelos(amostras: readonly AmostraDeEtapa[], agoraMs: number): ModelosDasEtapas {
  return new Map(
    [...Map.groupBy(amostras, (amostra) => amostra.etapa)].map(([etapa, todas]) => {
      const janela = todas.filter((amostra) => amostra.concluidaEmMs >= agoraMs - JANELA_DO_TREINO_MS);
      const mediaHistorica = media(todas.map((amostra) => amostra.duracaoMs));
      return [etapa, janela.length === 0 ? () => mediaHistorica : modeloDaEtapa(janela)] as const;
    }),
  );
}
