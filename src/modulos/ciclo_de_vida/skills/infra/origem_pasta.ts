import { createHash } from "node:crypto";
import { copyFile, mkdir, readdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { lerCabecalhoDoSkillMd } from "../nucleo/skill.ts";

const NOME_DO_ARQUIVO_DA_SKILL = "SKILL.md";
const PASTA_DO_GIT = ".git";

/** A skill lida de uma pasta: o cabeçalho do `SKILL.md` e o SHA-256 de todos os arquivos dela. */
/** @testes a entrega de skills ao pi, ticket seguinte da rodada, ainda não a consome */
export interface SkillLidaDaPasta {
  nome: string;
  descricao: string;
  sha256: string;
}

const sha256DoTexto = (conteudo: Buffer | string): string => createHash("sha256").update(conteudo).digest("hex");

const ehErroDeArquivoInexistente = (erro: unknown): boolean =>
  erro instanceof Error && "code" in erro && (erro.code === "ENOENT" || erro.code === "ENOTDIR");

/** Ordena como o `sort()` sem argumento, pela unidade de código UTF-16, mas com a comparação explícita. */
const porUnidadeDeCodigo = (a: string, b: string): number => Number(a > b) - Number(a < b);

async function listarArquivosDaSkill(pasta: string, prefixo = ""): Promise<string[]> {
  const entradas = await readdir(join(pasta, prefixo), { withFileTypes: true });
  const encontrados = await Promise.all(
    entradas
      .filter((entrada) => entrada.name !== PASTA_DO_GIT)
      .map(async (entrada) => {
        const caminhoRelativo = prefixo === "" ? entrada.name : `${prefixo}/${entrada.name}`;
        if (entrada.isDirectory()) return listarArquivosDaSkill(pasta, caminhoRelativo);
        return entrada.isFile() ? [caminhoRelativo] : [];
      }),
  );
  return encontrados.flat().sort(porUnidadeDeCodigo);
}

async function exigirPastaExistente(caminho: string): Promise<void> {
  const existeComoPasta = await stat(caminho).then(
    (info) => info.isDirectory(),
    () => false,
  );
  if (!existeComoPasta) throw new ErroDeRegra(`pasta não encontrada: ${caminho}`);
}

async function lerSkillMdDaPasta(caminho: string): Promise<string> {
  return readFile(join(caminho, NOME_DO_ARQUIVO_DA_SKILL), "utf8").catch((erro: unknown) => {
    if (ehErroDeArquivoInexistente(erro)) throw new ErroDeRegra(`SKILL.md não encontrado em ${caminho}`);
    throw erro;
  });
}

async function calcularSha256DaPasta(caminho: string): Promise<string> {
  const resumo = createHash("sha256");
  for (const arquivo of await listarArquivosDaSkill(caminho)) {
    resumo.update(`${arquivo}\0${sha256DoTexto(await readFile(join(caminho, arquivo)))}\n`);
  }
  return resumo.digest("hex");
}

/**
 * Lê a skill da pasta: exige a pasta e o `SKILL.md` com `name` e `description`, e calcula o SHA-256 do conteúdo
 * (caminho e bytes de cada arquivo, em ordem; `.git` e links ficam de fora). Serve à pasta do host e às embutidas.
 */
/** @testes a entrega de skills ao pi, ticket seguinte da rodada, ainda não a consome */
export async function lerSkillDaPasta(caminho: string): Promise<SkillLidaDaPasta> {
  await exigirPastaExistente(caminho);
  const cabecalho = lerCabecalhoDoSkillMd(await lerSkillMdDaPasta(caminho));
  return { nome: cabecalho.name, descricao: cabecalho.description, sha256: await calcularSha256DaPasta(caminho) };
}

/**
 * Copia a pasta da skill para `destino` (que é recriado) e devolve a leitura da cópia: o SHA-256 é o do que o pi vai
 * receber, mesmo que a origem mude durante a cópia.
 */
/** @testes a entrega de skills ao pi, ticket seguinte da rodada, ainda não a consome */
export async function copiarSkillDaPasta(origem: string, destino: string): Promise<SkillLidaDaPasta> {
  await lerSkillDaPasta(origem);
  await rm(destino, { recursive: true, force: true });
  for (const arquivo of await listarArquivosDaSkill(origem)) {
    await mkdir(dirname(join(destino, arquivo)), { recursive: true });
    await copyFile(join(origem, arquivo), join(destino, arquivo));
  }
  return lerSkillDaPasta(destino);
}
