/**
 * A memória da persona (MELHORIAS §9): arquivos markdown por tema, cada mudança uma versão numerada com a origem dela.
 * Apagar é gravar uma versão sem conteúdo; reverter é gravar uma versão nova com o conteúdo de uma antiga. Fonte única:
 * o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";

export const OrigemDaMemoria = z.enum(["usuario", "reversao", "reprocessamento", "conversa"]);
export type OrigemDaMemoria = z.infer<typeof OrigemDaMemoria>;

export const ConteudoDoArquivoDaMemoria = z.string().min(1, "o conteúdo do arquivo da memória não pode ser vazio");

const FORMATO_DO_NOME_DO_ARQUIVO = /^[a-z0-9-]+\.md$/;

export const ARQUIVO_DA_MEMORIA = "memoria.md";

const LIMITE_DE_LINHAS_DA_MEMORIA = 100;

const TextoDoAprendizado = z.string().trim().min(1, "o texto do aprendizado não pode ser vazio");

/** O que a persona informa ao aprender: o que aprendeu, por que entra e o novo `memoria.md` inteiro. */
export const NovoAprendizado = z.object({
  aprendizado: TextoDoAprendizado,
  justificativa: TextoDoAprendizado,
  texto: ConteudoDoArquivoDaMemoria,
});
export type NovoAprendizado = z.infer<typeof NovoAprendizado>;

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
  aprendizado?: string;
  justificativa?: string;
  execucao_id?: string;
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

/** As linhas do `texto`, títulos e linhas em branco inclusos; a quebra final do arquivo não abre uma linha a mais. */
const contarLinhasDaMemoria = (texto: string): number => texto.replace(/\n$/, "").split("\n").length;

/** O `texto` novo do `memoria.md`, ou ErroDeRegra (400) dizendo quantas linhas passaram de 100 e mandando converter itens em fatos. */
export function textoDentroDoLimiteDeLinhas(texto: string): string {
  const excesso = contarLinhasDaMemoria(texto) - LIMITE_DE_LINHAS_DA_MEMORIA;
  if (excesso > 0) {
    throw new ErroDeRegra(
      `o texto da memória passou ${String(excesso)} ${excesso === 1 ? "linha" : "linhas"} do limite de ${String(LIMITE_DE_LINHAS_DA_MEMORIA)}`,
      "converta itens do memoria.md em fatos com `fabriquinha memoria refletir` antes de aprender",
    );
  }
  return texto;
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
