import type { ProblemasDoPR, ProjetoDoRepositorio } from "../../../../repositorio/publico.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { linhasDeFalha } from "../../nucleo/verificacoes/linhas_de_falha.ts";

export type CheckFalho = ProblemasDoPR["checksFalhos"][number];

/** O mesmo teto de palavras do `Markdown` da descrição do ticket. */
export const LIMITE_DE_PALAVRAS_DA_DESCRICAO = 1000;
/** O que o título das linhas, as cercas e o aviso das omitidas ocupam depois do que a descrição já diz. */
const PALAVRAS_RESERVADAS_AO_AVISO_DAS_OMITIDAS = 30;

/** O nome do arquivo do log do check dentro dos logs da devolução do ticket dele. */
export const arquivoDoLogDoCheck = (nome: string): string => `ci-${nome.replaceAll(/[^\w.-]+/g, "_")}.log`;

/**
 * O log dos passos que falharam do check, ou `undefined` quando a hospedagem não o entrega (CLI sem autenticação, log
 * ainda indisponível, erro dela): o ticket corretivo nasce só com o link e o motivo vai ao log da operação.
 */
export async function baixarLogDoCheckFalho(
  repositorio: ModulosDoCiclo["repositorio"],
  projeto: Pick<ProjetoDoRepositorio, "nome" | "raiz_git" | "hospedagem">,
  idDoPR: string,
  check: CheckFalho,
  log: string,
): Promise<string | undefined> {
  try {
    return await repositorio.logDoCheckFalho(projeto, idDoPR, check);
  } catch (erro) {
    anotar(log, `não baixou o log do check ${check.nome}; o ticket corretivo vai só com o link: ${String(erro)}`);
    return undefined;
  }
}

/**
 * A descrição do ticket do check: o link e, com o log, as primeiras linhas das falhas dele dentro do limite de
 * palavras, com o aviso de quantas omitiu. O arquivo do log segue completo.
 */
export function descricaoDoCheckFalho(
  abertura: string,
  check: CheckFalho,
  logDoCheck: string | undefined,
  limiteDePalavras = LIMITE_DE_PALAVRAS_DA_DESCRICAO,
): string {
  if (logDoCheck === undefined) return abertura;
  const comArquivoDoLog = `${abertura}\n\nO log completo dos passos que falharam está em ${arquivoDoLogDoCheck(check.nome)}, entre os logs da devolução.`;
  const linhasDasFalhas = linhasDeFalha(logDoCheck).flatMap((falha) => falha.split("\n"));
  if (linhasDasFalhas.length === 0) return comArquivoDoLog;
  let palavrasRestantes = limiteDePalavras - palavras(comArquivoDoLog) - PALAVRAS_RESERVADAS_AO_AVISO_DAS_OMITIDAS;
  const linhasMantidas: string[] = [];
  for (const linha of linhasDasFalhas) {
    palavrasRestantes -= palavras(linha);
    if (palavrasRestantes < 0) break;
    linhasMantidas.push(linha);
  }
  const omitidas = linhasDasFalhas.length - linhasMantidas.length;
  const avisoDasOmitidas =
    omitidas > 0 ? `\n\n(${String(omitidas)} linhas de falha omitidas: veja o log completo)` : "";
  return `${comArquivoDoLog}\n\nLinhas das falhas:\n\n\`\`\`\n${linhasMantidas.join("\n")}\n\`\`\`${avisoDasOmitidas}`;
}
