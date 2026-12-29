import { z } from "zod";

const DestinoDeRede = z.string().refine(
  (destino) => {
    const porta = Number(/^[a-z0-9.-]+:(\d+)$/i.exec(destino)?.[1]);
    return porta >= 1 && porta <= 65535;
  },
  { error: (problema) => `"${String(problema.input)}" não é host:porta, como pypi.org:443` },
);

/**
 * A Configuração do Ambiente (CONCEITOS.md §7): onde o trabalho roda, os limites de cada Ambiente que o conjunto cria, a
 * capacidade do conjunto (sem ela, sem teto) e os destinos de rede que o Ambiente alcança. `host_local` por padrão; na
 * `microvm`, cada vaga nasce com estes limites, e o número de CPUs é inteiro.
 */
export const ConfiguracaoDoAmbiente = z
  .strictObject({
    tipo: z.enum(["host_local", "microvm"]).default("host_local"),
    memoria_maxima_mb: z.number().int().min(512).default(2048),
    cpus: z.number().positive().default(2),
    capacidade_do_conjunto: z.number().int().min(1).nullable().default(null),
    destinos_de_rede: z.array(DestinoDeRede).default(["api.anthropic.com:443"]),
  })
  .refine(({ tipo, cpus }) => tipo !== "microvm" || Number.isInteger(cpus), {
    path: ["cpus"],
    error: "no tipo microvm o número de CPUs é inteiro",
  });

export type ConfiguracaoDoAmbiente = z.infer<typeof ConfiguracaoDoAmbiente>;
