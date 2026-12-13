import { chmodSync } from "node:fs";

/**
 * Por que a trava de pasta não vale nesta máquina, para o `skip` do teste que depende dela: o Windows ignora a
 * permissão de escrita da pasta ao apagar o que há dentro, e o root a ignora em qualquer sistema.
 */
export const MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA: string | false =
  process.platform === "win32"
    ? "o Windows apaga o conteúdo de uma pasta sem permissão de escrita"
    : process.getuid?.() === 0 && "o root apaga o conteúdo de uma pasta sem permissão de escrita";

/** Deixa a pasta sem permissão de escrita, para que apagar o que há dentro falhe. */
export function travarPastaContraEscrita(caminho: string): void {
  chmodSync(caminho, 0o500);
}

/** Devolve a permissão de escrita à pasta travada, para que o teste consiga limpá-la. */
export function destravarPastaParaEscrita(caminho: string): void {
  chmodSync(caminho, 0o700);
}
