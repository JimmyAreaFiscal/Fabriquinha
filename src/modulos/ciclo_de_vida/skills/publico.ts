export { entregarSkillsDaExecucao } from "./aplicacao/entrega_das_skills.ts";
export {
  acrescentarAoPadraoGlobalDaEtapa,
  ajustarSkillDaEtapaNoProjeto,
  criarSkillDeConteudo,
  desfazerAjusteDaSkillNoProjeto,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerAtribuicaoGravadaDaEtapa,
  lerSkillInstalada,
  lerSkillsEmbutidas,
  listarCatalogo,
  listarSkillsDaExecucao,
  listarVersoesDoConteudo,
  retirarDoPadraoGlobalDaEtapa,
  salvarConteudoDaSkill,
  type SkillEmbutida,
} from "./armazenamento/catalogo_de_skills.ts";
export { extrairSkillDoGit, lerDescricaoDaSkillDoGitEmCache } from "./infra/origem_git.ts";
export { lerSkillDaPasta } from "./infra/origem_pasta.ts";
export {
  exigirSkillRetiravelDaEtapa,
  skillsAtribuidasNaEtapa,
  skillsEmbutidasDaEtapa,
} from "./nucleo/atribuicao_por_etapa.ts";
export { type Skill } from "./nucleo/skill.ts";
