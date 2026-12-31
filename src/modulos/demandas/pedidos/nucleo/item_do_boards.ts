/**
 * Que itens do Azure Boards a demanda pode indicar: o projeto no Azure DevOps exige ao menos um, e só valem Task,
 * Product Backlog Item e Bug que não foram removidos.
 */
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { ItemDoBoards } from "../../../repositorio/publico.ts";
import type { Projeto } from "../../projetos/publico.ts";

const TIPOS_ACEITOS = ["Task", "Product Backlog Item", "Bug"];

/** Os números a conferir no Boards, cada um uma vez; nenhum no projeto fora do Azure DevOps, que recusa qualquer um. */
export function exigirNumerosDoBoards(hospedagem: Projeto["hospedagem"], numeros: readonly number[]): number[] {
  if (hospedagem !== "azure-devops") {
    if (numeros.length > 0) {
      throw new ErroDeRegra("só projeto no Azure DevOps aceita item do Boards", "repita o comando sem --item");
    }
    return [];
  }
  if (numeros.length === 0) {
    throw new ErroDeRegra("informe ao menos um item do Azure Boards (Task, PBI ou Bug) com --item");
  }
  return [...new Set(numeros)];
}

/** O item como a demanda o grava, sem o estado, ou a recusa pelo tipo ou por ter sido removido. */
export function exigirItemDoBoardsAceito({ estado, ...item }: ItemDoBoards): Omit<ItemDoBoards, "estado"> {
  const citado = `o item ${String(item.numero)} do Azure Boards`;
  if (!TIPOS_ACEITOS.includes(item.tipo)) {
    throw new ErroDeRegra(`${citado} é do tipo ${item.tipo}`, "indique um item Task, Product Backlog Item ou Bug");
  }
  if (estado === "Removed") {
    throw new ErroDeRegra(`o item ${String(item.numero)} foi removido do Boards`, "indique outro item");
  }
  return item;
}
