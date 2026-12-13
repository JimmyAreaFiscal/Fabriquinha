import { existsSync } from "node:fs";
import { lstat, readdir, realpath, rm } from "node:fs/promises";
import { join, sep } from "node:path";
import { pastasDoProcesso } from "../nucleo/pastas_da_execucao.ts";

const PASTAS_QUE_PODEM_ABRIGAR_EXECUCOES = ["execucoes", "ambientes", "espacos"];

async function somarBytesDosArquivos(pasta: string): Promise<number> {
  const entradas = await readdir(pasta, { recursive: true, withFileTypes: true });
  const arquivos = entradas.filter((entrada) => entrada.isFile());
  const tamanhos = await Promise.all(
    arquivos.map(async (arquivo) => (await lstat(join(arquivo.parentPath, arquivo.name))).size),
  );
  return tamanhos.reduce((soma, tamanho) => soma + tamanho, 0);
}

async function garantirPastaDaExecucaoDentroDaRaiz(raiz: string, pastaReal: string): Promise<void> {
  const raizReal = await realpath(raiz);
  const abrigada = PASTAS_QUE_PODEM_ABRIGAR_EXECUCOES.some((pasta) =>
    pastaReal.startsWith(join(raizReal, pasta) + sep),
  );
  if (!abrigada) throw new Error(`pasta da execução fora de execucoes/, ambientes/ e espacos/: ${pastaReal}`);
}

/**
 * Apaga a `saida/` de cada execução em `ids` e devolve os bytes liberados. A pasta da execução pode estar abrigada em
 * `ambientes/` ou `espacos/` atrás de um link: só ela é resolvida, a `saida/` é apagada e o link fica. Uma `saida/`
 * que seja link (ou arquivo) é só removida, sem tocar o alvo. Execução sem `saida/` não conta. A falha ao apagar
 * propaga com o caminho que falhou.
 * @testes a faxina das demandas terminais, de outro ticket, passa a consumi-la; por ora só os testes a exercitam
 */
export async function removerSaidasDasExecucoes(raiz: string, ids: readonly string[]): Promise<number> {
  let bytesLiberados = 0;
  for (const id of ids) {
    const pastaDaExecucao = pastasDoProcesso(raiz, id).dir;
    if (!existsSync(pastaDaExecucao)) continue;
    const pastaReal = await realpath(pastaDaExecucao);
    await garantirPastaDaExecucaoDentroDaRaiz(raiz, pastaReal);
    const saida = join(pastaReal, "saida");
    const infoDaSaida = await lstat(saida).catch(() => undefined);
    if (!infoDaSaida) continue;
    const bytesDaSaida = infoDaSaida.isDirectory() ? await somarBytesDosArquivos(saida) : 0;
    await rm(saida, { recursive: true });
    bytesLiberados += bytesDaSaida;
  }
  return bytesLiberados;
}
