/**
 * A API dos Sandboxes (MELHORIAS §8), fronteira interna do Ambiente: o conjunto de vagas, quem ocupa cada uma, o uso
 * medido, a criação e a eliminação delas.
 */
export type { AmbienteGravado } from "./armazenamento/ambientes.ts";
export { lerNomeDaInstancia } from "./armazenamento/ambientes.ts";
export {
  ConjuntoDeSandboxes,
  type OcupanteDoAmbiente,
  type ProjetoDoAmbiente,
  type ServicoDoConjunto,
  type SituacaoDoAmbiente,
} from "./aplicacao/conjunto_de_sandboxes.ts";
export { CredenciaisDasVagas } from "./aplicacao/credenciais_das_vagas.ts";
export {
  DIR_DO_PI_NO_HOME,
  GeradorDeAmbientes,
  PADRAO_DE_TOKEN_DO_GITHUB,
  type Recursos,
  sandboxEstaRodando,
} from "./infra/gerador_de_ambientes.ts";
export { abrigarNoAmbiente } from "./infra/pastas_do_ambiente.ts";
