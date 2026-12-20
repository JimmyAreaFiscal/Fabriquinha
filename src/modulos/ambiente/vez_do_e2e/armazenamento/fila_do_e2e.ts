import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";

export interface OcupanteDaVez {
  /** O endereço do ticket que usa a vez, como `I-431.T3`. */
  ocupante: string;
  origem: "verificacao" | "agente";
}

/**
 * Entra na fila do projeto (ou renova a posição que já tem) e devolve quem está à frente dela, depois de descartar quem
 * não renovou desde `renovadaAntesDe`. A ordem da fila é a de chegada.
 */
export function entrarNaFilaOuRenovar(
  banco: DatabaseSync,
  projeto: string,
  quem: OcupanteDaVez,
  agora: Instante,
  renovadaAntesDe: Instante,
): OcupanteDaVez {
  return escrever(banco, () => {
    banco.prepare("DELETE FROM vez_do_e2e WHERE projeto = ? AND renovada_em < ?").run(projeto, renovadaAntesDe);
    banco
      .prepare(
        `INSERT INTO vez_do_e2e (projeto, ocupante, origem, renovada_em) VALUES (?, ?, ?, ?)
         ON CONFLICT (projeto, ocupante, origem) DO UPDATE SET renovada_em = excluded.renovada_em`,
      )
      .run(projeto, quem.ocupante, quem.origem, agora);
    const aFrente = banco
      .prepare("SELECT ocupante, origem FROM vez_do_e2e WHERE projeto = ? ORDER BY id LIMIT 1")
      .get(projeto);
    return { ...aFrente } as unknown as OcupanteDaVez;
  });
}

/** A fila do projeto na ordem de chegada, sem quem não renova desde `renovadaAntesDe`; só lê. */
export function lerFila(banco: DatabaseSync, projeto: string, renovadaAntesDe: Instante): OcupanteDaVez[] {
  return banco
    .prepare("SELECT ocupante, origem FROM vez_do_e2e WHERE projeto = ? AND renovada_em >= ? ORDER BY id")
    .all(projeto, renovadaAntesDe)
    .map((linha) => ({ ...linha }) as unknown as OcupanteDaVez);
}

export function sairDaFila(banco: DatabaseSync, projeto: string, quem: OcupanteDaVez): void {
  banco
    .prepare("DELETE FROM vez_do_e2e WHERE projeto = ? AND ocupante = ? AND origem = ?")
    .run(projeto, quem.ocupante, quem.origem);
}
