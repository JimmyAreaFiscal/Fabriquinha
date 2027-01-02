const setTimeoutReal = globalThis.setTimeout;
const INTERVALO_ENTRE_CONSULTAS_MS = 5;

/** Consulta a condição até ela valer, com o relógio real mesmo que o teste simule o dele. */
export async function esperarCondicaoOuFalhar(
  condicao: () => boolean | Promise<boolean>,
  oQueSeEspera: string,
  limiteMs = 15_000,
): Promise<void> {
  const prazo = performance.now() + limiteMs;
  while (!(await condicao())) {
    if (performance.now() >= prazo) throw new Error(`tempo esgotado esperando: ${oQueSeEspera}`);
    await new Promise((resolver) => setTimeoutReal(resolver, INTERVALO_ENTRE_CONSULTAS_MS));
  }
}
