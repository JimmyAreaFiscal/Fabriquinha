/**
 * Como o artefato chega ao Auditor: HTML, vídeo, texto ou imagem anexados, os dados da evidência na caixa, ou o PR na
 * hospedagem.
 * @testes os testes escolhem a classe; os consumidores entram nos tickets seguintes
 */
export const CLASSES_DE_ARTEFATO = ["html", "video", "texto", "imagem", "dados", "pr"] as const;
type ClasseDeArtefato = (typeof CLASSES_DE_ARTEFATO)[number];

/** O tipo do artefato que não é de evidência: o PR que o Auditor abre na hospedagem. */
export const TIPO_DE_ARTEFATO_PR = "pr";

/** Onde e quando o Auditor abriu o artefato: o projeto e a demanda dele, e o instante. */
interface ContextoDoArtefato {
  projeto: string;
  demanda: string;
  instante: string;
}

/**
 * Qual artefato foi aberto: o tipo da evidência (ou `pr`), o ticket ou a rodada dela (nenhum, se for da demanda), o SHA-256
 * do anexo (ausente nos dados da evidência e no PR) e a classe.
 * @testes o teste monta a identidade parcial; os consumidores entram nos tickets seguintes
 */
export interface IdentidadeDoArtefato {
  tipoDeArtefato: string;
  ticket?: string;
  rodada?: string;
  anexo?: string;
  classe: ClasseDeArtefato;
}

/**
 * O Auditor abriu o artefato na página da demanda.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
export interface EventoDeAberturaDeArtefato extends ContextoDoArtefato, IdentidadeDoArtefato {
  tipo: "abertura_de_artefato";
}

/**
 * O conteúdo do artefato aberto chegou ao fim: a rolagem acabou, o conteúdo coube sem rolagem ou o vídeo terminou. O PR não
 * tem fim.
 * @testes os testes montam o evento; os consumidores entram nos tickets seguintes
 */
export interface EventoDeFimDeArtefato extends ContextoDoArtefato, IdentidadeDoArtefato {
  tipo: "fim_de_artefato";
}

export type EventoDeArtefato = EventoDeAberturaDeArtefato | EventoDeFimDeArtefato;

/**
 * O que está errado no evento de artefato, ou `undefined` se ele vale: o PR é a única classe `pr` e só tem abertura, o
 * anexo existe só nas classes que têm arquivo e o artefato é de um ticket ou de uma rodada, não dos dois.
 * @testes os consumidores entram nos tickets seguintes
 */
export function problemaNoEventoDeArtefato({
  tipo,
  tipoDeArtefato,
  ticket,
  rodada,
  anexo,
  classe,
}: IdentidadeDoArtefato & { tipo: "abertura_de_artefato" | "fim_de_artefato" }): string | undefined {
  if (ticket !== undefined && rodada !== undefined) return "o artefato é de um ticket ou de uma rodada, não dos dois";
  if ((classe === "pr") !== (tipoDeArtefato === TIPO_DE_ARTEFATO_PR)) return "só o PR é do tipo e da classe pr";
  if (classe === "pr" && tipo === "fim_de_artefato") return "o PR só tem abertura, o fim não é medido";
  const semArquivo = classe === "pr" || classe === "dados";
  if (semArquivo === (anexo !== undefined))
    return "o anexo existe só nas classes com arquivo (html, video, texto, imagem)";
  return undefined;
}
