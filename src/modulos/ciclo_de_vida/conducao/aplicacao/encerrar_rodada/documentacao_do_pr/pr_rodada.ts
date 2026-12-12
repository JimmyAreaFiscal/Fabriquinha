/**
 * Título, marca e corpo do PR da rodada (branch da rodada → branch da demanda). Só endereços públicos (D09):
 * `I-206`, `I-206.R2`, `I-206.T3`; o id interno do ticket nunca aparece.
 */
import type { AgregadoDemanda } from "../../../../processo/publico.ts";
import { formatarRodadaRef, formatarTicketRef } from "../../../../etapas/publico.ts";
import { ErroDeRegra } from "../../../../../../shared/nucleo/erros.ts";
import type { Id } from "../../../../../../shared/nucleo/primitivos.ts";
import { codigo, dolares, inteiro, lista, neutro, plural, tabela } from "./corpo_do_pr.ts";
import type { ProdutividadeRodada } from "../../../../metricas_de_qualidade/publico.ts";
import type { ConfiguracaoDoModelo } from "../../../../../sessoes/publico.ts";

/** Os campos de `mensagem_pr` que o PR da rodada usa (schema do F3). */
interface MensagemPR {
  titulo: string;
  oQueMudou: string;
  decisoesNaoObvias: string[];
  naoFeito: string[];
  comoRevisar: string[];
  naoVerificado: string[];
  reversao?: string;
}

/** `<feat|fix>: <titulo> [I-206.R2]`. */
/** @testes o teste exercita direto; a produção a usa só dentro do módulo */
export const tituloDoPRRodada = (ag: AgregadoDemanda, rodada: Id, titulo: string): string =>
  `${ag.demanda.tipo === "funcionalidade" ? "feat" : "fix"}: ${titulo} [${formatarRodadaRef({ demanda_id: ag.demanda.id, rodada_id: rodada })}]`;

/** A marca invisível do PR publicado pelo ticket `encerrar_rodada`, para reconhecê-lo depois de uma queda. */
export const marcaDoPRRodada = (demanda: string, ticket: Id): string =>
  `<!-- fabriquinha ${formatarTicketRef({ demanda_id: demanda, ticket_id: ticket })} -->`;

const SEM_CONFIGURACAO = "padrão do harness";

/** A autoria do PR: a persona e o modelo e o effort com que a execução do `encerrar_rodada` rodou. */
export interface AutoriaDoPR {
  persona: { nome: string };
  configuracao_agente?: ConfiguracaoDoModelo;
}

/** A última linha do corpo do PR: `Persona: <nome> · <provedor>/<modelo> · <effort>`. */
function linhaDaPersonaDoPR({ persona, configuracao_agente }: AutoriaDoPR): string {
  const modelo = configuracao_agente?.modelo;
  const doModelo = modelo ? `${modelo.provedor}/${modelo.nome}` : SEM_CONFIGURACAO;
  return `Persona: ${persona.nome} · ${doModelo} · ${configuracao_agente?.effort ?? SEM_CONFIGURACAO}`;
}

const custo = (c: { custo: number; custoIncompleto: boolean }): string =>
  c.custoIncompleto ? `${dolares(c.custo)} (incompleto)` : dolares(c.custo);

/** Resume `texto` em até `limite` caracteres; `undefined` quando não conseguiu. */
type ResumirContexto = (texto: string, limite: number) => Promise<string | undefined>;

const TITULO_DO_RESUMO = "Contexto (resumido)";

/**
 * O corpo completo e o publicado, que cabe em `limite` caracteres, com remissão ao `pr_aberto` quando condensado.
 * Para condensar, as seções do `mensagem_pr` ficam inteiras e as da demanda e as gerais (tickets e custo) vão para
 * `resumir`; sem resumo que caiba, elas ficam só no corpo completo, e o corte é o último recurso.
 */
export async function montarPRRodada(
  ag: AgregadoDemanda,
  rodada: Id,
  ticket: Id,
  relatorio: ProdutividadeRodada,
  limite: number,
  resumir: ResumirContexto,
  autoria?: AutoriaDoPR,
): Promise<{ titulo: string; completo: string; publicado: string }> {
  const assinatura = autoria === undefined ? "" : `\n\n${linhaDaPersonaDoPR(autoria)}`;
  const limiteDoCorpo = limite - assinatura.length;
  const demanda = ag.demanda.id;
  const refRodada = formatarRodadaRef({ demanda_id: demanda, rodada_id: rodada });
  const refTicket = formatarTicketRef({ demanda_id: demanda, ticket_id: ticket });
  const mensagem = ag.evidencias.findLast((e) => e.ticket_id === ticket && e.tipo === "mensagem_pr")?.dados as
    MensagemPR | undefined;
  if (!mensagem) {
    throw new ErroDeRegra(
      `o PR da ${refRodada} não pode ser montado: falta a evidência mensagem_pr de ${refTicket}`,
      "o agente entrega a mensagem_pr antes da publicação",
    );
  }
  const concluidos = ag.tickets.filter((t) => t.rodada_id === rodada && t.estado === "concluido");
  const secoes: [string, string, boolean?][] = [
    ["Por quê", `${neutro(ag.demanda.titulo)} (${demanda}, ${refRodada})\n\n${neutro(ag.demanda.descricao)}`, true],
    ["O que mudou", neutro(mensagem.oQueMudou)],
    ["Decisões não óbvias", lista(mensagem.decisoesNaoObvias, "Nenhuma.")],
    ["Fora do escopo", lista(mensagem.naoFeito, "Nada declarado.")],
    [
      "Tickets da rodada concluídos",
      lista(
        concluidos.map(
          (t) => `${codigo(formatarTicketRef(t))} (${t.etapa})${t.titulo === undefined ? "" : `: ${t.titulo}`}`,
        ),
        "Nenhum.",
      ),
      true,
    ],
    [
      "Como revisar",
      mensagem.comoRevisar.map((p, i) => `${String(i + 1)}. ${neutro(p).replaceAll("\n", "\n   ")}`).join("\n"),
    ],
    ["Não verificado", lista(mensagem.naoVerificado, "Nada.")],
    ["Reversão", mensagem.reversao === undefined ? "Não declarada." : neutro(mensagem.reversao)],
    [
      "Autoria e custo",
      `Produzido por agentes pi na Fabriquinha.\n\n${tabela(
        ["Ticket", "Etapa", "Execuções", "Tokens", "Custo"],
        [
          ...relatorio.tickets.map((t) => [
            t.ticket,
            t.etapa,
            inteiro(t.execucoes),
            inteiro(t.tokensEntrada + t.tokensSaida + t.tokensCacheLeitura + t.tokensCacheEscrita),
            custo(t),
          ]),
          [
            "Total",
            "",
            plural(relatorio.total.execucoes, "execução", "execuções"),
            inteiro(
              relatorio.total.tokensEntrada +
                relatorio.total.tokensSaida +
                relatorio.total.tokensCacheLeitura +
                relatorio.total.tokensCacheEscrita,
            ),
            custo(relatorio.total),
          ],
        ],
      )}`,
      true,
    ],
  ];
  const corpo = (partes: readonly (readonly [string, string, boolean?])[]) =>
    [marcaDoPRRodada(demanda, ticket), ...partes.map(([titulo, texto]) => `## ${titulo}\n\n${texto.trim()}`)].join(
      "\n\n",
    );
  const completoSemAssinatura = corpo(secoes) + "\n";
  const completo = autoria === undefined ? completoSemAssinatura : corpo(secoes) + assinatura;
  const titulo = tituloDoPRRodada(ag, rodada, mensagem.titulo);
  if (completoSemAssinatura.length <= limiteDoCorpo) return { titulo, completo, publicado: completo };

  const fim = `\n\n… corpo completo em ${refRodada}, evidência pr_aberto\n`;
  const doPR = secoes.filter(([, , deContexto]) => !deContexto);
  const semContexto = corpo(doPR) + fim;
  const orcamento = limiteDoCorpo - semContexto.length - `\n\n## ${TITULO_DO_RESUMO}\n\n`.length;
  if (orcamento > 0) {
    const contexto = secoes.filter(([, , deContexto]) => deContexto);
    const resumo = await resumir(contexto.map(([t, texto]) => `## ${t}\n\n${texto.trim()}`).join("\n\n"), orcamento);
    const neutralizado = resumo === undefined ? "" : neutro(resumo).trim();
    if (neutralizado !== "" && neutralizado.length <= orcamento) {
      return { titulo, completo, publicado: corpo([[TITULO_DO_RESUMO, neutralizado], ...doPR]) + fim + assinatura };
    }
  }
  if (semContexto.length <= limiteDoCorpo) return { titulo, completo, publicado: semContexto + assinatura };
  const publicado = semContexto.slice(0, limiteDoCorpo - fim.length).replace(/[\uD800-\uDBFF]$/, "") + fim;
  return { titulo, completo, publicado: publicado + assinatura };
}
