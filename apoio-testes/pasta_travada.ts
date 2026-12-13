import { chmodSync } from "node:fs";

/** Deixa a pasta sem permissão de escrita, para que apagar o que há dentro falhe. */
export function travarPastaContraEscrita(caminho: string): void {
  chmodSync(caminho, 0o500);
}

/** Devolve a permissão de escrita à pasta travada, para que o teste consiga limpá-la. */
export function destravarPastaParaEscrita(caminho: string): void {
  chmodSync(caminho, 0o700);
}
