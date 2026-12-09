import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { plataformaDoSistema } from "../shared/infra/plataforma/plataforma.ts";

/**
 * Instala em `pasta` o programa `nome`, escrito em node, executável pelo PATH e como hook do git nas duas plataformas.
 * O `.cmd` ao lado é o que o Windows resolve pelo PATHEXT; no POSIX ele é inofensivo. @testes auxiliar dos testes de src/modulos/
 */
export function instalarProgramaFalsoEmNode(pasta: string, nome: string, scriptEmNode: string): string {
  const caminho = join(pasta, nome);
  writeFileSync(caminho, `#!/usr/bin/env node\n${scriptEmNode}\n`);
  plataformaDoSistema().gravarLancadoresDoCliDoAgente(caminho);
  writeFileSync(`${caminho}.cmd`, `@node "%~dp0${nome}" %*\r\n`);
  return caminho;
}
