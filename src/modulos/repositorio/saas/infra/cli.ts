import { mkdtempSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { comoInstante } from "../../../../shared/nucleo/relogio.ts";
import { executar } from "../../../../shared/infra/processo.ts";
import { LIMITE_COMANDO_MS } from "../../../../shared/nucleo/primitivos.ts";
import type { CausaDoCheckFalho, PRNaPlataforma } from "../nucleo/plataforma.ts";

const DE_NOVO = "execute o ticket de novo";
export const BAIXAR_DE_NOVO = "baixe o log do check pela plataforma";
export const LER_DE_NOVO = "leia o estado do PR de novo";

/** Roda o CLI e devolve o stdout; a falha vira ErroExterno com a saída do comando. */
export async function rodarCliDaPlataforma(
  cli: "gh" | "az",
  args: readonly string[],
  cwd: string,
  deNovo = DE_NOVO,
): Promise<string> {
  const r = await executar(cli, args, { cwd, limiteMs: LIMITE_COMANDO_MS });
  if (r.codigo !== 0) {
    throw new ErroExterno(
      `${cli} ${args.slice(0, cli === "gh" ? 2 : args.findIndex((a) => a.startsWith("--"))).join(" ")} saiu com código ${String(r.codigo)}: ${(r.erro + r.saida).trim()}`,
      `confira o acesso do ${cli} à hospedagem e ${deNovo}`,
    );
  }
  return r.saida;
}

/** A saída JSON do CLI no formato esperado, ou ErroExterno com o que veio. */
export function lerJson<T>(saida: string, schema: z.ZodType<T>, comando: string, deNovo = DE_NOVO): T {
  let json: unknown;
  try {
    json = JSON.parse(saida);
  } catch {
    json = undefined;
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    throw new ErroExterno(
      `saída inesperada de ${comando}: ${saida.trim().slice(0, 500)}`,
      `confira a versão do CLI e ${deNovo}`,
    );
  }
  return r.data;
}

/** A classificação que não consegue ler a plataforma trata o check como defeito. */
export async function defeitoSeALeituraFalhar(
  classificar: () => Promise<CausaDoCheckFalho>,
): Promise<CausaDoCheckFalho> {
  try {
    return await classificar();
  } catch (erro) {
    if (erro instanceof ErroExterno) return { tipo: "defeito" };
    throw erro;
  }
}

/**
 * `gh` (`--body-file`) e `az` (`--description @arquivo`) leem o corpo de um arquivo: ele não passa pela linha de comando,
 * que no Windows o cmd.exe interpreta. A limpeza da pasta não propaga a falha: um EBUSY depois do PR criado não pode
 * trocar o resultado da publicação.
 */
export async function comCorpoDoPrEmArquivo<T>(
  corpo: string,
  publicarComArquivoDoCorpo: (arquivo: string) => Promise<T>,
): Promise<T> {
  const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-pr-"));
  try {
    writeFileSync(join(pasta, "corpo.md"), corpo, { mode: 0o600 });
    return await publicarComArquivoDoCorpo(join(pasta, "corpo.md"));
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
  }
}

/** O estado no vocabulário da Fabriquinha; um estado que ela não conhece nunca vira "aberto" ou "aprovado" por engano. */
export function estadoDe<T>(cli: "gh" | "az", mapa: ReadonlyMap<string, T>, valor: string, oque = "estado de PR"): T {
  const estado = mapa.get(valor);
  if (estado === undefined) {
    throw new ErroExterno(
      `o ${cli} devolveu um ${oque} que a Fabriquinha não conhece: ${valor}`,
      `confira a versão do ${cli}; os estados conhecidos são ${[...mapa.keys()].join(", ")}`,
    );
  }
  return estado;
}

export const comUrl = (url: string | undefined) => (url ? { url } : {});

export const DataDaPlataforma = z.iso.datetime({ offset: true });

export const mergeadoEm = (estado: PRNaPlataforma["estado"], data: string | null | undefined) =>
  estado === "mergeado" && data ? { mergeadoEm: comoInstante(data) } : {};

export const mergeSha = (estado: PRNaPlataforma["estado"], sha: string | undefined) =>
  estado === "mergeado" && sha ? { mergeSha: sha } : {};
