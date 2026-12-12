import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";

/** Dos `candidatos`, as demandas que ainda não têm o `passo` registrado, na ordem recebida. */
export function demandasSemOPassoDaFaxina(banco: DatabaseSync, passo: string, candidatos: readonly string[]): string[] {
  const comOPasso = new Set(
    banco
      .prepare("SELECT demanda_id FROM faxina_demanda WHERE passo = ?")
      .all(passo)
      .map((linha) => String(linha.demanda_id)),
  );
  return candidatos.filter((demanda) => !comOPasso.has(demanda));
}

/** Registra que o `passo` da faxina foi feito na `demanda`; registrar de novo não muda nada. */
export const registrarPassoDaFaxina = (
  banco: DatabaseSync,
  demanda: string,
  passo: string,
  feitoEm: Instante,
): void => {
  escrever(banco, () => {
    banco
      .prepare("INSERT OR IGNORE INTO faxina_demanda (demanda_id, passo, feito_em) VALUES (?, ?, ?)")
      .run(demanda, passo, feitoEm);
  });
};
