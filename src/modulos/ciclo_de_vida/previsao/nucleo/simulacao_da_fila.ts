/**
 * A simulação da fila do Despacho: as trilhas de tickets de todas as demandas disputam as vagas do limite global de
 * paralelismo, na ordem em que vêm; cada trilha anda um ticket por vez, e o ticket já em execução ocupa a vaga dele
 * desde o começo. A trilha que espera outras só entra na fila quando todas elas terminam. Devolve quando cada trilha
 * termina.
 */

/** Um ticket da trilha: quanto falta para ele terminar e se já está em execução. */
export interface PassoNaFila {
  duracaoMs: number;
  emExecucao: boolean;
}

interface TrilhaEmAndamento {
  passos: readonly PassoNaFila[];
  proximo: number;
  terminaEmMs: number | undefined;
  fimMs: number;
}

const SEM_FIM = -1;

const elemento = <T>(lista: readonly T[], indice: number): T => lista[indice] as T;
const passoDaVez = ({ passos, proximo }: TrilhaEmAndamento): PassoNaFila => elemento(passos, proximo);

/** Quanto falta de um ticket em execução: o previsto menos o decorrido, nunca abaixo de zero. */
export const restanteDoTicket = (previstoMs: number, decorridoMs: number): number =>
  Math.max(0, previstoMs - decorridoMs);

/**
 * O instante, em milissegundos a partir de agora, em que cada trilha termina o último ticket; `esperas` diz, pelo índice
 * da trilha, os índices das trilhas que ela espera terminar antes de entrar na fila.
 */
export function simularFila(
  trilhas: readonly (readonly PassoNaFila[])[],
  limiteDeParalelismo: number,
  esperas: ReadonlyMap<number, readonly number[]> = new Map(),
): number[] {
  const andamentos: TrilhaEmAndamento[] = trilhas.map((passos) => ({
    passos,
    proximo: 0,
    terminaEmMs: undefined,
    fimMs: SEM_FIM,
  }));
  let agoraMs = 0;
  const iniciar = (trilha: TrilhaEmAndamento): void => {
    trilha.terminaEmMs = agoraMs + passoDaVez(trilha).duracaoMs;
    trilha.proximo += 1;
  };
  const esperaOutraTrilha = (indice: number): boolean =>
    (esperas.get(indice) ?? []).some((anterior) => elemento(andamentos, anterior).fimMs === SEM_FIM);
  while (andamentos.some((trilha) => trilha.fimMs === SEM_FIM)) {
    const esperando = andamentos.filter(
      (trilha, indice) => trilha.terminaEmMs === undefined && trilha.fimMs === SEM_FIM && !esperaOutraTrilha(indice),
    );
    const jaEmExecucao = esperando.filter((trilha) => passoDaVez(trilha).emExecucao);
    const naFila = esperando.filter((trilha) => !jaEmExecucao.includes(trilha));
    jaEmExecucao.forEach(iniciar);
    const ocupadas = andamentos.filter((trilha) => trilha.terminaEmMs !== undefined).length;
    const vagas = Math.max(0, Math.max(1, limiteDeParalelismo) - ocupadas);
    naFila.slice(0, vagas).forEach(iniciar);
    const emExecucao = andamentos.flatMap((trilha) => (trilha.terminaEmMs === undefined ? [] : [trilha.terminaEmMs]));
    agoraMs = Math.min(...emExecucao);
    for (const trilha of andamentos.filter((candidata) => candidata.terminaEmMs === agoraMs)) {
      trilha.terminaEmMs = undefined;
      if (trilha.proximo === trilha.passos.length) trilha.fimMs = agoraMs;
    }
  }
  return andamentos.map((trilha) => trilha.fimMs);
}
