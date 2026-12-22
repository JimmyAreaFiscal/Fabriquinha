/**
 * A API de Verificações (MELHORIAS §11): roda testes, e2e, fitness, Sonar e os hooks do commit na worktree e classifica
 * cada resultado em sucesso, reprovação técnica ou falha de infraestrutura (regra 10). Testes, fitness e Sonar deixam o
 * registro que vira Evidência; os hooks do commit e a conferência do PR produzem só o resultado (regra 9). A configuração
 * do projeto chega como dado (`ProjetoAVerificar`).
 */
export { coletarVerificacoes } from "./coleta_das_verificacoes.ts";
export {
  arquivoDoLogDoCheck,
  baixarLogDoCheckFalho,
  descricaoDoCheckFalho,
  descricaoDosChecksFalhos,
} from "./descricao_do_check_falho.ts";
export { descricaoDosComentariosAbertos } from "./descricao_dos_comentarios_abertos.ts";
export { motivoDoComentarioAberto } from "../../nucleo/verificacoes/comentario_aberto.ts";
export { ConferenciaDoPR } from "../../infra/verificacoes/conferencia_do_pr.ts";
export { HooksDoCommit } from "../../infra/verificacoes/hooks_do_commit.ts";
export { VerificacaoDeFitness } from "../../infra/verificacoes/tipos_de_verificacao/fitness.ts";
export type { OpcoesSonar } from "../../infra/verificacoes/tipos_de_verificacao/sonar.ts";
export {
  type Falha,
  montarVerificacoesDaEtapa,
  type RegistroDaVerificacao,
} from "../../infra/verificacoes/verificacao.ts";
export { linhasDeFalha } from "../../nucleo/verificacoes/linhas_de_falha.ts";
export type { ProjetoAVerificar } from "../../nucleo/verificacoes/projeto_a_verificar.ts";
export type { ResultadoDaVerificacao } from "../../nucleo/verificacoes/verificacao.ts";
