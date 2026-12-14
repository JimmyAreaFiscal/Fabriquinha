/**
 * A memória da persona (MELHORIAS §9): arquivos markdown por tema, cada mudança uma versão numerada com a origem dela.
 * Apagar é gravar uma versão sem conteúdo; reverter é gravar uma versão nova com o conteúdo de uma antiga. Fonte única:
 * o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

export const OrigemDaMemoria = z.enum(["usuario", "reversao", "reprocessamento"]);
export type OrigemDaMemoria = z.infer<typeof OrigemDaMemoria>;

export const ConteudoDoArquivoDaMemoria = z.string().min(1, "o conteúdo do arquivo da memória não pode ser vazio");

const FORMATO_DO_NOME_DO_ARQUIVO = /^[a-z0-9-]+\.md$/;

export const ARQUIVO_DA_MEMORIA = "memoria.md";

/** O `memoria.md` de uma memória que ainda não tem conteúdo: o título da persona e as três seções vazias. */
export const modeloVazioDaMemoria = (nomeDaPersona: string): string =>
  [
    `# Memória da ${nomeDaPersona}`,
    "## Erros a evitar",
    "## Estratégias que funcionaram",
    "## Atalhos e eficiência",
  ].join("\n\n") + "\n";

/** Uma versão de um arquivo da memória; `conteudo` indefinido é o arquivo apagado nessa versão. */
export interface VersaoDaMemoria {
  persona_id: number;
  arquivo: string;
  versao: number;
  conteudo?: string;
  origem: OrigemDaMemoria;
  referencia?: string;
  em: string;
}

/** A versão atual de um arquivo que existe: o conteúdo sempre está presente. */
export type ArquivoAtualDaMemoria = VersaoDaMemoria & { conteudo: string };

/** O `nome` do arquivo, ou ErroDeRegra (400) se não segue o formato `[a-z0-9-]+.md`. */
export function nomeValidoDoArquivoDaMemoria(nome: string): string {
  if (!FORMATO_DO_NOME_DO_ARQUIVO.test(nome)) {
    throw new ErroDeRegra(
      `o nome de arquivo ${JSON.stringify(nome)} da memória é inválido: o formato é [a-z0-9-]+.md`,
      "use só letras minúsculas, dígitos e hífen, terminado em .md",
    );
  }
  return nome;
}

/** A última das `versoes` do arquivo, ou `undefined` se não há nenhuma. */
export const versaoAtualDoArquivo = (versoes: readonly VersaoDaMemoria[]): VersaoDaMemoria | undefined =>
  versoes.reduce<VersaoDaMemoria | undefined>(
    (atual, v) => (atual === undefined || v.versao > atual.versao ? v : atual),
    undefined,
  );

/** A `versao` pedida entre as `versoes` do `arquivo`, ou ErroDeInexistente (404) citando a versão. */
export function versaoExistenteDoArquivo(
  versoes: readonly VersaoDaMemoria[],
  arquivo: string,
  versao: number,
): VersaoDaMemoria {
  const encontrada = versoes.find((v) => v.versao === versao);
  if (encontrada === undefined) {
    throw new ErroDeInexistente(
      `não existe a versão ${String(versao)} do arquivo ${arquivo}`,
      "consulte o histórico do arquivo",
    );
  }
  return encontrada;
}
