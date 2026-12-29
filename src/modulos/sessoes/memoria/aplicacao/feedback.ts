/**
 * O feedback do usuário à persona autora de um artefato: entra como entrada bruta pendente da memória dela, com o tipo e
 * o id do artefato. Quem chama resolve a persona autora; aqui só se valida o texto, grava, edita e apaga. A entrada
 * pendente muda e some; a incorporada por um reprocessamento é só leitura, e o ajuste passa a ser no arquivo da memória.
 */
import type { DatabaseSync } from "node:sqlite";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { recusarPersonaDeletada } from "../../personas/publico.ts";
import {
  apagarEntradaDaMemoria,
  atualizarTextoDaEntradaDaMemoria,
  buscarEntradaDaMemoria,
} from "../armazenamento/entradas.ts";
import { type EntradaDaMemoria, type NovaEntradaDaMemoria, TextoDaEntradaDaMemoria } from "../nucleo/entrada.ts";
import { registrarEntradaDaMemoria } from "./registro_de_entradas.ts";

/**
 * O feedback a registrar: a persona autora, o artefato, a demanda dele, o texto livre e o instante.
 */
type NovoFeedbackDaPersona = Omit<NovaEntradaDaMemoria, "fonte" | "artefato_tipo" | "artefato_id"> &
  Required<Pick<NovaEntradaDaMemoria, "artefato_tipo" | "artefato_id">>;

/** Grava o feedback como pendente na memória da persona; o texto vazio e a persona inexistente são recusados.
 * @testes a API do feedback, que o consome, entra no ticket I-349.T4
 */
export const registrarFeedbackDaPersona = (banco: DatabaseSync, feedback: NovoFeedbackDaPersona): EntradaDaMemoria =>
  registrarEntradaDaMemoria(banco, { ...feedback, fonte: "feedback" });

function exigirFeedbackPendente(banco: DatabaseSync, entradaId: number): void {
  const entrada = buscarEntradaDaMemoria(banco, entradaId);
  if (entrada?.fonte !== "feedback") {
    throw new ErroDeInexistente(`não existe o feedback ${String(entradaId)}`, "liste os feedbacks da persona");
  }
  recusarPersonaDeletada(banco, entrada.persona_id);
  if (entrada.reprocessamento_id !== undefined) {
    throw new ErroDeRegra(
      `o feedback ${String(entradaId)} já foi incorporado à memória da persona e é só de leitura`,
      "edite o arquivo da memória da persona",
    );
  }
}

/** Troca o texto do feedback pendente; o incorporado é ErroDeRegra, e o texto vazio é recusado sem gravar.
 * @testes a API do feedback, que o consome, entra no ticket I-349.T4
 */
export function editarFeedbackPendente(banco: DatabaseSync, entradaId: number, texto: string): void {
  exigirFeedbackPendente(banco, entradaId);
  atualizarTextoDaEntradaDaMemoria(banco, entradaId, TextoDaEntradaDaMemoria.parse(texto));
}

/** Apaga o feedback pendente; o incorporado é ErroDeRegra.
 * @testes a API do feedback, que o consome, entra no ticket I-349.T4
 */
export function apagarFeedbackPendente(banco: DatabaseSync, entradaId: number): void {
  exigirFeedbackPendente(banco, entradaId);
  apagarEntradaDaMemoria(banco, entradaId);
}
