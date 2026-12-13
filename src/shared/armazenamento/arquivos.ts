/** Arquivos guardados por conteúdo (F2 §5): `arquivos/<2 primeiros hex>/<sha256>`, ou `<sha256>.zst` quando comprimidos; imutáveis. */
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants as constantesDoFs,
  copyFileSync,
  existsSync,
  fsyncSync,
  linkSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { constants, zstdCompressSync, zstdDecompressSync } from "node:zlib";
import { ErroDeRegra } from "../nucleo/erros.ts";
import { plataformaDoSistema } from "../infra/plataforma/plataforma.ts";
import { raizDo } from "./banco.ts";

const BLOCO = 1 << 20;
const EXTENSAO_COMPRIMIDO = ".zst";
export const OPCOES_ZSTD = { params: { [constants.ZSTD_c_compressionLevel]: 3, [constants.ZSTD_c_checksumFlag]: 1 } };

/** Caminho no disco do arquivo com esse hash. Só aceita um SHA-256: nenhum caminho de fora vira caminho daqui. */
export function caminhoArquivo(banco: DatabaseSync, sha256: string): string {
  if (!/^[0-9a-f]{64}$/.test(sha256)) {
    throw new ErroDeRegra(`${sha256} não é um SHA-256`, "use o sha256 gravado em evidencia_arquivo");
  }
  return join(raizDo(banco), "arquivos", sha256.slice(0, 2), sha256);
}

/** Caminho no disco do arquivo comprimido com esse hash: o mesmo de `caminhoArquivo`, com `.zst`. */
export function caminhoArquivoComprimido(banco: DatabaseSync, sha256: string): string {
  return `${caminhoArquivo(banco, sha256)}${EXTENSAO_COMPRIMIDO}`;
}

export function gravarSincronizado(caminho: string, conteudo: Buffer): void {
  const copia = openSync(caminho, "wx", 0o600);
  try {
    for (let escritos = 0; escritos < conteudo.length;) escritos += writeSync(copia, conteudo, escritos);
    fsyncSync(copia);
  } finally {
    closeSync(copia);
  }
}

/**
 * Liga o temporário ao nome final pelo hash, comprimindo-o em zstd antes se `comprimir`; se o hash já existe, com ou
 * sem `.zst`, o guardado fica intocado (deduplicação).
 */
function ligar(banco: DatabaseSync, pasta: string, temporario: string, sha256: string, comprimir: boolean): void {
  const cru = caminhoArquivo(banco, sha256);
  const comprimido = caminhoArquivoComprimido(banco, sha256);
  mkdirSync(dirname(cru), { recursive: true, mode: 0o700 });
  if (!existsSync(cru) && !existsSync(comprimido)) {
    const origem = comprimir ? `${temporario}${EXTENSAO_COMPRIMIDO}` : temporario;
    try {
      if (comprimir) gravarSincronizado(origem, zstdCompressSync(readFileSync(temporario), OPCOES_ZSTD));
      linkSync(origem, comprimir ? comprimido : cru);
    } catch (error_) {
      if ((error_ as NodeJS.ErrnoException).code !== "EEXIST") throw error_;
    } finally {
      if (comprimir) rmSync(origem, { force: true });
    }
  }
  plataformaDoSistema().sincronizarDiretorio(dirname(cru));
  plataformaDoSistema().sincronizarDiretorio(pasta);
}

/**
 * O conteúdo original do arquivo com esse hash, guardado cru ou em `.zst`. Um `.zst` que não descomprime, ou cujo
 * conteúdo não tem o hash, é `ErroDeRegra`: nunca devolve conteúdo truncado.
 */
export function lerArquivo(banco: DatabaseSync, sha256: string): Buffer {
  const cru = caminhoArquivo(banco, sha256);
  if (existsSync(cru)) return readFileSync(cru);
  const comprimido = caminhoArquivoComprimido(banco, sha256);
  if (!existsSync(comprimido)) {
    throw new ErroDeRegra(`o arquivo ${sha256} não existe em arquivos/`, "confira se o armazenamento está íntegro");
  }
  const corrompido = new ErroDeRegra(`o arquivo ${sha256} está corrompido`, "restaure-o de um backup do armazenamento");
  let conteudo: Buffer;
  try {
    conteudo = zstdDecompressSync(readFileSync(comprimido));
  } catch {
    throw corrompido;
  }
  if (createHash("sha256").update(conteudo).digest("hex") !== sha256) throw corrompido;
  return conteudo;
}

/**
 * Copia cada conteúdo guardado para `<pasta>/<sha256>`, descomprimido, uma vez só por hash (anexos iguais viram um
 * arquivo). O arquivo cru usa clone copy-on-write quando o sistema de arquivos permite e cópia comum nos outros casos.
 * A cópia passa por um temporário e `rename`, então um arquivo já presente é sempre completo e a retomada o reaproveita.
 * Devolve os sha256 ausentes do armazenamento, sem lançar erro por eles.
 */
export function copiarArquivosParaPasta(banco: DatabaseSync, pasta: string, sha256s: readonly string[]): string[] {
  mkdirSync(pasta, { recursive: true });
  const ausentes: string[] = [];
  for (const sha256 of new Set(sha256s)) {
    const origem = caminhoArquivo(banco, sha256);
    const guardadoCru = existsSync(origem);
    if (!guardadoCru && !existsSync(caminhoArquivoComprimido(banco, sha256))) {
      ausentes.push(sha256);
      continue;
    }
    const destino = join(pasta, sha256);
    if (existsSync(destino)) continue;
    const temporario = join(pasta, `.tmp-${randomUUID()}`);
    try {
      if (guardadoCru) copyFileSync(origem, temporario, constantesDoFs.COPYFILE_FICLONE);
      else writeFileSync(temporario, lerArquivo(banco, sha256));
      renameSync(temporario, destino);
    } finally {
      rmSync(temporario, { force: true });
    }
  }
  return ausentes;
}

/**
 * Guarda os arquivos abertos em `origens[].fd` (F2 §5.1), cada um com até `teto` bytes. Cada um é lido uma vez só,
 * do início, para um temporário privado
 * em `arquivos/` (0600), calculando o SHA-256 na mesma passada; `conferir` valida esse temporário, que ninguém mais
 * altera, e devolve o que quiser anexar ao resultado. Depois de conferir todos, `antesDeGuardar` confere o conjunto.
 * Só quando tudo passa os temporários são ligados aos nomes finais: o que fica guardado é exatamente o que foi
 * conferido, e uma recusa não guarda nada. Se `conferir` devolve `comprimir: true`, o arquivo é guardado em zstd
 * nível 3 como `<sha256>.zst`, ainda com o SHA-256 do conteúdo original; `comprimir` não vai ao resultado.
 * `link` é atômico como o `rename` e, ao contrário dele, não sobrescreve: se o hash já existe, o guardado fica
 * intocado e a cópia é descartada (deduplicação). O temporário fica em `arquivos/` porque a subpasta depende do hash,
 * que só se conhece no fim; é o mesmo sistema de arquivos, o que basta para o `link`.
 * ponytail: cópia síncrona em blocos de 1 MiB. Quem chama é o CLI do agente, um processo por submissão, e o serviço
 * nos coletores (F3 §6), com logs de até 5 MiB, que bloqueiam o laço de eventos dele só durante a cópia. Se um anexo
 * grande passar a ser copiado pelo serviço, trocar por cópia assíncrona.
 * ponytail: sem coleta de lixo. Sobram um arquivo sem referência quando a transação depois desta cópia falha (F2
 * §5.2) e um `.tmp-*` em `arquivos/` quando o processo morre no meio da cópia; ambos são inofensivos. Se o disco
 * pesar, uma varredura que apague hashes sem referência e `.tmp-*` antigos resolve.
 */
export function guardarArquivos<O extends { readonly fd: number }, T extends object>(
  banco: DatabaseSync,
  origens: readonly O[],
  conferir: (copia: number, bytes: number, origem: O) => T & { comprimir?: boolean },
  teto: number,
  antesDeGuardar?: () => void,
): (T & { sha256: string; bytes: number })[] {
  const pasta = join(raizDo(banco), "arquivos");
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const temporarios: string[] = [];
  try {
    const copias = origens.map((origem) => {
      const temporario = join(pasta, `.tmp-${randomUUID()}`);
      temporarios.push(temporario);
      const copia = openSync(temporario, "wx+", 0o600);
      try {
        const hash = createHash("sha256");
        const bloco = Buffer.alloc(BLOCO);
        let bytes = 0;
        const ler = () => readSync(origem.fd, bloco, 0, Math.min(BLOCO, teto + 1 - bytes), bytes);
        for (let lidos = ler(); lidos > 0; lidos = ler()) {
          hash.update(bloco.subarray(0, lidos));
          for (let escritos = 0; escritos < lidos;) escritos += writeSync(copia, bloco, escritos, lidos - escritos);
          bytes += lidos;
          if (bytes > teto) {
            throw new ErroDeRegra(
              `um anexo passou de ${String(teto)} bytes durante a cópia`,
              "anexe um arquivo menor, que não esteja sendo escrito",
            );
          }
        }
        fsyncSync(copia);
        const { comprimir = false, ...conferido } = conferir(copia, bytes, origem);
        return { temporario, comprimir, ...conferido, sha256: hash.digest("hex"), bytes };
      } finally {
        closeSync(copia);
      }
    });
    antesDeGuardar?.();
    return copias.map(({ temporario, comprimir, ...guardado }) => {
      ligar(banco, pasta, temporario, guardado.sha256, comprimir);
      return guardado as T & { sha256: string; bytes: number };
    });
  } finally {
    for (const temporario of temporarios) rmSync(temporario, { force: true });
  }
}

/** Guarda o conteúdo já em memória do mesmo jeito: por hash, sem sobrescrever. */
/** @testes os testes, o e2e e o estresse semeiam anexos sem passar por um arquivo em disco */
export function guardarBytes(banco: DatabaseSync, conteudo: Buffer): { sha256: string; bytes: number } {
  const pasta = join(raizDo(banco), "arquivos");
  mkdirSync(pasta, { recursive: true, mode: 0o700 });
  const temporario = join(pasta, `.tmp-${randomUUID()}`);
  try {
    gravarSincronizado(temporario, conteudo);
    const sha256 = createHash("sha256").update(conteudo).digest("hex");
    ligar(banco, pasta, temporario, sha256, false);
    return { sha256, bytes: conteudo.length };
  } finally {
    rmSync(temporario, { force: true });
  }
}
