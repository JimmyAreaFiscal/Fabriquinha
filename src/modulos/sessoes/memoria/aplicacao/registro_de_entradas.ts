/**
 * O registro das entradas brutas da memória da persona: valida a entrada, exige a persona e grava como pendente. O
 * instante chega de quem registra, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { buscarPersona } from "../../personas/publico.ts";
import { inserirEntradaDaMemoria, listarEntradasDaPersona as lerEntradasDaPersona } from "../armazenamento/entradas.ts";
import { type EntradaDaMemoria, NovaEntradaDaMemoria } from "../nucleo/entrada.ts";

/** Grava `entrada` como pendente na memória da persona; a persona inexistente é ErroDeInexistente (404). */
export function registrarEntradaDaMemoria(banco: DatabaseSync, entrada: unknown): EntradaDaMemoria {
  const nova = NovaEntradaDaMemoria.parse(entrada);
  if (buscarPersona(banco, nova.persona_id) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(nova.persona_id)}`, "liste as personas");
  }
  return inserirEntradaDaMemoria(banco, nova);
}

/** As entradas da persona, da mais antiga à mais recente, as pendentes e as incorporadas. */
/** @testes a API das entradas chega com a tela da memória; os testes leem o que foi registrado */
export function listarEntradasDaPersona(banco: DatabaseSync, personaId: number): EntradaDaMemoria[] {
  if (buscarPersona(banco, personaId) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
  }
  return lerEntradasDaPersona(banco, personaId);
}
