import { symlinkSync } from "node:fs";
import type { TestContext } from "node:test";
import { rodandoNoWindows } from "./rodando_no_windows.ts";

/** Cria o link simbólico `link` para `alvo`; sem privilégio no Windows (EPERM), pula o teste `t` e devolve false. */
export function criarLinkDeArquivo(t: TestContext, alvo: string, link: string): boolean {
  try {
    symlinkSync(alvo, link, "file");
    return true;
  } catch (erro) {
    if (!rodandoNoWindows || (erro as NodeJS.ErrnoException).code !== "EPERM") throw erro;
    t.skip("links simbólicos de arquivo exigem Modo de Desenvolvedor ou privilégio no Windows");
    return false;
  }
}
