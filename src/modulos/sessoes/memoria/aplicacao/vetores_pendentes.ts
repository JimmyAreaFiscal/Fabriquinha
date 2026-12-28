import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { existe } from "../../../../shared/nucleo/erros.ts";
import { gravarVetorDoFato, listarFatosAtivosSemVetor } from "../armazenamento/fatos.ts";
import { textoComparavelDoFato } from "../nucleo/fato.ts";
import type { ModeloDeSemelhanca } from "../nucleo/semelhanca.ts";

const FATOS_POR_LOTE = 4;

interface Alcance {
  persona_id?: number;
  sinal?: AbortSignal;
}

export async function calcularVetoresPendentes(
  banco: DatabaseSync,
  modelo: ModeloDeSemelhanca,
  { persona_id, sinal }: Alcance = {},
): Promise<void> {
  const pendentes = listarFatosAtivosSemVetor(banco, modelo.nome, persona_id);
  for (let inicio = 0; inicio < pendentes.length; inicio += FATOS_POR_LOTE) {
    const lote = pendentes.slice(inicio, inicio + FATOS_POR_LOTE);
    const vetores = await modelo.vetorizar("fato", lote.map(textoComparavelDoFato));
    if (sinal?.aborted) return;
    escrever(banco, () => {
      for (const [posicao, { id }] of lote.entries()) {
        const vetor = existe(vetores[posicao], "o modelo não devolveu um vetor por fato", "confira o modelo");
        gravarVetorDoFato(banco, id, modelo.nome, vetor);
      }
    });
  }
}
