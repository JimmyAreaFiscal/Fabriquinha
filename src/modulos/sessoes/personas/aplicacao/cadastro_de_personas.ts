/**
 * O cadastro das personas: criar, alterar com o histórico por campo e ler com ele (listar é do armazenamento). O instante das trocas chega de quem
 * pede, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import {
  type AlteracaoRegistrada,
  buscarPersona,
  buscarSementeDoRosto,
  gravarAlteracao,
  gravarSementeDoRosto,
  inserirPersona,
  listarPersonas,
  lerHistoricoDaPersona,
} from "../armazenamento/personas.ts";
import {
  AlteracaoDaPersona,
  diferencasDaAlteracao,
  NovaPersona,
  type Persona,
  recusarNomeRepetido,
} from "../nucleo/persona.ts";
import { sortearSementeDoRosto } from "./rosto_da_persona.ts";

/** A persona com o histórico das trocas dela. */
interface PersonaComHistorico extends Persona {
  historico: AlteracaoRegistrada[];
}

const personaExistente = (banco: DatabaseSync, id: number): Persona => {
  const persona = buscarPersona(banco, id);
  if (persona === undefined) throw new ErroDeInexistente(`não existe a persona ${String(id)}`, "liste as personas");
  return persona;
};

/** Valida a `entrada`, recusa o nome já usado e cadastra a persona nova, com um rosto sorteado. */
export function criarPersona(banco: DatabaseSync, entrada: unknown): Persona {
  const nova = NovaPersona.parse(entrada);
  return escrever(banco, () => {
    recusarNomeRepetido(nova.nome, listarPersonas(banco));
    return inserirPersona(banco, nova, sortearSementeDoRosto());
  });
}

/**
 * Troca os campos enviados na `entrada` e registra no histórico, em `instante`, os que realmente mudaram. A persona
 * segue com o mesmo id e o mesmo nome.
 */
export function alterarPersona(banco: DatabaseSync, id: number, entrada: unknown, instante: string): Persona {
  const alteracao = AlteracaoDaPersona.parse(entrada);
  return escrever(banco, () => {
    const atual = personaExistente(banco, id);
    const alterada = { ...atual, ...alteracao };
    gravarAlteracao(banco, alterada, diferencasDaAlteracao(atual, alteracao), instante);
    return alterada;
  });
}

/** A semente do rosto da persona `id`, ou `ErroDeInexistente`. */
export function sementeDoRostoDaPersona(banco: DatabaseSync, id: number): string {
  personaExistente(banco, id);
  return String(buscarSementeDoRosto(banco, id));
}

/** Sorteia outro rosto para a persona `id`, ou `ErroDeInexistente`; a troca não entra no histórico dela. */
export function gerarOutroRostoDaPersona(banco: DatabaseSync, id: number): void {
  personaExistente(banco, id);
  gravarSementeDoRosto(banco, id, sortearSementeDoRosto());
}

/** A persona `id` com o histórico dela, ou `ErroDeInexistente`. */
export const lerPersona = (banco: DatabaseSync, id: number): PersonaComHistorico => ({
  ...personaExistente(banco, id),
  historico: lerHistoricoDaPersona(banco, id),
});
