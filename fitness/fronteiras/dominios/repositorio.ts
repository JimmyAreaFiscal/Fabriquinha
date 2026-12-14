import type { RegrasDoDominio } from "../motor.ts";

export const REGRAS_DO_REPOSITORIO: RegrasDoDominio = {
  dependeDe: ["ambiente"],
  subdominios: {
    git: [],
    worktree: ["git", "pull_request"],
    pull_request: ["git"],
    commits: ["git"],
    historico: ["git"],
    saas: ["git"],
    coordenacao: ["git", "worktree", "commits", "historico", "pull_request", "saas"],
  },
  processoDoHost: {
    pastasLiberadas: [],
    importamChildProcess: [],
    chamadoresDiretos: [
      "modulos/repositorio/commits/infra/commits_humanos.ts",
      "modulos/repositorio/worktree/infra/limpeza_demanda.ts",
      "modulos/repositorio/worktree/infra/worktree.ts",
      "modulos/repositorio/git/infra/comandos_git.ts",
      "modulos/repositorio/historico/infra/heatmap.ts",
      "modulos/repositorio/saas/infra/cli.ts",
      "modulos/repositorio/saas/infra/conferencia_do_projeto.ts",
    ],
  },
};
