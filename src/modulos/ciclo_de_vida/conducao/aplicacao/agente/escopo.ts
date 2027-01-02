/**
 * Onde o agente de uma execução age (comparacao-sdlc-implementacao.md §6): da identidade do processo vêm o Ator, a sessão, o
 * ticket composto e o projeto, ou a persona, na conversa com ela. Os casos de uso do agente conferem aqui que a execução
 * segue aberta e que o endereço pedido é o do próprio ticket ou da própria demanda; ninguém além do próprio agente lê ou escreve.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  type AgregadoDemanda,
  pedidosRecebidosEmLote,
  type TicketDemanda,
  ticketDoDono,
} from "../../../processo/publico.ts";
import { type Ator, Endereco, formatarTicketRef } from "../../../etapas/publico.ts";
import { encontrado, ErroDeEscopo, ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { type Execucao, montarSessoesDeAgente } from "../../../../sessoes/publico.ts";
import { personaDoDono } from "../conversa_com_persona/dono_da_conversa.ts";
import { exigirTrabalhoDoTicket } from "../politica_dos_agentes/trabalho_do_ticket.ts";

/** A identidade do processo que age: o `id` basta, e o `Execucao` inteiro também serve. */
export type ProcessoDoAgente = Pick<Execucao, "id">;

/** Onde um agente age: o Ator que ele é (`trabalho_id` é o id de `processo_do_trabalho`), a sessão e o ticket composto que ele roda. */
export interface EscopoDoAgente {
  readonly ator: Extract<Ator, { tipo: "agente" }>;
  readonly sessao: string;
  readonly demanda_id: string;
  readonly ticket_id: number;
  readonly projeto: string;
}

/** Onde o agente da conversa com a persona age: sem demanda, ticket nem projeto, só a persona que conversa. */
export interface EscopoDaConversa {
  readonly ator: Extract<Ator, { tipo: "agente" }>;
  readonly sessao: string;
  readonly persona_id: number;
}

export const ehEscopoDaConversa = (escopo: EscopoDoAgente | EscopoDaConversa): escopo is EscopoDaConversa =>
  "persona_id" in escopo;

/** Lê o JSON de um valor de opção (um arquivo, ou o stdin com `-`); `opcao` é a opção que o erro cita. */
export type LeitorDeJson = (valor: string, opcao?: string) => Promise<unknown>;

/** A sessão da execução e se a execução já terminou; `undefined` se ela não está em `processo_do_trabalho`. */
function sessaoDaExecucao(banco: DatabaseSync, execucao: string) {
  const [sessao] = montarSessoesDeAgente({ banco }).listar({ execucoes: [execucao] });
  return sessao && { ...sessao, terminada: sessao.execucoes.some((e) => e.id === execucao && e.fim != null) };
}

/**
 * O escopo do agente de `execucao`, ou `undefined` se ela não é de uma sessão de ticket; terminada é ErroDeEscopo.
 */
function resolverEscopoDoAgente(banco: DatabaseSync, execucao: string): EscopoDoAgente | undefined {
  const sessao = sessaoDaExecucao(banco, execucao);
  const ticket = sessao && ticketDoDono(sessao.dono);
  if (!ticket) return undefined;
  if (sessao.terminada) {
    throw new ErroDeEscopo(`a execução ${execucao} já terminou`, "peça ao Auditor uma nova execução");
  }
  const pedido = encontrado(
    pedidosRecebidosEmLote(banco, [ticket.demanda_id]).get(ticket.demanda_id),
    `a demanda ${ticket.demanda_id} não existe`,
    "confira o id da demanda",
  );
  return { ator: { tipo: "agente", trabalho_id: execucao }, sessao: sessao.id, ...ticket, projeto: pedido.projeto };
}

/** O escopo da conversa da `execucao`, ou `undefined` se ela não é de uma conversa; terminada é ErroDeEscopo. */
function resolverEscopoDaConversa(banco: DatabaseSync, execucao: string): EscopoDaConversa | undefined {
  const sessao = sessaoDaExecucao(banco, execucao);
  if (!sessao) return undefined;
  const persona_id = personaDoDono(sessao.dono);
  if (persona_id === undefined) return undefined;
  if (sessao.terminada) {
    throw new ErroDeEscopo(`a execução ${execucao} já terminou`, "abra uma nova conversa com a persona");
  }
  return { ator: { tipo: "agente", trabalho_id: execucao }, sessao: sessao.id, persona_id };
}

/**
 * O escopo do agente do processo vivo que tem `token`, de ticket ou de conversa; `undefined` se o token é desconhecido, o
 * processo já terminou ou a sessão é de outro tipo de dono.
 */
export function resolverEscopoDoToken(
  banco: DatabaseSync,
  token: string,
): EscopoDoAgente | EscopoDaConversa | undefined {
  const [sessao] = montarSessoesDeAgente({ banco }).listar({ token });
  const execucao = sessao?.execucoes.find((e) => e.fim == null);
  return execucao && (resolverEscopoDoAgente(banco, execucao.id) ?? resolverEscopoDaConversa(banco, execucao.id));
}

/** O escopo do agente do `processo`, que existe e segue aberto. */
export function escopoDoProcessoAberto(banco: DatabaseSync, processo: ProcessoDoAgente): EscopoDoAgente {
  return existe(
    resolverEscopoDoAgente(banco, processo.id),
    `a execução ${processo.id} não existe`,
    "confira a execução",
  );
}

/** A reconferência que cada escrita faz dentro da transação: a execução segue aberta e é do ticket do agente. */
export function reconferirExecucao(banco: DatabaseSync, agente: EscopoDoAgente | EscopoDaConversa): void {
  if (ehEscopoDaConversa(agente)) {
    existe(
      resolverEscopoDaConversa(banco, agente.ator.trabalho_id),
      `a execução ${agente.ator.trabalho_id} não existe`,
      "confira a execução",
    );
    return;
  }
  escopoDoProcessoAberto(banco, { id: agente.ator.trabalho_id });
  exigirTrabalhoDoTicket(banco, agente.ator, agente);
}

export const enderecoDoTicketDoAgente = (agente: EscopoDoAgente): string => formatarTicketRef(agente);

/** O ticket de `texto`, que só pode ser o do agente; `T-3` e outras formas erram mostrando o endereço certo. */
export function exigirTicketProprio(agente: EscopoDoAgente, texto: string, paraAgir = false): void {
  const proprio = enderecoDoTicketDoAgente(agente);
  const forma = `use o endereço do seu ticket, ${proprio}`;
  let endereco;
  try {
    endereco = Endereco.ler(texto);
  } catch {
    throw new ErroDeRegra(`${texto} não é um endereço de ticket`, forma);
  }
  if (endereco.ticket_id === undefined) throw new ErroDeRegra(`${texto} não é um ticket`, forma);
  if (endereco.toString() !== proprio) {
    throw paraAgir
      ? new ErroDeEscopo("o agente só age no próprio ticket", `aja em ${proprio}`)
      : new ErroDeEscopo("o agente só lê o próprio ticket", `leia ${proprio}`);
  }
}

export function exigirDemandaPropria(agente: EscopoDoAgente, texto: string): void {
  if (texto !== agente.demanda_id) {
    throw new ErroDeEscopo(
      "o agente só lê a própria demanda",
      `leia ${agente.demanda_id}, a do seu ticket ${enderecoDoTicketDoAgente(agente)}`,
    );
  }
}

/** O ticket `ticket_id` do agregado; o que não existe é ErroDeInexistente com o endereço público dele. */
export function exigirTicket(agregado: AgregadoDemanda, ticket_id: number): TicketDemanda {
  return encontrado(
    agregado.tickets.find((t) => t.ticket_id === ticket_id),
    `o ticket ${formatarTicketRef({ demanda_id: agregado.demanda.id, ticket_id })} não existe`,
    "confira a execução",
  );
}
