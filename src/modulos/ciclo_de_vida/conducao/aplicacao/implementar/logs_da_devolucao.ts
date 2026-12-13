import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

interface TicketDosLogs {
  demanda_id: string;
  ticket_id: number;
}

interface LogDaDevolucao {
  nome: string;
  texto: string;
}

const NOME_DA_PASTA_NA_EXECUCAO = "devolucao";

/** A pasta dos logs completos da devolução do ticket, na raiz da Fabriquinha (fora de `arquivos/`, que o container não monta). */
function pastaDosLogsDaDevolucao(raizDaFabriquinha: string, ticket: TicketDosLogs): string {
  return join(raizDaFabriquinha, "devolucoes", ticket.demanda_id, `T${String(ticket.ticket_id)}`);
}

/** Grava os logs dos comandos que falharam, substituindo os da reprovação anterior. Devolve a pasta. */
export function gravarLogsDaDevolucao(
  raizDaFabriquinha: string,
  ticket: TicketDosLogs,
  logsDosComandosQueFalharam: LogDaDevolucao[],
): string {
  const pasta = pastaDosLogsDaDevolucao(raizDaFabriquinha, ticket);
  rmSync(pasta, { recursive: true, force: true });
  mkdirSync(pasta, { recursive: true });
  for (const { nome, texto } of logsDosComandosQueFalharam) writeFileSync(join(pasta, basename(nome)), texto);
  return pasta;
}

/**
 * Copia os logs da devolução para `<pasta da execução>/devolucao/`, que o container da execução monta. Devolve os
 * caminhos das cópias, vazio quando o ticket não tem logs de devolução.
 * @testes o lançamento da execução ainda não a chama; a condução do implementar só grava e remove
 */
export function copiarLogsDaDevolucaoParaExecucao(
  raizDaFabriquinha: string,
  ticket: TicketDosLogs,
  pastaDaExecucao: string,
): string[] {
  const origem = pastaDosLogsDaDevolucao(raizDaFabriquinha, ticket);
  if (!existsSync(origem)) return [];
  const destino = join(pastaDaExecucao, NOME_DA_PASTA_NA_EXECUCAO);
  rmSync(destino, { recursive: true, force: true });
  cpSync(origem, destino, { recursive: true });
  return readdirSync(destino).map((nome) => join(destino, nome));
}

/** Apaga a pasta dos logs da devolução; o ticket concluído não precisa mais deles. */
export function removerLogsDaDevolucao(raizDaFabriquinha: string, ticket: TicketDosLogs): void {
  rmSync(pastaDosLogsDaDevolucao(raizDaFabriquinha, ticket), { recursive: true, force: true });
}
