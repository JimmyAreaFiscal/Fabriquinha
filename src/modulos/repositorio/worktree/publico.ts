export { ocupanteDoAmbiente } from "./aplicacao/ambiente_do_espaco.ts";
export { espacoDaDemanda, espacoDaRodada, EspacoDeTrabalho, espacoDoTicket } from "./nucleo/espaco_da_worktree.ts";
export { branchDemanda, branchRodada, ocupanteDoDono } from "./nucleo/nome_do_espaco.ts";
export { limparDemanda, pendenciasDeLimpeza, pendenciasDoEspaco, sobrasDaDemanda } from "./infra/limpeza_demanda.ts";
export { descartarAlteracoes, removerWorktrees } from "./infra/worktree.ts";
export {
  atualizarWorktreeDemandaComBase,
  atualizarWorktreeRodada,
  avancarWorktreeDemanda,
  garantirWorktreeDemandaDizendoSeBuscouBase,
  garantirWorktreeRodada,
  type ResultadoAtualizacao,
} from "./infra/worktree-demanda.ts";
