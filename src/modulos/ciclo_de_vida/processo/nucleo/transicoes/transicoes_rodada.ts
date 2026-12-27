/**
 * Ciclo da rodada (comparacao-sdlc-implementacao.md §4): implementações concluídas, revisão e conferência técnica do PR.
 * Funções puras (agregado, entrada, ator, contexto) → agregado; o agregado de entrada nunca é mutado.
 */
import { z } from "zod";
import {
  type Ator,
  CATALOGO_DE_ETAPAS,
  Endereco,
  etapaDoPapel,
  type EtapaTicket,
  exigirAtor,
  FABRIQUINHA,
} from "../../../etapas/publico.ts";
import { DemandaId } from "../../../../../shared/nucleo/demanda/demanda_id.ts";
import type { AgregadoDemanda, RodadaDemanda, TicketDemanda } from "../agregado/agregado_demanda.ts";
import {
  CICLO_DA_DEMANDA,
  CICLO_DA_RODADA,
  CICLO_DO_TICKET,
  estadoDaRodadaNaEtapa,
  etapaSeguinte,
  PRIMEIRA_ETAPA_DA_RODADA,
  EstadoRodada,
} from "../ciclos/ciclos.ts";
import { ErroDeEscopo, ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { criarTicket, ticketAtualDaEtapa } from "../item_de_trabalho.ts";
import { correcaoDosTicketsDaRodada } from "../plano.ts";
import { materializar } from "../agregado/materializacao_do_plano.ts";
import { Id, type Instante, palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { type ContextoDemanda, mudarTicket } from "./transicoes_demanda.ts";
import { tentativasDoTicket } from "../tentativa.ts";

const RodadaRef = { demanda_id: DemandaId, rodada_id: Id };

/** O estado da rodada que a definição de uma Etapa declara (aonde ela leva). */
const estadoDaRodada = (declarado: string | undefined): EstadoRodada => EstadoRodada.parse(declarado);
const TicketRef = { ...RodadaRef, ticket_id: Id };

const EntradaConclusao = z.strictObject(RodadaRef);
const EntradaConferencia = z.strictObject({
  ...TicketRef,
  documentacao_entregue: z.boolean(),
  conflito: z.boolean(),
  check_falho: z.boolean(),
  comentario_aberto: z.boolean(),
  correcoes: z.array(z.unknown()).optional(),
});

const EntradaCorrecoesSessao = z.strictObject({ ...TicketRef, correcoes: z.array(z.unknown()) });
const EntradaRespostaReprovada = z.strictObject({ ...RodadaRef, descricao: z.string() });

/** A rodada citada no estado `estado`, o que exige a demanda em `em_execucao`. */
export function rodadaNoEstado(
  ag: AgregadoDemanda,
  ref: { demanda_id: string; rodada_id: number },
  estado: EstadoRodada,
) {
  const { demanda } = ag;
  if (ref.demanda_id !== demanda.id) {
    throw new ErroDeRegra(
      `a referência é da demanda ${ref.demanda_id}, não da ${demanda.id}`,
      "use o demanda_id certo",
    );
  }
  CICLO_DA_DEMANDA.exigir(demanda, "em_execucao");
  const rodada = existe(
    ag.rodadas.find((r) => r.rodada_id === ref.rodada_id),
    `a rodada ${String(ref.rodada_id)} não existe na demanda ${demanda.id}`,
    "use uma rodada da demanda",
  );
  CICLO_DA_RODADA.exigir(rodada, estado);
  return rodada;
}

/** O ticket atual da etapa na rodada (o de maior ID), que precisa ser o citado e estar aberto ou em execução. */
function ticketAtual(ag: AgregadoDemanda, rodada: RodadaDemanda, etapa: EtapaTicket, ticket_id: number): TicketDemanda {
  const atual = ticketAtualDaEtapa(ag, etapa, rodada.rodada_id);
  if (atual?.ticket_id !== ticket_id) {
    throw new ErroDeRegra(
      `o ticket ${String(ticket_id)} não é o ${etapa} atual da rodada ${String(rodada.rodada_id)}`,
      "use o ticket atual da etapa",
    );
  }
  if (!CICLO_DO_TICKET.estaEmAndamento(atual.estado)) {
    throw new ErroDeRegra(`o ticket ${String(ticket_id)} está ${atual.estado}`, "só ticket aberto ou em execução age");
  }
  return atual;
}

/** O ticket atual da etapa na rodada, aberto ou em execução, sem que se cite o ID dele. */
export function ticketAtivoDaEtapa(ag: AgregadoDemanda, rodada: RodadaDemanda, etapa: EtapaTicket): TicketDemanda {
  const atual = existe(
    ticketAtualDaEtapa(ag, etapa, rodada.rodada_id),
    `a rodada ${String(rodada.rodada_id)} não tem ticket ${etapa}`,
    "confira o estado da rodada",
  );
  return ticketAtual(ag, rodada, etapa, atual.ticket_id);
}

export const rodadasComEstadoMudado = (
  ag: AgregadoDemanda,
  alvo: Pick<TicketDemanda, "rodada_id">,
  para: EstadoRodada,
  agora: Instante,
): RodadaDemanda[] =>
  ag.rodadas.map((r) => (r.rodada_id === alvo.rodada_id ? CICLO_DA_RODADA.mudar(r, para, agora) : r));

/** Os tickets e as Tentativas do agregado com `alvo` concluído. */
const comTicketConcluido = (
  ag: AgregadoDemanda,
  alvo: TicketDemanda,
  agora: Instante,
): Pick<AgregadoDemanda, "tickets" | "tentativas"> => {
  const { tickets, tentativas } = mudarTicket(ag, alvo, "concluido", agora);
  return { tickets, tentativas };
};

/**
 * CA-1: todas as implementações `concluido` (processo encerrado não conta) levam a rodada à Etapa seguinte da ordem, com
 * um ticket novo dela.
 */
export function concluirImplementacoesRodada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "concluir as implementações da rodada", "fabriquinha");
  const e = EntradaConclusao.parse(entrada);
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(PRIMEIRA_ETAPA_DA_RODADA));
  const impl = ag.tickets.filter((t) => t.rodada_id === rodada.rodada_id && t.etapa === PRIMEIRA_ETAPA_DA_RODADA);
  if (impl.length === 0) {
    throw new ErroDeRegra(
      `a rodada ${String(rodada.rodada_id)} não tem ticket de ${PRIMEIRA_ETAPA_DA_RODADA}`,
      "não há o que concluir",
    );
  }
  const pendente = impl.find((t) => t.estado !== "concluido");
  if (pendente) {
    throw new ErroDeRegra(
      `o ticket ${String(pendente.ticket_id)} está ${pendente.estado}`,
      "todas as implementações da rodada precisam estar concluído",
    );
  }
  const revisao = etapaSeguinte(rodada.estado);
  return {
    ...ag,
    tickets: [
      ...ag.tickets,
      criarTicket(ag, { etapa: revisao, rodada: rodada.rodada_id, criado_por: FABRIQUINHA, agora: ctx.agora }),
    ],
    rodadas: rodadasComEstadoMudado(ag, rodada, estadoDaRodadaNaEtapa(revisao), ctx.agora),
  };
}

/** A partir desta reprovação na rodada, o Auditor decide: os corretivos não nascem e o ticket de revisão falha. */
export const REPROVACOES_ATE_O_AUDITOR = 3;
/** @testes o teste confere que o motivo da falha começa pelo prefixo; a produção o usa só dentro do módulo */
export const PREFIXO_TERCEIRA_REPROVACAO = "terceira reprovação da rodada: exige o Auditor";

const LIMITE_PALAVRAS_DO_MOTIVO_FALHA = 1000;
const PALAVRAS_DO_AVISO_DE_OMITIDAS = 6;

/** Prefixo e reprovação mais recente sempre ficam; as mais antigas entram enquanto couberem e o resto vira um aviso. */
export function montarMotivoFalhaDaTerceiraReprovacao(motivosDaMaisRecenteParaAMaisAntiga: string[]): string {
  let palavrasRestantes =
    LIMITE_PALAVRAS_DO_MOTIVO_FALHA - palavras(PREFIXO_TERCEIRA_REPROVACAO) - PALAVRAS_DO_AVISO_DE_OMITIDAS;
  const linhasMantidas: string[] = [];
  for (const motivo of motivosDaMaisRecenteParaAMaisAntiga) {
    const linha = `- ${motivo}`;
    const palavrasDaLinha = palavras(linha);
    if (linhasMantidas.length > 0 && palavrasDaLinha > palavrasRestantes) break;
    const linhaCortada = linha.replace(new RegExp(`^((?:\\s*\\S+){0,${String(palavrasRestantes)}}).*$`, "s"), "$1");
    linhasMantidas.push(linhaCortada);
    palavrasRestantes -= palavrasDaLinha;
  }
  const omitidas = motivosDaMaisRecenteParaAMaisAntiga.length - linhasMantidas.length;
  const aviso = omitidas > 0 ? [`- (${String(omitidas)} reprovações anteriores omitidas)`] : [];
  return [PREFIXO_TERCEIRA_REPROVACAO, ...aviso, ...linhasMantidas.reverse()].join("\n");
}

/**
 * CA-4 e CA-5: a Fabriquinha confere o PR depois da documentação, com fatos explícitos. Com conflito, check falho ou
 * comentário aberto exige correções, conclui a etapa técnica e devolve a rodada sem decisão humana (o `devolvePara` da Etapa que publica o PR);
 * sem problema, vai ao estado de espera do Gate dela, e o ticket dela segue como âncora do gate.
 */
export function conferirPullRequestRodada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "conferir o PR da rodada", "fabriquinha");
  const e = EntradaConferencia.parse(entrada);
  const publicacao = CATALOGO_DE_ETAPAS[etapaDoPapel("publica_o_pr_da_rodada")];
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(publicacao.nome));
  const ticket = ticketAtual(ag, rodada, publicacao.nome, e.ticket_id);
  if (!e.documentacao_entregue) {
    throw new ErroDeRegra("a documentação ainda não foi entregue", "confira o PR só depois da entrega");
  }
  if (!e.conflito && !e.check_falho && !e.comentario_aberto) {
    if (e.correcoes !== undefined) {
      throw new ErroDeRegra(
        "o PR sem conflito, check falho nem comentário aberto não leva correções",
        "omita as correções",
      );
    }
    const espera = existe(publicacao.gate, `a etapa ${publicacao.nome} não declara gate`, "declare o gate do PR").nome;
    return { ...ag, rodadas: rodadasComEstadoMudado(ag, rodada, estadoDaRodada(espera), ctx.agora) };
  }
  return devolvidaComCorrecoes(ag, ticket, ator, e.correcoes ?? [], ctx);
}

/** Conclui o ticket que publica o PR e volta a rodada dele com as correções da conferência. */
function devolvidaComCorrecoes(
  ag: AgregadoDemanda,
  encerramento: TicketDemanda & { rodada_id?: number },
  ator: Ator,
  correcoes: unknown[],
  ctx: ContextoDemanda,
): AgregadoDemanda {
  const publicacao = CATALOGO_DE_ETAPAS[etapaDoPapel("publica_o_pr_da_rodada")];
  const base = materializar(
    ag,
    correcaoDosTicketsDaRodada("conferencia_do_pr", ator, Number(encerramento.rodada_id), correcoes),
    ctx,
  );
  return {
    ...base,
    ...comTicketConcluido(base, encerramento, ctx.agora),
    rodadas: rodadasComEstadoMudado(base, encerramento, estadoDaRodada(publicacao.devolvePara), ctx.agora),
  };
}

/**
 * I-443 CA-5: o Auditor reprova a resposta proposta a um comentário do PR da rodada, que volta a `implementar` com a
 * descrição dele como correção; o ticket do encerramento, mesmo falho, é concluído.
 */
export function reprovarRespostaNaRodada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "reprovar a resposta a um comentário do PR da rodada", "auditor");
  const e = EntradaRespostaReprovada.parse(entrada);
  const publicacao = CATALOGO_DE_ETAPAS[etapaDoPapel("publica_o_pr_da_rodada")];
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(publicacao.nome));
  const encerramento = existe(
    ticketAtualDaEtapa(ag, publicacao.nome, rodada.rodada_id),
    `a rodada ${String(rodada.rodada_id)} não tem ticket ${publicacao.nome}`,
    "confira o estado da rodada",
  );
  if (encerramento.estado === "em_execucao") {
    throw new ErroDeRegra("o encerramento da rodada está em execução", "espere a execução terminar e tente de novo");
  }
  const reaberto = encerramento.estado === "falhou" ? mudarTicket(ag, encerramento, "aberto", ctx.agora) : ag;
  const correcao = {
    demanda_id: e.demanda_id,
    ticket_id: 1,
    rodada_id: e.rodada_id,
    titulo: `Corrigir a resposta reprovada no PR da ${Endereco.daRodada(e.demanda_id, e.rodada_id).toString()}`,
    descricao: e.descricao,
    arquivos_previstos: [],
  };
  return devolvidaComCorrecoes(reaberto, encerramento, ator, [correcao], ctx);
}

/**
 * Resposta proposta a um comentário do PR da rodada sem o aval do Auditor: devolve o ticket do encerramento a `aberto`,
 * com a Tentativa em `sucesso`, que distingue a espera da falha a conferir de novo.
 */
export function aguardarAvalDoAuditorNaRodada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "aguardar o aval do Auditor", "fabriquinha");
  const e = z.strictObject(TicketRef).parse(entrada);
  const publicacao = CATALOGO_DE_ETAPAS[etapaDoPapel("publica_o_pr_da_rodada")];
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(publicacao.nome));
  const alvo = ticketAtual(ag, rodada, publicacao.nome, e.ticket_id);
  const jaEncerrada = tentativasDoTicket(ag.tentativas, e.ticket_id).at(-1)?.resultado?.tipo === "sucesso";
  return mudarTicket(ag, alvo, "aberto", ctx.agora, {}, jaEncerrada ? undefined : { tipo: "sucesso" });
}

/** Correções novas da sessão (Auditor ou agente do ticket da sessão): ficam abertas, sem executar nem mudar de estado. */
export function registrarCorrecoesSessao(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  const e = EntradaCorrecoesSessao.parse(entrada);
  const etapaDeAjustes = etapaDoPapel("ajusta_o_pr_reprovado");
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(etapaDeAjustes));
  ticketAtual(ag, rodada, etapaDeAjustes, e.ticket_id);
  if (ator.tipo !== "agente" && ator.tipo !== "auditor") {
    throw new ErroDeEscopo("só o Auditor ou o agente da sessão registram correções", "peça ao Auditor pelo web");
  }
  return materializar(ag, correcaoDosTicketsDaRodada(etapaDeAjustes, ator, e.rodada_id, e.correcoes), ctx);
}

/**
 * CA-8 e CA-9: só o Auditor, com ticket do Plano aberto criado depois da sessão e nenhum em execução; a rodada vai aonde
 * a sessão leva (`seguePara`).
 */
export function concluirSessaoRodada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "concluir a sessão da rodada", "auditor");
  const e = z.strictObject(TicketRef).parse(entrada);
  const ajustes = CATALOGO_DE_ETAPAS[etapaDoPapel("ajusta_o_pr_reprovado")];
  const rodada = rodadaNoEstado(ag, e, estadoDaRodadaNaEtapa(ajustes.nome));
  const sessao = ticketAtual(ag, rodada, ajustes.nome, e.ticket_id);
  const impl = ag.tickets.filter((t) => t.rodada_id === rodada.rodada_id && t.etapa === PRIMEIRA_ETAPA_DA_RODADA);
  if (impl.some((t) => t.estado === "em_execucao")) {
    throw new ErroDeRegra("há implementação em execução na rodada", "espere ou encerre a execução antes de concluir");
  }
  if (!impl.some((t) => t.estado === "aberto" && t.ticket_id > sessao.ticket_id)) {
    throw new ErroDeRegra(
      "a sessão não registrou trabalho corretivo novo",
      "registre ao menos uma correção na sessão antes de concluí-la",
    );
  }
  return {
    ...ag,
    ...comTicketConcluido(ag, sessao, ctx.agora),
    rodadas: rodadasComEstadoMudado(ag, rodada, estadoDaRodada(ajustes.seguePara), ctx.agora),
  };
}
