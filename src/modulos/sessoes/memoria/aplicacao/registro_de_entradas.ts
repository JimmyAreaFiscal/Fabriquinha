/**
 * O registro das entradas brutas da memória da persona: valida a entrada, exige a persona e grava como pendente. O
 * instante chega de quem registra, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { buscarPersona } from "../../personas/publico.ts";
import {
  inserirEntradaDaMemoria,
  listarEntradasDaPersona as lerEntradasDaPersona,
  listarReprocessamentosDaPersona as lerReprocessamentosDaPersona,
} from "../armazenamento/entradas.ts";
import { type EntradaDaMemoria, NovaEntradaDaMemoria, type ReprocessamentoDaMemoria } from "../nucleo/entrada.ts";

function exigirPersona(banco: DatabaseSync, personaId: number): void {
  if (buscarPersona(banco, personaId) === undefined) {
    throw new ErroDeInexistente(`não existe a persona ${String(personaId)}`, "liste as personas");
  }
}

/** Grava `entrada` como pendente na memória da persona; a persona inexistente é ErroDeInexistente (404). */
export function registrarEntradaDaMemoria(banco: DatabaseSync, entrada: unknown): EntradaDaMemoria {
  const nova = NovaEntradaDaMemoria.parse(entrada);
  exigirPersona(banco, nova.persona_id);
  return inserirEntradaDaMemoria(banco, nova);
}

/** As entradas da persona, da mais antiga à mais recente, as pendentes e as incorporadas. */
export function listarEntradasDaPersona(banco: DatabaseSync, personaId: number): EntradaDaMemoria[] {
  exigirPersona(banco, personaId);
  return lerEntradasDaPersona(banco, personaId);
}

/** Os reprocessamentos da persona, do mais antigo ao mais recente, os de falha com o motivo. */
export function listarReprocessamentosDaPersona(banco: DatabaseSync, personaId: number): ReprocessamentoDaMemoria[] {
  exigirPersona(banco, personaId);
  return lerReprocessamentosDaPersona(banco, personaId);
}
