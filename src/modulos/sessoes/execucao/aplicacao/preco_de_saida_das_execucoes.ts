import type { DatabaseSync } from "node:sqlite";
import { lerPrecoVigente } from "../../modelos/publico.ts";
import { modelosDasExecucoes } from "../armazenamento/sessoes_e_execucoes.ts";
import type { IdDaExecucao } from "../nucleo/sessao.ts";

/**
 * O preço de saída, em dólares por milhão de tokens, do modelo de cada execução, vigente quando ela começou. A execução
 * sem modelo conhecido ou sem preço no catálogo fica de fora.
 */
export function precoDeSaidaDasExecucoes(
  banco: DatabaseSync,
  execucoes: readonly IdDaExecucao[],
): Map<IdDaExecucao, number> {
  const precoDeSaidaPorExecucao = new Map<IdDaExecucao, number>();
  for (const { id, modelo, inicio } of modelosDasExecucoes(banco, execucoes)) {
    const precoVigente = lerPrecoVigente(banco, modelo, inicio);
    if (precoVigente) precoDeSaidaPorExecucao.set(id, precoVigente.usd_por_milhao.saida);
  }
  return precoDeSaidaPorExecucao;
}
