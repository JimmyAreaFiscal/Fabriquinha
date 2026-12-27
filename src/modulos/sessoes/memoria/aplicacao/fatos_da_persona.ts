/**
 * Os fatos da memória da persona: grava o fato refletido com a origem completa e o consulta por semelhança com a
 * situação, devolvendo os ativos mais semelhantes e gravando a lembrança de cada um. O instante chega de quem chama, que
 * é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeRegra, existe, mensagem } from "../../../../shared/nucleo/erros.ts";
import {
  gravarVetorDoFato,
  inserirFato,
  inserirLembrancaDoFato,
  listarFatosAtivosComVetor,
} from "../armazenamento/fatos.ts";
import { type FatoLembrado, LIMITE_DE_FATOS_LEMBRADOS, NovoFato, textoComparavelDoFato } from "../nucleo/fato.ts";
import { maisSemelhantes, type ModeloDeSemelhanca } from "../nucleo/semelhanca.ts";
import { calcularVetoresPendentes } from "./vetores_pendentes.ts";

/**
 * Grava o fato refletido, ativo e com a origem, e devolve o número que recebeu; o campo vazio é recusado sem gravar.
 * Sem o modelo, o fato é gravado sem vetor, que é calculado depois. `conferirNaEscrita` roda na transação que grava.
 */
export async function refletirFato(
  banco: DatabaseSync,
  modelo: ModeloDeSemelhanca,
  novo: NovoFato,
  conferirNaEscrita: () => void = () => undefined,
): Promise<number> {
  const fato = NovoFato.parse(novo);
  const [vetor] = await modelo.vetorizar("fato", [textoComparavelDoFato(fato)]).catch((): Float32Array[] => []);
  return escrever(banco, () => {
    conferirNaEscrita();
    const id = inserirFato(banco, fato);
    if (vetor) gravarVetorDoFato(banco, id, modelo.nome, vetor);
    return id;
  });
}

interface PedidoDeLembranca {
  persona_id: number;
  situacao: string;
  demanda_id: string;
  execucao_id: string;
  da_reflexao: boolean;
  em: string;
}

function recusarBuscaIndisponivel(causa: unknown): never {
  throw new ErroDeRegra(
    "a busca por semelhança está indisponível",
    `o modelo não carregou no servidor: ${mensagem(causa)}`,
  );
}

/**
 * Os até 5 fatos ativos da persona semelhantes à situação, o mais semelhante primeiro; cada um devolvido fica gravado
 * como lembrança da demanda e da execução, tudo numa transação. Sem fato semelhante, a lista é vazia; sem o modelo, é
 * ErroDeRegra. `conferirNaEscrita` roda na transação que grava.
 */
export async function lembrarFatos(
  banco: DatabaseSync,
  modelo: ModeloDeSemelhanca,
  pedido: PedidoDeLembranca,
  conferirNaEscrita: () => void = () => undefined,
): Promise<FatoLembrado[]> {
  const vetores = await modelo.vetorizar("situacao", [pedido.situacao]).catch(recusarBuscaIndisponivel);
  const vetorDaSituacao = existe(vetores[0], "o modelo não devolveu o vetor da situação", "confira o modelo");
  await calcularVetoresPendentes(banco, modelo, { persona_id: pedido.persona_id });
  return escrever(banco, () => {
    conferirNaEscrita();
    const fatos = maisSemelhantes(
      vetorDaSituacao,
      listarFatosAtivosComVetor(banco, pedido.persona_id, modelo.nome),
      LIMITE_DE_FATOS_LEMBRADOS,
    ).map(({ id, fato, resultado, conclusao }) => ({ id, fato, resultado, conclusao }));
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
