import fs from "node:fs";
import fsPromises from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { resolve, sep } from "node:path";
import type { TestContext } from "node:test";

/**
 * Faz toda remoção de uma pasta que contém `arquivo` falhar com EBUSY, citando `arquivo`, até `soltar()`: o que o
 * Windows faz com um arquivo aberto por outro processo e o POSIX só faz com permissão de pasta. Valem `rmSync` e `rm`.
 * @testes auxiliar dos testes de src/modulos/
 */
export function travarArquivoNaRemocao(t: TestContext, arquivo: string): { soltar: () => void } {
  let travado = true;
  const arquivoTravado = resolve(arquivo);
  const falharSeContiverOArquivo = (alvo: fs.PathLike): void => {
    const pasta = resolve(String(alvo));
    if (travado && arquivoTravado.startsWith(pasta + sep)) {
      throw Object.assign(new Error(`EBUSY: resource busy or locked, unlink '${arquivoTravado}'`), { code: "EBUSY" });
    }
  };
  const rmSyncOriginal = fs.rmSync;
  const rmOriginal = fsPromises.rm;
  t.mock.method(fs, "rmSync", (alvo: fs.PathLike, opcoes?: fs.RmOptions) => {
    falharSeContiverOArquivo(alvo);
    rmSyncOriginal(alvo, opcoes);
  });
  t.mock.method(fsPromises, "rm", async (alvo: fs.PathLike, opcoes?: fs.RmOptions) => {
    falharSeContiverOArquivo(alvo);
    return rmOriginal(alvo, opcoes);
  });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.restoreAll();
    syncBuiltinESMExports();
  });
  return {
    soltar: () => {
      travado = false;
    },
  };
}
