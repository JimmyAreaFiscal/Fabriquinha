import type { RegrasDoDominio } from "../motor.ts";

export const REGRAS_DO_REPOSITORIO: RegrasDoDominio = {
  dependeDe: ["ambiente"],
  subdominios: {
    git: [],
    worktree: ["git", "pull_request"],
    pull_request: [],
    commits: ["git"],
    historico: ["git"],
    hospedagem: ["git"],
    coordenacao: ["git", "worktree", "commits", "historico", "hospedagem"],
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
      "modulos/repositorio/hospedagem/infra/conferencia_do_projeto.ts",
      "modulos/repositorio/hospedagem/infra/pr.ts",
    ],
  },
};
