import type { ProblemasDoPR, ProjetoDoRepositorio } from "../../../../repositorio/publico.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { linhasDeFalha } from "../../nucleo/verificacoes/linhas_de_falha.ts";

type CheckFalho = ProblemasDoPR["checksFalhos"][number];

/** O mesmo teto de palavras do `Markdown` da descrição do ticket. @testes limite que os testes conferem */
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
export function descricaoDoCheckFalho(abertura: string, check: CheckFalho, logDoCheck: string | undefined): string {
  if (logDoCheck === undefined) return abertura;
  const comArquivoDoLog = `${abertura}\n\nO log completo dos passos que falharam está em ${arquivoDoLogDoCheck(check.nome)}, entre os logs da devolução.`;
  const linhasDasFalhas = linhasDeFalha(logDoCheck).flatMap((falha) => falha.split("\n"));
  if (linhasDasFalhas.length === 0) return comArquivoDoLog;
  const linhasMantidas = linhasQueCabem(
    linhasDasFalhas,
    LIMITE_DE_PALAVRAS_DA_DESCRICAO - palavras(comArquivoDoLog) - PALAVRAS_RESERVADAS_AO_AVISO_DAS_OMITIDAS,
  );
  return `${comArquivoDoLog}\n\n${trechoDasLinhasDeFalha("Linhas das falhas:", linhasDasFalhas, linhasMantidas)}`;
}

const avisoDasLinhasOmitidas = (omitidas: number): string =>
  `(${String(omitidas)} linhas de falha omitidas: veja o log completo)`;
const MODELO_DO_AVISO_DAS_OMITIDAS = avisoDasLinhasOmitidas(0);
const PALAVRAS_MINIMAS_DE_UM_TRECHO = 40;

const linkDoCheck = (check: CheckFalho): string => (check.url ? ` (${check.url})` : "");

function linhasQueCabem(linhas: string[], palavrasDisponiveis: number): string[] {
  const linhasMantidas: string[] = [];
  let palavrasRestantes = palavrasDisponiveis;
  for (const linha of linhas) {
    palavrasRestantes -= palavras(linha);
    if (palavrasRestantes < 0) break;
    linhasMantidas.push(linha);
  }
  return linhasMantidas;
}

function trechoDasLinhasDeFalha(titulo: string, linhasDasFalhas: string[], linhasMantidas: string[]): string {
  const omitidas = linhasDasFalhas.length - linhasMantidas.length;
  const aviso = omitidas > 0 ? `\n\n${avisoDasLinhasOmitidas(omitidas)}` : "";
  return `${titulo}\n\n\`\`\`\n${linhasMantidas.join("\n")}\n\`\`\`${aviso}`;
}

function trechoDasFalhasDoCheck(check: CheckFalho, linhasDasFalhas: string[], palavrasDisponiveis: number): string {
  const titulo = `Linhas das falhas de ${check.nome}:`;
  const palavrasFixas = palavras(titulo) + palavras(MODELO_DO_AVISO_DAS_OMITIDAS) + 2;
  const linhasMantidas = linhasQueCabem(linhasDasFalhas, palavrasDisponiveis - palavrasFixas);
  return linhasMantidas.length === 0 ? "" : trechoDasLinhasDeFalha(titulo, linhasDasFalhas, linhasMantidas);
}

/**
 * A descrição única do ticket de revisão com todos os checks falhos do PR: o nome e o link de cada um sempre entram;
 * o espaço que sobra do limite de palavras da descrição inteira vai, em ordem e dividido entre os checks que ainda
 * esperam, para as linhas de falha dos logs. Os logs completos seguem nos arquivos da devolução. As `palavrasJaOcupadas` por
 * outra seção da mesma descrição saem do limite.
 */
export function descricaoDosChecksFalhos(
  urlDoPR: string,
  checks: readonly CheckFalho[],
  logsDosChecks: readonly (string | undefined)[],
  palavrasJaOcupadas = 0,
): string {
  const listaDosChecks = checks.map((check) => `- ${check.nome}${linkDoCheck(check)}`).join("\n");
  const avisoDosArquivos = logsDosChecks.some((log) => log !== undefined)
    ? "\n\nOs logs completos dos passos que falharam estão entre os logs da devolução, em ci-<nome do check>.log."
    : "";
  const semTrechos = `Checks que falharam no PR ${urlDoPR}:\n\n${listaDosChecks}${avisoDosArquivos}`;
  const checksComFalhas = checks.flatMap((check, i) => {
    const log = logsDosChecks[i];
    const linhasDasFalhas = log === undefined ? [] : linhasDeFalha(log).flatMap((falha) => falha.split("\n"));
    return linhasDasFalhas.length === 0 ? [] : [{ check, linhasDasFalhas }];
  });
  let palavrasDisponiveis = LIMITE_DE_PALAVRAS_DA_DESCRICAO - palavrasJaOcupadas - palavras(semTrechos);
  const trechos: string[] = [];
  for (const [i, { check, linhasDasFalhas }] of checksComFalhas.entries()) {
    const parteDoCheck = Math.max(
      Math.floor(palavrasDisponiveis / (checksComFalhas.length - i)),
      PALAVRAS_MINIMAS_DE_UM_TRECHO,
    );
    const trecho = trechoDasFalhasDoCheck(check, linhasDasFalhas, Math.min(parteDoCheck, palavrasDisponiveis));
    palavrasDisponiveis -= palavras(trecho);
    if (trecho !== "") trechos.push(trecho);
  }
  return [semTrechos, ...trechos].join("\n\n");
}
