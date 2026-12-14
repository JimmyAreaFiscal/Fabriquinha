/**
 * A consulta dos fatos da memória da persona por semelhança com a situação: devolve os ativos mais parecidos e grava
 * a lembrança de cada um. O instante chega de quem consulta, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { buscarFatosAtivosDaPersona, inserirLembrancaDoFato } from "../armazenamento/fatos.ts";
import { consultaDaSituacao, type FatoLembrado, LIMITE_DE_FATOS_LEMBRADOS } from "../nucleo/fato.ts";

interface PedidoDeLembranca {
  persona_id: number;
  situacao: string;
  demanda_id: string;
  execucao_id: string;
  em: string;
}

/**
 * Os até 5 fatos ativos da persona mais parecidos com a situação, sem acento, o mais parecido primeiro; cada um
 * devolvido fica gravado como lembrança da demanda e da execução, tudo numa transação. Sem fato parecido, a lista é
 * vazia.
 * @testes o canal do agente ainda não a expõe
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
        em: pedido.em,
      });
    }
    return fatos;
  });
}
