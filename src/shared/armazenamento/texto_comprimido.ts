/**
 * Texto gravado uma vez e raramente lido (log, prompt) que vira `<nome>.zst` depois que ninguém mais escreve nele, e a
 * leitura que enxerga o conteúdo original com ou sem a compressão.
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeSync,
} from "node:fs";
import { dirname } from "node:path";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { ErroDeRegra } from "../nucleo/erros.ts";

const NIVEL_DA_COMPRESSAO = 3;
const MAGICA_DO_QUADRO_PULAVEL = 0x184d2a50;
const BYTES_DO_FECHAMENTO = 12;

function comprimirComFechamento(conteudo: Buffer): Buffer {
  const quadro = zstdCompressSync(conteudo, {
    params: { [constants.ZSTD_c_compressionLevel]: NIVEL_DA_COMPRESSAO, [constants.ZSTD_c_checksumFlag]: 1 },
  });
  const fechamento = Buffer.alloc(BYTES_DO_FECHAMENTO);
  fechamento.writeUInt32LE(MAGICA_DO_QUADRO_PULAVEL, 0);
  fechamento.writeUInt32LE(BYTES_DO_FECHAMENTO - 8, 4);
  fechamento.writeUInt32LE(conteudo.length, 8);
  return Buffer.concat([quadro, fechamento]);
}

function descomprimirConferindoOFechamento(comprimido: Buffer): Buffer {
  const conteudo = zstdDecompressSync(comprimido);
  const inicioDoFechamento = comprimido.length - BYTES_DO_FECHAMENTO;
  if (inicioDoFechamento < 0 || comprimido.readUInt32LE(inicioDoFechamento) !== MAGICA_DO_QUADRO_PULAVEL) {
    throw new Error("sem o fechamento com o tamanho do conteúdo");
  }
  if (comprimido.readUInt32LE(comprimido.length - 4) !== conteudo.length) throw new Error("conteúdo truncado");
  return conteudo;
}

function gravarSincronizado(caminho: string, conteudo: Buffer): void {
  const fd = openSync(caminho, "w", 0o600);
  try {
    writeSync(fd, conteudo);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

function sincronizarDiretorio(diretorio: string): void {
  const fd = openSync(diretorio, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * Troca `caminho` por `<caminho>.zst` e devolve os bytes liberados (negativo para um arquivo minúsculo). O `.zst` é
 * gravado em temporário, sincronizado e renomeado antes de o original sair, então uma interrupção deixa o original, o
 * `.zst` completo ou os dois; achando os dois, o `.zst` fica e o original sai. Sem original não há o que fazer. O
 * `.zst` leva um quadro pulável no fim com o tamanho do texto, porque o `node:zlib` não acusa um `.zst` truncado.
 */
export function comprimirArquivo(caminho: string): number {
  if (!existsSync(caminho)) return 0;
  const destino = `${caminho}.zst`;
  const bytesDoOriginal = statSync(caminho).size;
  if (existsSync(destino)) {
    rmSync(caminho);
    return bytesDoOriginal;
  }
  const comprimido = comprimirComFechamento(readFileSync(caminho));
  const temporario = `${destino}.tmp`;
  gravarSincronizado(temporario, comprimido);
  renameSync(temporario, destino);
  sincronizarDiretorio(dirname(destino));
  rmSync(caminho);
  return bytesDoOriginal - comprimido.length;
}

/**
 * O texto de `caminho`, ou o de `<caminho>.zst` quando só ele existe; `undefined` quando nenhum dos dois existe. Um
 * `.zst` que não descomprime é um `ErroDeRegra` com o caminho dele, nunca um texto truncado.
 */
export function lerTextoTalvezComprimido(caminho: string): string | undefined {
  if (existsSync(caminho)) return readFileSync(caminho, "utf8");
  const comprimido = `${caminho}.zst`;
  if (!existsSync(comprimido)) return undefined;
  try {
    return descomprimirConferindoOFechamento(readFileSync(comprimido)).toString("utf8");
  } catch {
    throw new ErroDeRegra(`o arquivo ${comprimido} está corrompido`, "restaure-o do backup ou apague-o");
  }
}
