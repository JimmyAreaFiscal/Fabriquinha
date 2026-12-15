import type { RegrasDoDominio } from "../motor.ts";

/** As sessões de agente: o único que lança o pi e consulta o modelo. */
export const ARQUIVO_DO_CONDUTOR = "modulos/sessoes/execucao/aplicacao/motor_das_sessoes.ts";
/** O adapter pi, que implementa `.lancar(` e `.perguntar(`. */
export const ARQUIVO_DO_HARNESS = "modulos/sessoes/harness/infra/pi/harness_pi.ts";
/** O adapter Claude Code, que também implementa `.lancar(` e `.perguntar(`. */
export const ARQUIVO_DO_HARNESS_CLAUDE_CODE = "modulos/sessoes/harness/infra/claude/harness_claude_code.ts";

export const REGRAS_DE_SESSOES: RegrasDoDominio = {
  dependeDe: ["ambiente", "repositorio"],
  subdominios: {
    harness: ["modelos"],
    tools: [],
    modelos: [],
    personas: ["modelos"],
    memoria: ["harness", "personas", "execucao"],
    conversa: ["harness"],
    execucao: ["harness", "conversa", "metricas_de_execucao", "modelos", "tools"],
    metricas_de_execucao: ["harness", "modelos"],
    skills: ["harness"],
  },
  processoDoHost: {
    pastasLiberadas: [],
    importamChildProcess: [ARQUIVO_DO_HARNESS],
    chamadoresDiretos: [ARQUIVO_DO_HARNESS, ARQUIVO_DO_HARNESS_CLAUDE_CODE],
  },
};
