import type { AgregadoDemanda } from "../../../processo/publico.ts";
import type { AnexoNoDisco, ContextoDoPrompt } from "./contexto_do_prompt.ts";
import { ticketAtualDaEtapa } from "../../../planejamento/publico.ts";

/** A seção do prompt que só uma Etapa lê, com dados que já existem quando o agente dela é lançado. */
export type SecaoDoPrompt = (contexto: ContextoDoPrompt) => string;

export const secao = (titulo: string, texto: string): string => `## ${titulo}\n\n${texto.trim() || "(vazio)"}\n`;

export const caminhoDoAnexoNoPrompt = (a: AnexoNoDisco): string =>
  a.caminho === null ? "(arquivo ausente do armazenamento)" : `\`${a.caminho}\``;

export const linhaDoAnexo = (a: AnexoNoDisco): string => `- \`${a.nome}\`: ${caminhoDoAnexoNoPrompt(a)}`;

/** Junta as seções da etapa, sem as vazias (peças que a demanda não tem). */
export const juntarSecoes = (secoes: readonly string[]): string => secoes.filter((s) => s !== "").join("\n");

export interface ArquivosAlterados {
  base: string;
  head: string;
  arquivos: {
    caminho: string;
    status: string;
    adicionadas: number | null;
    removidas: number | null;
    previsto: string | null;
  }[];
  previstosNaoTocados: string[];
}

/** O `arquivos_alterados` que a Fabriquinha gravou no ticket revisor antes do pi dele. */
export const arquivosAlteradosDoRevisor = (ag: AgregadoDemanda, revisor: number): ArquivosAlterados | undefined =>
  ag.evidencias.find((e) => e.tipo === "arquivos_alterados" && e.ticket_id === revisor)?.dados as
    ArquivosAlterados | undefined;

type LinhaFitness = Record<"nome" | "descricao" | "comando" | "log", string> & {
  codigoSaida: number | null;
  estourou: boolean;
};

/** Revisões: a matriz que a Fabriquinha coletou antes do pi, com o arquivo de cada log; o revisor a explica. */
export function secaoMatrizFitness({ ag, ticket, anexos }: ContextoDoPrompt): string {
  const ehMatrizDoTicket = (e: { tipo: string; ticket_id?: number }) =>
    e.tipo === "matriz_fitness" && e.ticket_id === ticket.ticket_id;
  const linhasDaMatriz =
    (ag.evidencias.find(ehMatrizDoTicket)?.dados as { linhas: LinhaFitness[] } | undefined)?.linhas ?? [];
  const resultadoDoComando = (l: LinhaFitness) =>
    l.estourou ? "estourou o tempo" : `saiu com código ${String(l.codigoSaida)}`;
  return secao(
    "Matriz de fitness functions",
    "A Fabriquinha rodou cada fitness function na worktree antes desta execução:\n\n" +
      (linhasDaMatriz
        .map((l) => `- **${l.nome}** (${l.descricao}): \`${l.comando}\` ${resultadoDoComando(l)}; log \`${l.log}\``)
        .join("\n") || "(nenhuma)") +
      "\n\nOs logs, em arquivos que você lê:\n\n" +
      (anexos.filter(ehMatrizDoTicket).map(linhaDoAnexo).join("\n") || "(nenhum)"),
  );
}

const VERIFICACOES_DO_COMMIT = ["execucao_testes", "matriz_fitness", "relatorio_sonar"] as const;

/**
 * Revisões: o que a Fabriquinha já verificou no último commit de cada rodada (testes, fitness e Sonar, antes de
 * commitar o ticket), com os comandos e os logs. Código igual ao verificado não precisa rodar de novo.
 */
export function secaoVerificacoesJaFeitas({ ag, ticket, anexos, commitsDosTickets }: ContextoDoPrompt): string {
  const rodadas = ticket.etapa === "revisar_rodada" ? [ticket.rodada_id] : ag.rodadas.map((r) => r.rodada_id);
  const linhas = rodadas.flatMap((rodada_id) => {
    const ultimo = ticketAtualDaEtapa(
      ag,
      "implementar",
      rodada_id,
      (t) => commitsDosTickets?.has(t.ticket_id) === true,
    );
    if (!ultimo) return [];
    const doTicket = (e: { tipo: string; ticket_id?: number }) => e.ticket_id === ultimo.ticket_id;
    const verificacoes = VERIFICACOES_DO_COMMIT.map((tipo) => {
      const evidencia = ag.evidencias.findLast((e) => doTicket(e) && e.tipo === tipo);
      const dados = evidencia?.dados as { comandos?: { comando: string; codigoSaida: number | null }[] } | undefined;
      const comandos = (dados?.comandos ?? []).map((c) => `\`${c.comando}\` saiu com ${String(c.codigoSaida)}`);
      const logs = [...new Map(anexos.filter((a) => doTicket(a) && a.tipo === tipo).map((a) => [a.nome, a])).values()];
      return (
        `  - \`${tipo}\`: ${evidencia === undefined ? "sem evidência aceita" : "evidência aceita"}` +
        (comandos.length > 0 ? ` (${comandos.join("; ")})` : "") +
        `; logs: ${logs.map(caminhoDoAnexoNoPrompt).join(", ") || "(nenhum)"}`
      );
    });
    const endereco = `${ag.demanda.id}.T${String(ultimo.ticket_id)}`;
    return [
      `- ${ag.demanda.id}.R${String(rodada_id)}: último commit ${endereco}, \`${String(commitsDosTickets?.get(ultimo.ticket_id))}\``,
      ...verificacoes,
    ];
  });
  return secao(
    "Verificações já feitas",
    "A Fabriquinha rodou estas verificações no commit de cada ticket abaixo, antes de commitá-lo. Se " +
      "`git rev-parse HEAD^{tree}` na worktree é igual a `git rev-parse <sha>^{tree}` de um deles e " +
      "`git status --porcelain` está vazio, o código é o verificado: use estes resultados e logs, sem rodar de novo " +
      "os comandos listados.\n\n" +
      (linhas.join("\n") || "(nenhuma)"),
  );
}
