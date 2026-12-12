/** Regras de fronteira do domínio Interação: os eventos de como o Auditor responde e conversa; o motor (../motor.ts) explica os campos. */
import type { RegrasDoDominio } from "../motor.ts";

export const REGRAS_DA_INTERACAO: RegrasDoDominio = {
  dependeDe: [],
  subdominios: { auditor: [] },
  processoDoHost: { pastasLiberadas: [], importamChildProcess: [], chamadoresDiretos: [] },
};
