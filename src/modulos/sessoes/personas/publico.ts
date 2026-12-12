/**
 * A API do subdomínio Personas: o cadastro das personas do agente (nome, papel, autor Git, prompt base, modelo e effort),
 * com o histórico das trocas de cada uma.
 */
export { AlteracaoDaPersona, NovaPersona, Persona } from "./nucleo/persona.ts";
export { alterarPersona, criarPersona, lerPersona } from "./aplicacao/cadastro_de_personas.ts";
export { type AlteracaoRegistrada, buscarPersona, listarPersonas } from "./armazenamento/personas.ts";
