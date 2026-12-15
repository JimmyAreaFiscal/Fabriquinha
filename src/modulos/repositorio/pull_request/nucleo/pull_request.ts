import { z } from "zod";

/** O PR do Espaço: lido de um lugar só (`pull_request`), por rodada ou, sem rodada, o final da demanda. */
export const PullRequest = z.object({
  numero: z.number().int().positive(),
  url: z.url(),
  head: z.string().min(1),
  estado: z.enum(["aberto", "integrado", "fechado"]),
});

export type PullRequest = z.infer<typeof PullRequest>;

/** O PR como a demanda o guarda: o da rodada, ou o final, sem `rodada_id`. */
type PullRequestDaDemanda = PullRequest & { rodada_id?: number };

/** A única busca do PR por rodada: o da rodada ou, com `rodada_id` indefinido, o final da demanda. */
export const prDoEscopo = <T extends { rodada_id?: number }>(
  pull_requests: readonly T[] | undefined,
  rodada_id: number | undefined,
): T | undefined => pull_requests?.find((pr) => pr.rodada_id === rodada_id);

/** A leitura única do PR do Espaço: o da rodada ou, sem rodada, o final da demanda. */
export function prDoEspaco(
  ag: { pull_requests?: readonly PullRequestDaDemanda[] | undefined },
  rodada_id: number | undefined,
): PullRequest | undefined {
  const achado = prDoEscopo(ag.pull_requests, rodada_id);
  return achado && { numero: achado.numero, url: achado.url, head: achado.head, estado: achado.estado };
}
