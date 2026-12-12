// A limpeza das execuções que já não precisam do que o agente deixou na saída: só a `saida/` some, o resto da pasta fica.
import { existsSync } from "node:fs";
import { lstat, readdir, realpath, rm } from "node:fs/promises";
import { join } from "node:path";
import { pastaDaSaida } from "../nucleo/pastas_da_execucao.ts";

async function somarBytesDosArquivos(pasta: string): Promise<number> {
  const entradas = await readdir(pasta, { recursive: true, withFileTypes: true });
  const arquivos = entradas.filter((entrada) => entrada.isFile());
  const tamanhos = await Promise.all(
    arquivos.map(async (arquivo) => (await lstat(join(arquivo.parentPath, arquivo.name))).size),
  );
  return tamanhos.reduce((soma, tamanho) => soma + tamanho, 0);
}

/**
 * Apaga a `saida/` de cada execução em `ids` e devolve os bytes liberados. A pasta da execução pode estar abrigada em
 * `ambientes/` ou `espacos/` atrás de um link: o caminho real é resolvido, só a `saida/` é apagada e o link fica.
 * Execução sem `saida/` não conta. A falha ao apagar propaga com o caminho que falhou.
 * @testes a faxina das demandas terminais, de outro ticket, passa a consumi-la; por ora só os testes a exercitam
 */
export async function removerSaidasDasExecucoes(raiz: string, ids: readonly string[]): Promise<number> {
  let bytesLiberados = 0;
  for (const id of ids) {
    const saidaPeloLink = pastaDaSaida(raiz, id);
    if (!existsSync(saidaPeloLink)) continue;
    const saidaReal = await realpath(saidaPeloLink);
    const bytesDaSaida = await somarBytesDosArquivos(saidaReal);
    await rm(saidaReal, { recursive: true });
    bytesLiberados += bytesDaSaida;
  }
  return bytesLiberados;
}
