/**
 * O fluxo do registro do pedido, entre Demandas e o Ciclo de Vida: os itens do Boards são conferidos antes, e só então o
 * pedido, o processo dele (no estado da primeira Etapa) e as dependências nascem na mesma unidade de trabalho, a do
 * registro do pedido. Qualquer erro desfaz tudo, ID incluído (CA-1, CA-2).
 */
import type { CicloDeVida } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas, NovoPedido } from "../../../../modulos/demandas/publico.ts";

export async function registrarPedidoComProcesso(
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  novo: NovoPedido,
  autor: Parameters<GestaoDeDemandas["registrar"]>[1],
  numerosDoBoards: readonly number[] = [],
) {
  const itens = await gestaoDeDemandas.conferirItensDoBoards(String(novo.projeto), numerosDoBoards);
  return gestaoDeDemandas.registrar({ ...novo, ...itens }, autor, (pedido) => cicloDeVida.iniciar(pedido));
}
