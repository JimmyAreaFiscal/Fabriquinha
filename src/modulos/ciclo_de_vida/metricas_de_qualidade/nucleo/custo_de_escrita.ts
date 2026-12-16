/**
 * Quantos caracteres de texto valem um token. A Fabriquinha mede os tokens por execução, não por artefato: os tokens de
 * um artefato são estimados pelo tamanho do texto que o agente escreveu nele.
 */
const CARACTERES_POR_TOKEN = 4;

/** Os tokens de saída que escrever um texto com esses caracteres custou, estimados pelo tamanho dele. */
export const tokensEstimadosDoTexto = (caracteres: number): number => Math.ceil(caracteres / CARACTERES_POR_TOKEN);

/** Quanto custa, em dólares, escrever os tokens pelo preço de saída do modelo, dado em dólares por milhão de tokens. */
export const custoDeEscreverTokens = (tokens: number, usdPorMilhaoDeTokensDeSaida: number): number =>
  (tokens * usdPorMilhaoDeTokensDeSaida) / 1_000_000;
