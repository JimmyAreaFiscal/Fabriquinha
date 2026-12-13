/** Conversão retroativa (I-367): os anexos de texto gravados crus em `arquivos/` passam a existir só como `<sha256>.zst`. */
import { createHash, randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { zstdCompressSync } from "node:zlib";
import { mensagem } from "../nucleo/erros.ts";
import { caminhoArquivo, caminhoArquivoComprimido, gravarSincronizado, OPCOES_ZSTD } from "./arquivos.ts";
import { plataformaDoSistema } from "../infra/plataforma/plataforma.ts";
import { raizDo } from "./banco.ts";

interface ResumoDaCompressao {
  convertidos: number;
  bytesLiberados: number;
}

/**
 * Comprime em `<sha256>.zst` cada arquivo cru dos `sha256s` (os anexos de texto, que as Evidências informam), apagando o original só
 * depois de o `.zst` estar gravado e sincronizado. Idempotente e retomável: um `.zst` que já existe é regravado por
 * cima, atomicamente, a partir do original, então a morte do serviço em qualquer ponto deixa o original, o `.zst`
 * completo ou os dois. Um original cujo conteúdo não tem o hash do nome fica como está e vai ao `registrarErro`.
 * Cede o laço de eventos entre arquivos e para quando `parada` é abortado.
 */
export async function comprimirAnexosAntigos(
  banco: DatabaseSync,
  sha256s: readonly string[],
  registrarErro: (erro: unknown) => void,
  parada?: AbortSignal,
): Promise<ResumoDaCompressao> {
  const pasta = join(raizDo(banco), "arquivos");
  const resumo: ResumoDaCompressao = { convertidos: 0, bytesLiberados: 0 };
  for (const sha256 of sha256s) {
    if (parada?.aborted) break;
    try {
      const liberados = comprimirUm(banco, pasta, sha256);
      if (liberados !== undefined) {
        resumo.convertidos++;
        resumo.bytesLiberados += liberados;
      }
    } catch (erro) {
      registrarErro(`anexo ${sha256} não convertido para zstd: ${mensagem(erro)}`);
    }
    await new Promise((pronto) => setImmediate(pronto));
  }
  return resumo;
}

/** Os bytes liberados pela conversão do arquivo, ou `undefined` se não havia original cru a converter. */
function comprimirUm(banco: DatabaseSync, pasta: string, sha256: string): number | undefined {
  const cru = caminhoArquivo(banco, sha256);
  if (!existsSync(cru)) return undefined;
  const conteudo = readFileSync(cru);
  if (createHash("sha256").update(conteudo).digest("hex") !== sha256) {
    throw new Error("o conteúdo cru não tem o hash do nome");
  }
  const comprimido = caminhoArquivoComprimido(banco, sha256);
  const temporario = join(pasta, `.tmp-${randomUUID()}`);
  try {
    gravarSincronizado(temporario, zstdCompressSync(conteudo, OPCOES_ZSTD));
    renameSync(temporario, comprimido);
  } finally {
    rmSync(temporario, { force: true });
  }
  plataformaDoSistema().sincronizarDiretorio(dirname(comprimido));
  const liberados = conteudo.length - statSync(comprimido).size;
  rmSync(cru);
  plataformaDoSistema().sincronizarDiretorio(dirname(cru));
  return liberados;
}
