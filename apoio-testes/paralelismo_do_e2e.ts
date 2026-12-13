export const FRACAO_PADRAO_DAS_CPUS_DO_E2E = 0.5;

/** Workers do e2e a partir das CPUs que o processo pode usar de fato (`os.availableParallelism()`), nunca menos que 1. */
export function calcularWorkersDoE2e(
  cpusDisponiveis: number,
  fracaoDasCpus: number = FRACAO_PADRAO_DAS_CPUS_DO_E2E,
): number {
  return Math.max(1, Math.floor(cpusDisponiveis * fracaoDasCpus));
}
