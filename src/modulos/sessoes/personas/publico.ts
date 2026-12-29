/**
 * A API do subdomínio Personas: o cadastro das personas do agente (nome, papel, autor Git, prompt base, modelo e effort),
 * com o histórico das trocas de cada uma, e o rosto ilustrado derivado da semente de cada uma.
 */
export { AlteracaoDaPersona, NovaPersona, Persona } from "./nucleo/persona.ts";
export {
  alterarPersona,
  criarPersona,
  deletarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  recusarPersonaDeletada,
  restaurarPersona,
  sementeDoRostoDaPersona,
} from "./aplicacao/cadastro_de_personas.ts";
export { svgDoRostoDaPersona } from "./aplicacao/rosto_da_persona.ts";
export { type AlteracaoRegistrada, buscarPersona, listarPersonas } from "./armazenamento/personas.ts";
