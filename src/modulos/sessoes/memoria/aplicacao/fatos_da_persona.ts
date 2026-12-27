/**
 * Os fatos da memória da persona: grava o fato refletido com a origem completa e o consulta por semelhança com a
 * situação, devolvendo os ativos mais parecidos e gravando a lembrança de cada um. O instante chega de quem chama, que
 * é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { buscarFatosAtivosDaPersona, inserirFato, inserirLembrancaDoFato } from "../armazenamento/fatos.ts";
import { consultaDaSituacao, type FatoLembrado, LIMITE_DE_FATOS_LEMBRADOS, NovoFato } from "../nucleo/fato.ts";

/**
 * Grava o fato refletido, ativo e com a origem, e devolve o número que recebeu; o campo vazio é recusado sem gravar.
 * @testes o canal do agente que chama o refletirFato chega na rodada seguinte
 */
export const refletirFato = (banco: DatabaseSync, novo: NovoFato): number => inserirFato(banco, NovoFato.parse(novo));

interface PedidoDeLembranca {
  persona_id: number;
  situacao: string;
  demanda_id: string;
  execucao_id: string;
  da_reflexao: boolean;
  em: string;
}

/**
 * Os até 5 fatos ativos da persona mais parecidos com a situação, sem acento, o mais parecido primeiro; cada um
 * devolvido fica gravado como lembrança da demanda e da execução, tudo numa transação. Sem fato parecido, a lista é
 * vazia.
 */
export function lembrarFatos(banco: DatabaseSync, pedido: PedidoDeLembranca): FatoLembrado[] {
  const consulta = consultaDaSituacao(pedido.situacao);
  if (consulta === "") return [];
  return escrever(banco, () => {
    const fatos = buscarFatosAtivosDaPersona(banco, pedido.persona_id, consulta, LIMITE_DE_FATOS_LEMBRADOS);
    for (const { id } of fatos) {
      inserirLembrancaDoFato(banco, {
        fato_id: id,
        demanda_id: pedido.demanda_id,
        execucao_id: pedido.execucao_id,
        da_reflexao: pedido.da_reflexao,
        em: pedido.em,
      });
    }
    return fatos;
  });
}
