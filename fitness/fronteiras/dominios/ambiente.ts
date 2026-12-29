import type { RegrasDoDominio } from "../motor.ts";

/** O Ambiente em si: os adapters que executam no host e na vaga, e o gerador que cria e elimina as vagas. */
const PASTAS_DO_AMBIENTE_QUE_FALAM_COM_O_HOST = [
  "modulos/ambiente/execucao/infra/",
  "modulos/ambiente/sandboxes/infra/",
];

/** Regras de fronteira do domínio Ambiente (MELHORIAS §8); o motor (../motor.ts) explica os campos. */
export const REGRAS_DO_AMBIENTE: RegrasDoDominio = {
  dependeDe: [],
  subdominios: {
    sandboxes: [],
    execucao: ["sandboxes"],
    vez_do_e2e: [],
  },
  processoDoHost: {
    pastasLiberadas: PASTAS_DO_AMBIENTE_QUE_FALAM_COM_O_HOST,
    importamChildProcess: [],
    chamadoresDiretos: [],
  },
};
