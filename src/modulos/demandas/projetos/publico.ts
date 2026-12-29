/**
 * A fronteira interna de Projetos (MELHORIAS §12), usada pela gestão de Demandas: cadastra, configura, consulta e remove
 * os projetos e a alocação das personas por etapa. O repositório é conferido pela fachada do Repositório; a configuração
 * é validada com os tipos públicos do Ciclo de Vida.
 */
export { ComandosDePreparacao, etapasDeQueAPersonaEhPadrao, Projeto, ProjetoConfigurado } from "./nucleo/projeto.ts";
export {
  cadastrarProjetoDoFormulario,
  editarProjetoDoFormulario,
  type FormularioDoProjeto,
  gravarConfiguracaoSdlc,
  removerProjeto,
  type SobrasNoDisco,
} from "./aplicacao/cadastro.ts";
export type { ConferirPersonaExistente } from "./aplicacao/configuracao_do_agente.ts";
export {
  type AlocacaoNoProjeto,
  alocacoesDaPersona,
  listarProjetos,
  projetoExistente,
  substituirPersona,
} from "./armazenamento/projetos.ts";
