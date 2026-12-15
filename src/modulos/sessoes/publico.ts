/**
 * A fachada de Sessões de IA (MELHORIAS §9): a montagem e a interface `SessoesDeAgente`, com os tipos de entrada e saída
 * dela. A política (prompt, modelo, capacidades, a resposta automática a uma pergunta) chega pronta de quem pede; o
 * contexto (demanda, ticket) chega como identificador opaco. Sessão, execução e chamada ao modelo têm identificações
 * distintas: `IdDaSessao`, `IdDaExecucao`, e a chamada só existe somada no Uso da execução.
 */
export {
  compactarConversasDasSessoes,
  comprimirLogsEPromptsDasExecucoes,
  type ContextoDaSessao,
  contextoDaExecucao,
  type ConversaDaSessao,
  Execucao,
  type ExecucaoAberta,
  type ExecucaoLancada,
  type FalhaDaExecucao,
  type FiltroDeSessoes,
  type IdDaExecucao,
  type IdDaSessao,
  type MontagemDasSessoesDeAgente,
  montarSessoesDeAgente,
  removerSaidasDasExecucoes,
  type PedidoDasMetricasDeUso,
  type PedidoDeSessao,
  type PreparoDoLancamento,
  type RespostaAutomaticaDaDemanda,
  type RespostaAoDialogo,
  type ResumoDaSessaoComSituacao as ResumoDaSessao,
  Sessao,
  type SessoesDeAgente,
  type SubidaDasSessoes,
  type UsoPorContexto,
} from "./execucao/publico.ts";
export { type Harness, type LancamentoDoTicket, type LinhaDeUso, ModoTrabalho } from "./harness/publico.ts";
export {
  ARQUIVO_DA_MEMORIA,
  type ArquivoAtualDaMemoria,
  apagarFeedbackPendente,
  editarArquivoDaMemoria,
  editarFeedbackPendente,
  entregarMemoriaDaPersona,
  type ExecucaoDoReprocessamento,
  lerArquivoDaMemoria,
  lerHistoricoDoArquivoDaMemoria,
  listarEntradasDaPersona,
  listarMemoriaDaPersona,
  listarReprocessamentosDaPersona,
  nomeValidoDoArquivoDaMemoria,
  OrigemDaMemoria,
  registrarEntradaDaMemoria,
  registrarFeedbackDaPersona,
  reprocessarMemoriasDaDemanda,
  reverterArquivoDaMemoria,
  type VersaoDaMemoria,
} from "./memoria/publico.ts";
export {
  exigirNomesDeFerramentasPreenchidos,
  FERRAMENTAS_DE_LEITURA_E_EDICAO,
  FERRAMENTAS_DO_AGENTE,
  FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES,
} from "./tools/publico.ts";
export { ConfiguracaoDoModelo, Effort, Modelo } from "./modelos/publico.ts";
export {
  AlteracaoDaPersona,
  alterarPersona,
  type AlteracaoRegistrada,
  buscarPersona,
  criarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  listarPersonas,
  NovaPersona,
  Persona,
  sementeDoRostoDaPersona,
  svgDoRostoDaPersona,
} from "./personas/publico.ts";
export { type CustoDoUso, Uso, type UsoDeclarado } from "./metricas_de_execucao/publico.ts";
export type {
  Dialogo,
  EventoDaSessao,
  Mensagem,
  PerguntaDoAgente,
  RespostaAPergunta,
  RespostaAutomatica,
  Situacao,
} from "./conversa/publico.ts";
export {
  criarSkillDeConteudo,
  entregarSkillsDaExecucao,
  exigirSkillInstalada,
  extrairSkillDoGit,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerDescricaoDaSkillDoGitEmCache,
  lerSkillDaPasta,
  lerSkillInstalada,
  lerSkillsEmbutidas,
  listarCatalogo,
  listarSkillsDaExecucao,
  listarVersoesDoConteudo,
  salvarConteudoDaSkill,
  type Skill,
  type SkillEmbutida,
} from "./skills/publico.ts";
