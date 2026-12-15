/**
 * As sessões de um contexto com as execuções e o Uso delas, lidos num snapshot e gravados numa unidade de trabalho só:
 * o fim de uma execução e o Uso dela entram juntos (MELHORIAS §5.2). Também o Uso em lote, por sessão, contexto e período.
 */
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { gravarUsoDasExecucoes, lerUsoDasExecucoes, type UsoDaExecucao } from "../../metricas_de_execucao/publico.ts";
import {
  type ContextoDaLeitura,
  execucoesDoFiltro,
  type FiltroDasExecucoes,
  gravarSessoesEExecucoes,
  lerSessoesEExecucoes,
  type SessoesEExecucoes,
} from "../armazenamento/sessoes_e_execucoes.ts";
import {
  type ContextoDaConversa,
  type ContextoDeTicketOuDeConversa,
  ehConversaComPersona,
  Execucao,
  type Sessao,
  type SessaoDeTicketOuDeConversa,
  type SessaoDoContexto,
} from "../nucleo/sessao.ts";

interface SessoesDoContexto<S extends SessaoDeTicketOuDeConversa = Sessao> extends SessoesEExecucoes<S> {
  usos: UsoDaExecucao[];
}

/** O Uso medido das execuções que casam com o filtro, sem ler conversa nem sessão, na ordem em que foi gravado. */
/** @testes o teste exercita os filtros direto; a produção o usa só dentro do módulo */
export const usoEmLote = (banco: DatabaseSync, filtro: FiltroDasExecucoes): UsoDaExecucao[] =>
  lerEmSnapshot(banco, () => lerUsoDasExecucoes(banco, execucoesDoFiltro(banco, filtro)));

/** As sessões do contexto (`ticket_id` nulo: a demanda inteira), com as execuções e o Uso delas, num snapshot só. */
export const carregarSessoesDoContexto = <C extends ContextoDaLeitura | ContextoDaConversa>(
  banco: DatabaseSync,
  contexto: C,
): SessoesDoContexto<SessaoDoContexto<C>> =>
  lerEmSnapshot(banco, () => {
    const lidas = lerSessoesEExecucoes(banco, contexto);
    return { ...lidas, usos: usoEmLote(banco, { sessoes: lidas.sessoes.map(({ id }) => id) }) };
  });

const pertenceAoContexto = (sessao: SessaoDeTicketOuDeConversa, contexto: ContextoDeTicketOuDeConversa): boolean =>
  ehConversaComPersona(contexto)
    ? "persona_id" in sessao && sessao.persona_id === contexto.persona_id
    : "demanda_id" in sessao && sessao.demanda_id === contexto.demanda_id && sessao.ticket_id === contexto.ticket_id;

const descreverContexto = (contexto: ContextoDeTicketOuDeConversa): string =>
  ehConversaComPersona(contexto)
    ? `da conversa com a persona ${String(contexto.persona_id)}`
    : `do ticket ${contexto.demanda_id}/${String(contexto.ticket_id)}`;

function validar(
  contexto: ContextoDeTicketOuDeConversa,
  { sessoes, execucoes, usos }: SessoesDoContexto<SessaoDeTicketOuDeConversa>,
): void {
  const deOutroContexto = sessoes.find((s) => !pertenceAoContexto(s, contexto));
  if (deOutroContexto) throw new ErroDeRegra(`sessão ${deOutroContexto.id} não é ${descreverContexto(contexto)}`);
  const ids = new Set(sessoes.map((s) => s.id));
  const semSessao = execucoes.find((e) => !ids.has(e.trabalho_id));
  if (semSessao) throw new ErroDeRegra(`execução ${semSessao.id} não é de uma sessão do ticket`);
  for (const execucao of execucoes) {
    const validacao = Execucao.safeParse(execucao);
    if (!validacao.success)
      throw new ErroDeRegra(
        `execução ${execucao.id} inválida: ${validacao.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      );
  }
  const idsDasExecucoes = new Set(execucoes.map((e) => e.id));
  const usoSemExecucao = usos.find((u) => !idsDasExecucoes.has(u.execucao_id));
  if (usoSemExecucao)
    throw new ErroDeRegra(`uso da execução ${usoSemExecucao.execucao_id} não é de uma execução do ticket`);
}

/** Carrega as sessões do contexto, aplica a transição pura e grava o resultado numa unidade de trabalho (erro desfaz tudo). */
export const comSessoesDoContexto = <C extends ContextoDeTicketOuDeConversa>(
  banco: DatabaseSync,
  contexto: C,
  transicao: (estado: SessoesDoContexto<SessaoDoContexto<C>>) => SessoesDoContexto<SessaoDoContexto<C>>,
): SessoesDoContexto<SessaoDoContexto<C>> =>
  escrever(banco, () => {
    const antes = carregarSessoesDoContexto(banco, contexto);
    const depois = transicao(antes);
    validar(contexto, depois);
    gravarSessoesEExecucoes(banco, antes, depois);
    gravarUsoDasExecucoes(banco, depois.usos);
    return depois;
  });
