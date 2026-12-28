/**
 * Os fatos da memória da persona: grava o fato refletido com a origem completa, recusando o que repete um fato ativo, e
 * o consulta por semelhança com a situação, devolvendo os ativos mais semelhantes e gravando a lembrança de cada um. O
 * instante chega de quem chama, que é o dono do relógio.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { ErroDeRegra, existe, mensagem } from "../../../../shared/nucleo/erros.ts";
import {
  arquivarFato,
  gravarVetorDoFato,
  inserirFato,
  inserirLembrancaDoFato,
  listarFatosAtivosComVetor,
} from "../armazenamento/fatos.ts";
import {
  EscolhaSobreSemelhantes,
  type FatoLembrado,
  LIMITE_DE_FATOS_LEMBRADOS,
  NovoFato,
  textoComparavelDoFato,
} from "../nucleo/fato.ts";
import {
  CORTE_DA_LEMBRANCA,
  CORTE_DO_FATO_REPETIDO,
  maisSemelhantes,
  type ModeloDeSemelhanca,
} from "../nucleo/semelhanca.ts";
import { calcularVetoresPendentes } from "./vetores_pendentes.ts";

function arquivarCompilados(banco: DatabaseSync, fato: NovoFato, ids: readonly number[]): void {
  for (const id of new Set(ids)) {
    if (arquivarFato(banco, fato.persona_id, id, fato.em, "compilacao") === 0) {
      throw new ErroDeRegra(
        `o fato #${String(id)} não é um fato ativo desta persona, e nada foi gravado`,
        "cite em --substitui só os ids do pedido de compilar",
      );
    }
  }
}

function recusarFatoRepetido(semelhantes: readonly FatoLembrado[]): void {
  if (semelhantes.length === 0) return;
  const ids = semelhantes.map(({ id }) => id).join(",");
  const lista = semelhantes.map(({ id, fato, conclusao }) => `#${String(id)} ${fato} | conclusão: ${conclusao}`);
  throw new ErroDeRegra(
    `há fato ativo semelhante ao novo, e nada foi gravado:\n${lista.join("\n")}`,
    `compile o novo com eles num texto só e use --substitui ${ids}; ou declare --distinto-de ${ids} com o motivo em --justificativa; mantenha os ids que você já citou`,
  );
}

/**
 * Grava o fato refletido, ativo e com a origem, e devolve o número que recebeu; o campo vazio é recusado sem gravar.
 * O fato ativo semelhante que não foi citado na `escolha` recusa a gravação; os de `substitui` são arquivados. Sem o
 * modelo, o fato é gravado sem comparar. `conferirNaEscrita` roda na transação que grava.
 */
export async function refletirFato(
  banco: DatabaseSync,
  modelo: ModeloDeSemelhanca,
  novo: NovoFato,
  escolha: EscolhaSobreSemelhantes = {},
  conferirNaEscrita: () => void = () => undefined,
): Promise<number> {
  const fato = NovoFato.parse(novo);
  const { substitui, distinto_de } = EscolhaSobreSemelhantes.parse(escolha);
  const [vetor] = await modelo.vetorizar("fato", [textoComparavelDoFato(fato)]).catch((): Float32Array[] => []);
  const pendentesCalculados = await calcularVetoresPendentes(banco, modelo, { persona_id: fato.persona_id }).then(
    () => true,
    () => false,
  );
  return escrever(banco, () => {
    conferirNaEscrita();
    arquivarCompilados(banco, fato, substitui);
    if (vetor && pendentesCalculados) {
      const naoCitados = listarFatosAtivosComVetor(banco, fato.persona_id, modelo.nome).filter(
        ({ id }) => !distinto_de.includes(id),
      );
      recusarFatoRepetido(maisSemelhantes(vetor, naoCitados, CORTE_DO_FATO_REPETIDO, Infinity));
    }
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
      CORTE_DA_LEMBRANCA,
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
