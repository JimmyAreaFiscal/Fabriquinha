export { entregarSkillsDaExecucao } from "./aplicacao/entrega_das_skills.ts";
export {
  criarSkillDeConteudo,
  exigirSkillInstalada,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerSkillInstalada,
  lerSkillsEmbutidas,
  listarCatalogo,
  listarSkillsDaExecucao,
  listarVersoesDoConteudo,
  salvarConteudoDaSkill,
  type SkillEmbutida,
} from "./armazenamento/catalogo_de_skills.ts";
export { extrairSkillDoGit, lerDescricaoDaSkillDoGitEmCache } from "./infra/origem_git.ts";
export { lerSkillDaPasta } from "./infra/origem_pasta.ts";
export { type Skill } from "./nucleo/skill.ts";
