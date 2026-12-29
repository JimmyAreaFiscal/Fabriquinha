/**
 * O cadastro das personas: criar, alterar com o histórico por campo, ler com ele, deletar e restaurar (listar é do
 * armazenamento). O instante das trocas e da deleção chega de quem pede, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  type AlteracaoRegistrada,
  buscarPersona,
  buscarSementeDoRosto,
  gravarAlteracao,
  gravarDelecaoDaPersona,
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

function recusarSubstitutaInvalida(banco: DatabaseSync, id: number, substituta_id: number): void {
  const orientacao = "escolha outra persona ativa";
  if (substituta_id === id) throw new ErroDeRegra("a persona não substitui a si mesma", orientacao);
  const substituta = buscarPersona(banco, substituta_id);
  if (substituta === undefined) {
    throw new ErroDeRegra(`a substituta ${String(substituta_id)} não existe`, orientacao);
  }
  if (substituta.deletada_em !== undefined) {
    throw new ErroDeRegra(`a substituta ${substituta.nome} foi deletada`, orientacao);
  }
}

/** Marca a persona `id` como deletada em `instante`; as alocações dela são de quem pede. */
export function deletarPersona(banco: DatabaseSync, id: number, instante: string, substituta_id?: number): void {
  escrever(banco, () => {
    const persona = personaExistente(banco, id);
    if (persona.deletada_em !== undefined) {
      throw new ErroDeRegra(`a persona ${persona.nome} já foi deletada`, "restaure-a se precisar dela");
    }
    if (substituta_id !== undefined) recusarSubstitutaInvalida(banco, id, substituta_id);
    gravarDelecaoDaPersona(banco, id, instante);
  });
}

/** Devolve a persona deletada `id` às ativas. */
export function restaurarPersona(banco: DatabaseSync, id: number): void {
  escrever(banco, () => {
    const persona = personaExistente(banco, id);
    if (persona.deletada_em === undefined) {
      throw new ErroDeRegra(`a persona ${persona.nome} não está deletada`, "só a deletada é restaurada");
    }
    gravarDelecaoDaPersona(banco, id, null);
  });
}

/** Recusa mudar a persona `id` deletada; o id sem persona passa, para quem chama responder que ela não existe. */
export function recusarPersonaDeletada(banco: DatabaseSync, id: number): void {
  const persona = buscarPersona(banco, id);
  if (persona?.deletada_em !== undefined) {
    throw new ErroDeRegra(
      `a persona ${persona.nome} foi deletada e pode ser restaurada`,
      "restaure-a para voltar a mudá-la",
    );
  }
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
