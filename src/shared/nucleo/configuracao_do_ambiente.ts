import { z } from "zod";

/**
 * A Configuração do Ambiente (CONCEITOS.md §7): onde o trabalho roda, os limites de cada Ambiente que o conjunto cria e a
 * capacidade do conjunto (sem ela, sem teto). `host_local` por padrão; no container, cada um nasce com estes limites.
 */
export const ConfiguracaoDoAmbiente = z.strictObject({
  tipo: z.enum(["host_local", "container"]).default("host_local"),
  memoria_maxima_mb: z.number().int().min(512).default(2048),
  cpus: z.number().positive().default(2),
  capacidade_do_conjunto: z.number().int().min(1).nullable().default(null),
});

export type ConfiguracaoDoAmbiente = z.infer<typeof ConfiguracaoDoAmbiente>;
