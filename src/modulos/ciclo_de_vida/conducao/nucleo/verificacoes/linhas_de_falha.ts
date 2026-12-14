/**
 * Extrai do log de um comando de Verificação, ou de um job de CI (GitHub Actions e Azure DevOps), o que falhou, nos
 * formatos conhecidos: reporter spec e cobertura do `node --test`, TAP, `tsc`, `eslint`, `prettier`, Playwright,
 * `pytest` e as linhas `##[error]` da CI. Cada elemento devolvido é uma falha (possivelmente de várias linhas).
 * Devolve lista vazia quando não reconhece nenhum formato; o corte por tamanho é de quem monta o motivo.
 */
export function linhasDeFalha(log: string): string[] {
  const linhas = log.split(/\r?\n/).map((linha) => linha.replace(PREFIXO_DE_LINHA_DA_CI, ""));
  return EXTRATORES_POR_FORMATO.flatMap((extrairFalhasDoFormato) => extrairFalhasDoFormato(linhas));
}

type ExtratorDeFormato = (linhas: string[]) => string[];

const PREFIXO_DE_LINHA_DA_CI = /^(?:[^\t]*\t[^\t]*\t)?\ufeff?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;
const LINHA_DE_PILHA_INTERNA_DO_NODE = /^\s+at .*node:/;
const PERCENTUAL = /^\d+(?:\.\d+)?$/;
const LINHA_DE_ERRO_DO_ESLINT = /^\s+\d+:\d+\s{2,}(?:error|warning)\s{2,}\S/;
const CABECALHO_DE_FALHA_DO_PLAYWRIGHT = /^\s*\d+\) (?:\[[^\]]+\] › )?\S+:\d+:\d+ › .+$/;
const ERRO_DO_TSC = /^\S.*(?:\(\d+,\d+\): |:\d+:\d+ - )error TS\d+: /;

function falhasDoReporterSpec(linhas: string[]): string[] {
  const inicio = linhas.findIndex((linha) => linha.startsWith("✖ failing tests:"));
  if (inicio === -1) return [];
  const fimRelativo = linhas.slice(inicio + 1).findIndex((linha) => linha.startsWith("ℹ"));
  const fim = fimRelativo === -1 ? linhas.length : inicio + 1 + fimRelativo;
  const falhas: string[][] = [];
  for (const linha of linhas.slice(inicio + 1, fim)) {
    if (linha.startsWith("test at ")) falhas.push([]);
    const ehLinhaUtil = linha.trim() !== "" && !LINHA_DE_PILHA_INTERNA_DO_NODE.test(linha);
    if (ehLinhaUtil) falhas.at(-1)?.push(linha.trimEnd());
  }
  return falhas.map((linhasDaFalha) => linhasDaFalha.join("\n"));
}

function falhasDeCoberturaAbaixoDoMinimo(linhas: string[]): string[] {
  const linhasDoLimiar = linhas.filter((linha) => linha.includes("does not meet threshold"));
  if (linhasDoLimiar.length === 0) return [];
  const arquivosAbaixoDoMinimo = linhas.filter((linha) => {
    const percentuais = linha
      .split("|")
      .slice(1, 4)
      .map((coluna) => coluna.trim());
    const ehLinhaDeArquivo = percentuais.length === 3 && percentuais.every((percentual) => PERCENTUAL.test(percentual));
    return ehLinhaDeArquivo && percentuais.some((percentual) => Number(percentual) < 100);
  });
  return [...linhasDoLimiar, ...arquivosAbaixoDoMinimo].map((linha) => linha.replace(/^ℹ\s*/, "").trim());
}

function falhasDoTap(linhas: string[]): string[] {
  const falhas: string[][] = [];
  let recuoDasChaves = -1;
  let dentroDeCampoRelevante = false;
  for (const linha of linhas) {
    const recuo = linha.length - linha.trimStart().length;
    if (/^\s*not ok /.test(linha)) {
      falhas.push([linha.trim()]);
      dentroDeCampoRelevante = false;
    } else if (/^\s*---\s*$/.test(linha)) {
      recuoDasChaves = recuo;
    } else if (recuo === recuoDasChaves) {
      dentroDeCampoRelevante = /^\s*(?:location|error):/.test(linha);
      if (dentroDeCampoRelevante) falhas.at(-1)?.push(linha.trim());
    } else if (recuo > recuoDasChaves && dentroDeCampoRelevante) {
      falhas.at(-1)?.push(linha.trim());
    } else {
      dentroDeCampoRelevante = false;
    }
  }
  return falhas.map((linhasDaFalha) => linhasDaFalha.join("\n"));
}

function falhasDoTsc(linhas: string[]): string[] {
  return linhas.filter((linha) => ERRO_DO_TSC.test(linha));
}

function falhasDoEslint(linhas: string[]): string[] {
  const falhas: string[] = [];
  let arquivoAtual = "";
  for (const linha of linhas) {
    if (LINHA_DE_ERRO_DO_ESLINT.test(linha)) falhas.push(`${arquivoAtual} ${linha.trim()}`);
    else if (/^\S/.test(linha)) arquivoAtual = linha.trim();
  }
  return falhas;
}

function falhasDoPrettier(linhas: string[]): string[] {
  return linhas.filter((linha) => /^\[warn\] (?!Code style)/.test(linha)).map((linha) => linha.trim());
}

function falhasDoPlaywright(linhas: string[]): string[] {
  const falhas: string[] = [];
  linhas.forEach((linha, indice) => {
    if (!CABECALHO_DE_FALHA_DO_PLAYWRIGHT.test(linha)) return;
    const primeiraLinhaDoErro = linhas.slice(indice + 1).find((seguinte) => seguinte.trim() !== "") ?? "";
    falhas.push([linha.replaceAll("─", "").trim(), primeiraLinhaDoErro.trim()].filter(Boolean).join("\n"));
  });
  return falhas;
}

function falhasDoPytest(linhas: string[]): string[] {
  return linhas.filter((linha) => /^FAILED \S+::\S+/.test(linha));
}

function falhasMarcadasPelaCI(linhas: string[]): string[] {
  return linhas.filter((linha) => linha.startsWith("##[error]")).map((linha) => linha.slice("##[error]".length));
}

const EXTRATORES_POR_FORMATO: ExtratorDeFormato[] = [
  falhasDoReporterSpec,
  falhasDeCoberturaAbaixoDoMinimo,
  falhasDoTap,
  falhasDoTsc,
  falhasDoEslint,
  falhasDoPrettier,
  falhasDoPlaywright,
  falhasDoPytest,
  falhasMarcadasPelaCI,
];
