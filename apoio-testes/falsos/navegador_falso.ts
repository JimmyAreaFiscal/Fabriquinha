import { copyFileSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { instalarProgramaFalsoEmNode } from "../../src/modulos/programa_falso_para_teste.ts";
import { plataformaDoSistema } from "../../src/shared/infra/plataforma/plataforma.ts";
import { rodandoNoWindows } from "../rodando_no_windows.ts";

/** O programa que a Plataforma lança para abrir uma URL: o abridor de URL do sistema (variável por sistema operacional). */
export const programaQueAbreUrl = (): string => plataformaDoSistema().comandoQueAbreUrl("").programa;

/**
 * Instala em `pasta` um navegador falso no lugar do programa que abre URL: ele grava em `registro` o último argumento
 * com que foi lançado (a URL no POSIX; a linha `start "" URL` do `cmd.exe` no Windows) e sai com 0. Devolve o ambiente
 * com que o CLI o acha: só o PATH, que aponta para `pasta` (e, no POSIX, para o node que o shebang do falso usa). No Windows o `cmd.exe` é uma cópia do node que o `NODE_OPTIONS`
 * faz gravar o registro antes de interpretar os argumentos, porque um `.cmd` não responde pelo nome `cmd.exe`.
 */
export function instalarNavegadorFalso(pasta: string, registro: string): NodeJS.ProcessEnv {
  const gravarUltimoArgumento = `writeFileSync(${JSON.stringify(registro)}, process.argv.at(-1)); process.exit(0);`;
  if (!rodandoNoWindows) {
    instalarProgramaFalsoEmNode(
      pasta,
      programaQueAbreUrl(),
      `const { writeFileSync } = require("node:fs"); ${gravarUltimoArgumento}`,
    );
    return { PATH: [pasta, dirname(process.execPath)].join(delimiter) };
  }
  const gravador = join(pasta, "gravar_argumento.mjs");
  writeFileSync(gravador, `import { writeFileSync } from "node:fs"; ${gravarUltimoArgumento}`);
  copyFileSync(process.execPath, join(pasta, programaQueAbreUrl()));
  return {
    PATH: pasta,
    SYSTEMROOT: process.env.SYSTEMROOT,
    NODE_OPTIONS: `--import=${pathToFileURL(gravador).href}`,
  };
}
