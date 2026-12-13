/**
 * As peças puras do plano aprovado e do desenho que o prompt de execução e de revisão leva ao agente: montadas do
 * estado materializado do agregado (endereços da demanda, rodadas e tickets corretivos incluídos), sem I/O. Cada peça
 * devolve "" quando a demanda não tem o que ela mostra, e quem monta o prompt omite a seção.
 */
import type { AgregadoDemanda } from "../../../processo/publico.ts";
import { lerPlanoGravado } from "../../../planejamento/publico.ts";
import { linhaDoAnexo, secao } from "./secoes_do_prompt.ts";
import { type ContextoDoPrompt } from "./contexto_do_prompt.ts";

interface DesenhoSolucao {
  resumo: string;
  arquivosPrevistos: Record<"caminho" | "acao" | "motivo", string>[];
  foraDeEscopo: string[];
}

type RodadaDoAgregado = AgregadoDemanda["rodadas"][number];

const ehDoDesenhoDaDemanda = (e: { tipo: string; rodada_id?: number; ticket_id?: number }): boolean =>
  e.tipo === "desenho_solucao" && e.rodada_id === undefined && e.ticket_id === undefined;

const listaOuNenhum = (linhas: readonly string[]): string => linhas.join("\n") || "(nenhum)";

/** O desenho aprovado: resumo, fora de escopo e o caminho do HTML; os arquivos previstos só a pedido. */
export function textoDoDesenhoAprovado(
  { ag, anexos }: ContextoDoPrompt,
  { comArquivosPrevistos }: { comArquivosPrevistos: boolean },
): string {
  const desenho = ag.evidencias.find(ehDoDesenhoDaDemanda)?.dados as DesenhoSolucao | undefined;
  if (!desenho) return "";
  const arquivosPrevistos = comArquivosPrevistos
    ? [
        "Arquivos previstos:\n\n" +
          desenho.arquivosPrevistos.map((a) => `- \`${a.caminho}\` (${a.acao}): ${a.motivo}`).join("\n"),
      ]
    : [];
  return [
    desenho.resumo,
    ...arquivosPrevistos,
    "Fora de escopo:\n\n" + (desenho.foraDeEscopo.map((f) => `- ${f}`).join("\n") || "(nada)"),
    "O HTML do desenho, num arquivo que você lê:\n\n" +
      anexos.filter(ehDoDesenhoDaDemanda).map(linhaDoAnexo).join("\n"),
  ].join("\n\n");
}

function decisoesDoPlanoAprovado(ag: AgregadoDemanda): string {
  const aprovacao = ag.versoes_plano.find((v) => v.origem === "aprovacao_do_planejamento");
  const decisoes = aprovacao ? lerPlanoGravado(aprovacao.dados).decisoes : [];
  return (
    "Decisões do plano:\n\n" + (decisoes.map((d) => `- ${d.decisao} (motivo: ${d.motivo})`).join("\n") || "(nenhuma)")
  );
}

function blocoDaRodada(ag: AgregadoDemanda, rodada: RodadaDoAgregado): string {
  const endereco = (sufixo: string, id: number) => `${ag.demanda.id}.${sufixo}${String(id)}`;
  const daRodada = <T extends { rodada_id: number }>(itens: readonly T[]) =>
    itens.filter((i) => i.rodada_id === rodada.rodada_id);
  const ticketsDeImplementar = ag.tickets.filter((t) => t.etapa === "implementar" && t.rodada_id === rodada.rodada_id);
  const rodadasDeQueDepende = daRodada(ag.dependencias_rodada).map((d) => {
    const titulo = ag.rodadas.find((r) => r.rodada_id === d.depende_rodada_id)?.titulo;
    return `- ${endereco("R", d.depende_rodada_id)}${titulo === undefined ? "" : `, ${titulo}`}`;
  });
  const blocoDoTicket = (t: (typeof ticketsDeImplementar)[number]) => {
    const caminhos = ag.caminhos_ticket.filter((c) => c.ticket_id === t.ticket_id).map((c) => `\`${c.caminho}\``);
    const dependencias = ag.dependencias_ticket
      .filter((d) => d.ticket_id === t.ticket_id)
      .map((d) => endereco("T", d.depende_ticket_id));
    return [
      `- ${endereco("T", t.ticket_id)}, ${t.titulo ?? "sem título"}`,
      `  - Caminhos: ${caminhos.join(", ") || "(nenhum)"}`,
      `  - Dependências: ${dependencias.join(", ") || "(nenhuma)"}`,
    ].join("\n");
  };
  return [
    `### ${endereco("R", rodada.rodada_id)}, ${rodada.titulo}`,
    "Critérios citados: " +
      (daRodada(ag.criterios_citados)
        .map((c) => c.criterio_id)
        .join(", ") || "(nenhum)"),
    "Arquivos previstos:\n\n" + listaOuNenhum(daRodada(ag.arquivos_previstos_rodada).map((a) => `- \`${a.caminho}\``)),
    "Rodadas de que depende:\n\n" + listaOuNenhum(rodadasDeQueDepende),
    "Tickets de implementar:\n\n" + listaOuNenhum(ticketsDeImplementar.map(blocoDoTicket)),
  ].join("\n\n");
}

function secaoDoPlano(titulo: string, ag: AgregadoDemanda, rodadas: readonly RodadaDoAgregado[]): string {
  if (ag.versoes_plano.length === 0 || rodadas.length === 0) return "";
  return secao(titulo, [...rodadas.map((r) => blocoDaRodada(ag, r)), decisoesDoPlanoAprovado(ag)].join("\n\n"));
}

/**
 * O plano da rodada do ticket: ela, as rodadas de que depende, os tickets de implementar e as decisões do plano.
 * @testes a montagem do prompt as liga em outro ticket da rodada
 */
export const secaoDoPlanoDaRodada = ({ ag, ticket }: ContextoDoPrompt): string =>
  secaoDoPlano(
    "Plano da rodada",
    ag,
    ag.rodadas.filter((r) => r.rodada_id === ticket.rodada_id),
  );

/**
 * O plano da demanda inteira: todas as rodadas, as corretivas incluídas, e as decisões do plano.
 * @testes a montagem do prompt a liga em outro ticket da rodada
 */
export const secaoDoPlanoDaDemanda = ({ ag }: ContextoDoPrompt): string =>
  secaoDoPlano("Plano da demanda", ag, ag.rodadas);

/**
 * O desenho aprovado para quem executa e revisa: resumo, fora de escopo e o HTML, sem os arquivos previstos.
 * @testes a montagem do prompt a liga em outro ticket da rodada
 */
export const secaoDoDesenhoAprovado = (contexto: ContextoDoPrompt): string => {
  const texto = textoDoDesenhoAprovado(contexto, { comArquivosPrevistos: false });
  return texto === "" ? "" : secao("Desenho aprovado", texto);
};
