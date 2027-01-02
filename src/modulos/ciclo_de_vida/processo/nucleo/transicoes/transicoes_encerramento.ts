import { z } from "zod";
import {
  type Ator,
  CausaDeInfraestrutura,
  etapaDoPapel,
  exigirAtor,
  FABRIQUINHA,
  falhaQueExigeOAuditor,
  type ResultadoDaTentativa,
} from "../../../etapas/publico.ts";
import { branchDemanda } from "../../../../repositorio/publico.ts";
import { DemandaId } from "../../../../../shared/nucleo/demanda/demanda_id.ts";
import {
  AgregadoDemanda,
  ProblemaDaDemanda,
  type ResumoDaDemanda,
  prDaDemanda,
  type PullRequestDoEspaco,
  type TicketDemanda,
} from "../agregado/agregado_demanda.ts";
import { CICLO_DA_DEMANDA, CICLO_DO_TICKET, estadoDaDemandaNaEtapa } from "../ciclos/ciclos.ts";
import { ErroDeRegra, existe } from "../../../../../shared/nucleo/erros.ts";
import { criarTicket, ticketAtualDaEtapa } from "../item_de_trabalho.ts";
import type { ProgressoEncerramento } from "../progresso_do_encerramento.ts";
import { Motivo } from "../../../../../shared/nucleo/primitivos.ts";
import { type ContextoDemanda, exigirDemandaDaEntrada, mudarTicket } from "./transicoes_demanda.ts";

const Texto = z.string().trim().min(1);
const EntradaTentativa = z.strictObject({
  demanda_id: DemandaId,
  base: Texto,
  pr: z.strictObject({ numero: z.number().int().positive(), url: Texto }),
  sha: Texto,
});
const EntradaConflito = z.strictObject({ demanda_id: DemandaId });
const EntradaResolucao = z.strictObject({
  demanda_id: DemandaId,
  testes: z.boolean(),
  fitness: z.boolean(),
  sonar: z.boolean(),
  sha: Texto,
});

const EntradaFalha = z.strictObject({
  demanda_id: DemandaId,
  etapa: z.enum(["check_final", "integracao", "limpeza"]),
  motivo: Motivo,
  /** Presente quando a falha é de infraestrutura: a política retoma sozinha; ausente, ela pede o Auditor. */
  causa: CausaDeInfraestrutura.optional(),
  limpeza_pendente: z.array(Texto).default([]),
});
const EntradaIntegracao = z.strictObject({
  demanda_id: DemandaId,
  confirmada: z.boolean(),
  sha: Texto,
  limpeza_pendente: z.array(Texto),
});
const EntradaProblema = z.strictObject({
  demanda_id: DemandaId,
  passo: ProblemaDaDemanda.shape.passo,
  descricao: ProblemaDaDemanda.shape.descricao,
  checks_falhos: ProblemaDaDemanda.shape.checks_falhos,
  comentarios_abertos: ProblemaDaDemanda.shape.comentarios_abertos,
});
const EntradaSolicitacao = z.strictObject({ demanda_id: DemandaId });
const EntradaBaseAtualizada = z.strictObject({ demanda_id: DemandaId, sha: Texto });
const EntradaRetomada = z.strictObject({ demanda_id: DemandaId, limpeza_pendente: z.array(Texto) });
const EntradaConclusao = z.strictObject({ demanda_id: DemandaId, limpeza_pendente: z.array(Texto) });

/** O PR final é o PR do Espaço da demanda: troca o anterior e mantém os das rodadas. */
const comPrDaDemanda = (ag: AgregadoDemanda, pr: Omit<PullRequestDoEspaco, "rodada_id">): PullRequestDoEspaco[] => [
  ...ag.pull_requests.filter((p) => p.rodada_id !== undefined),
  pr,
];

function exigirEncerramento(ag: AgregadoDemanda) {
  const integradora = etapaDoPapel("integra_a_demanda");
  CICLO_DA_DEMANDA.exigir(ag.demanda, estadoDaDemandaNaEtapa(integradora));
  const atual = ticketAtualDaEtapa(ag, integradora);
  if (atual === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não tem ticket ${integradora}`, "volte à revisão integral");
  }
  return atual;
}

const resolverPendente = (ag: ResumoDaDemanda): TicketDemanda | undefined =>
  ag.tickets.find((t) => t.ticket_id === ag.encerramento?.conflito_pendente?.ticket_id);

const conflitoLiberado = (ag: ResumoDaDemanda): boolean =>
  ag.encerramento?.conflito_pendente === undefined || resolverPendente(ag)?.estado === "concluido";

/** Elegibilidade para a aplicação: o ticket da integração aberto e, havendo conflito, o da resolução concluído. */
export function podeTentarEncerramento(ag: ResumoDaDemanda): boolean {
  const integradora = etapaDoPapel("integra_a_demanda");
  if (ag.demanda.estado !== integradora || ticketAtualDaEtapa(ag, integradora)?.estado !== "aberto") return false;
  return conflitoLiberado(ag);
}

/**
 * CA-1 a CA-3 e CA-13: grava PR, branch, base (da entrada) e SHA; com progresso reaproveita o PR gravado e recusa
 * outro PR ou outra base. A tentativa aceita limpa o conflito pendente e a falha do check final.
 */
export function registrarTentativaEncerramento(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar a tentativa de encerramento", "fabriquinha");
  const e = EntradaTentativa.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  const atual = exigirEncerramento(ag);
  if (!CICLO_DO_TICKET.estaEmAndamento(atual.estado) || !conflitoLiberado(ag)) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} não está liberada para nova tentativa de encerramento`,
      "o Auditor reabre o ticket falho; o conflito só libera com o resolver_conflito concluído",
    );
  }
  const enc = ag.encerramento;
  const prAtual = prDaDemanda(ag);
  if (enc !== undefined && (enc.base !== e.base || (prAtual !== undefined && prAtual.numero !== e.pr.numero))) {
    throw new ErroDeRegra(
      `o encerramento da demanda ${ag.demanda.id} já guarda o PR ${String(prAtual?.numero)} e a base ${enc.base}`,
      "reaproveite o PR e a base gravados",
    );
  }
  const { conflito_pendente: _, aguardando_merge_humano: __, falha, ...resto } = enc ?? { limpeza_pendente: [] };
  return AgregadoDemanda.parse({
    ...ag,
    encerramento: {
      demanda_id: ag.demanda.id,
      branch: branchDemanda(ag.demanda.id),
      ...resto,
      base: e.base,
      sha_verificado: e.sha,
      ...(falha !== undefined && falha.etapa !== "check_final" && { falha }),
    },
    pull_requests: comPrDaDemanda(ag, {
      ...(prAtual ?? { ...e.pr, estado: "aberto" }),
      head: e.sha,
      atualizado_em: ctx.agora,
    }),
  });
}

/** CA-4: integração com conflito; cria `resolver_conflito` aberto e devolve `encerrar_demanda` a `aberto`. Repetir não cria outro. */
export function registrarConflitoEncerramento(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar o conflito do encerramento", "fabriquinha");
  exigirDemandaDaEntrada(ag, EntradaConflito.parse(entrada).demanda_id);
  const atual = exigirEncerramento(ag);
  const enc = ag.encerramento;
  if (enc === undefined || enc.integracao !== undefined) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} ${enc === undefined ? "não tem tentativa de encerramento" : "já integrou na base"}`,
      "conflito só existe numa tentativa ainda sem integração",
    );
  }
  if (enc.conflito_pendente !== undefined) return ag;
  if (!CICLO_DO_TICKET.estaEmAndamento(atual.estado)) {
    throw new ErroDeRegra(
      `o ticket ${String(atual.ticket_id)} está ${atual.estado}`,
      "registre o conflito em tentativa ativa",
    );
  }
  const { aguardando_merge_humano: _, ...semEspera } = enc;
  const resolver = criarTicket(ag, {
    etapa: etapaDoPapel("resolve_o_conflito_da_integracao"),
    criado_por: FABRIQUINHA,
    agora: ctx.agora,
  });
  const reaberto = mudarTicket(ag, atual, "aberto", ctx.agora);
  return AgregadoDemanda.parse({
    ...reaberto,
    tickets: [...reaberto.tickets, resolver],
    encerramento: { ...semEspera, conflito_pendente: { ticket_id: resolver.ticket_id } },
  });
}

/**
 * A base avançou sem conflito e a Fabriquinha a trouxe para a branch da demanda: tira a espera do merge humano e grava o
 * SHA do merge, devolvendo `encerrar_demanda` a `aberto` para o `check_final` esperar os checks do PR de novo.
 */
export function registrarBaseAtualizada(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar a base atualizada", "fabriquinha");
  const e = EntradaBaseAtualizada.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  const { atual, enc } = exigirTentativaAtiva(ag, "registrar a base atualizada");
  if (enc.integracao !== undefined || !enc.aguardando_merge_humano) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} não espera o merge humano do PR final`,
      "a base só se atualiza enquanto o PR final espera o merge",
    );
  }
  const { aguardando_merge_humano: _, ...semEspera } = enc;
  return AgregadoDemanda.parse({
    ...mudarTicket(ag, atual, "aberto", ctx.agora),
    encerramento: { ...semEspera, sha_verificado: e.sha },
    pull_requests: ag.pull_requests.map((p) =>
      p.rodada_id === undefined ? { ...p, head: e.sha, atualizado_em: ctx.agora } : p,
    ),
  });
}

/** CA-5: com testes, fitness e Sonar verificados, conclui o `resolver_conflito` e grava o novo SHA; sem decisão nem gate. */
export function concluirResolucaoConflito(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "concluir a resolução do conflito", "fabriquinha");
  const e = EntradaResolucao.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  exigirEncerramento(ag);
  const faltam = (["testes", "fitness", "sonar"] as const).filter((k) => !e[k]);
  if (faltam.length > 0) {
    throw new ErroDeRegra(`a resolução não foi verificada: ${faltam.join(", ")}`, "refaça a resolução até tudo passar");
  }
  const resolver = resolverPendente(ag);
  if (ag.encerramento === undefined || resolver === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não tem conflito pendente`, "registre o conflito antes");
  }
  if (resolver.estado === "concluido" && ag.encerramento.sha_verificado === e.sha) return ag;
  if (!CICLO_DO_TICKET.estaEmAndamento(resolver.estado)) {
    throw new ErroDeRegra(
      `o ticket ${String(resolver.ticket_id)} está ${resolver.estado}`,
      "só conclua resolução ativa",
    );
  }
  return AgregadoDemanda.parse({
    ...mudarTicket(ag, resolver, "concluido", ctx.agora),
    encerramento: { ...ag.encerramento, sha_verificado: e.sha },
    pull_requests: ag.pull_requests.map((p) =>
      p.rodada_id === undefined ? { ...p, head: e.sha, atualizado_em: ctx.agora } : p,
    ),
  });
}

/** Progresso gravado (a base e a branch só nascem na tentativa) com o ticket `encerrar_demanda` em tentativa ativa. */
function exigirTentativaAtiva(ag: AgregadoDemanda, acao: string) {
  const atual = exigirEncerramento(ag);
  if (ag.encerramento === undefined || !CICLO_DO_TICKET.estaEmAndamento(atual.estado)) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} não tem tentativa de encerramento ativa para ${acao}`,
      "registre a tentativa antes; o Auditor reabre o ticket falho",
    );
  }
  return { atual, enc: ag.encerramento };
}

/**
 * CA-6, CA-9, CA-11 e CA-13: registra a falha da etapa e falha `encerrar_demanda`. O que já foi feito fica (PR, SHA,
 * integração); a limpeza grava as pendências. A mesma falha repetida devolve o agregado igual.
 */
export function registrarFalhaEncerramento(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar a falha do encerramento", "fabriquinha");
  const e = EntradaFalha.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  const falha = { etapa: e.etapa, motivo: e.motivo };
  const anterior = ag.encerramento;
  const repetida =
    exigirEncerramento(ag).estado === "falhou" &&
    anterior?.falha?.etapa === falha.etapa &&
    anterior.falha.motivo === falha.motivo &&
    (e.etapa !== "limpeza" || anterior.limpeza_pendente.join("\n") === e.limpeza_pendente.join("\n"));
  if (repetida) return ag;
  const { atual, enc } = exigirTentativaAtiva(ag, "registrar a falha do encerramento");
  const integrada = enc.integracao !== undefined;
  if (
    e.etapa === "limpeza" ? !integrada || e.limpeza_pendente.length === 0 : integrada || e.limpeza_pendente.length > 0
  ) {
    throw new ErroDeRegra(
      `a falha de ${e.etapa} não cabe no progresso da demanda ${ag.demanda.id}`,
      e.etapa === "limpeza" ? "limpeza falha só após a integração, com pendências" : "a integração já foi confirmada",
    );
  }
  if (e.etapa === "limpeza" && !e.limpeza_pendente.every((p) => enc.limpeza_pendente.includes(p))) {
    throw new ErroDeRegra(
      `a limpeza pendente da demanda ${ag.demanda.id} é ${enc.limpeza_pendente.join(", ")}`,
      "informe só pendências que ainda restam",
    );
  }
  if (e.etapa === "integracao" && prDaDemanda(ag) === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não tem PR final`, "registre a tentativa antes");
  }
  return AgregadoDemanda.parse({
    ...mudarTicket(
      ag,
      atual,
      "falhou",
      ctx.agora,
      {},
      e.causa === undefined
        ? falhaQueExigeOAuditor(e.motivo)
        : { tipo: "falha_infraestrutura", causa: e.causa, motivo: e.motivo },
    ),
    encerramento: { ...enc, falha, ...(e.etapa === "limpeza" && { limpeza_pendente: e.limpeza_pendente }) },
  });
}

const semEsperaConflitoNemFalha = ({
  aguardando_merge_humano: _,
  conflito_pendente: __,
  falha: ___,
  ...mantido
}: ProgressoEncerramento): ProgressoEncerramento => mantido;

export const LIMITE_DE_REABERTURAS_AUTOMATICAS = 2;

export type TipoDeReabertura = "check" | "comentario";

function problemaContaNoTipo(problema: ProblemaDaDemanda, tipo: TipoDeReabertura): boolean {
  const { checks_falhos, comentarios_abertos } = problema;
  if (checks_falhos === undefined && comentarios_abertos === undefined) return true;
  return tipo === "check" ? (checks_falhos?.length ?? 0) > 0 : (comentarios_abertos ?? 0) > 0;
}

/**
 * As reaberturas automáticas do tipo desde o último problema do Auditor ou da ferramenta externa, que interrompe a conta;
 * um tipo não interrompe o outro. O problema sem `checks_falhos` nem `comentarios_abertos` conta nos dois.
 */
export const reaberturasAutomaticasSeguidas = (
  ag: Pick<AgregadoDemanda, "problemas">,
  tipo: TipoDeReabertura,
): number =>
  ag.problemas
    .slice(ag.problemas.findLastIndex((p) => p.origem !== "fabriquinha") + 1)
    .filter((p) => problemaContaNoTipo(p, tipo)).length;

type EntradaDoProblema = z.infer<typeof EntradaProblema>;

/** Devolve a demanda a `revisar_demanda` com um ticket novo, que traz a descrição do problema, e grava o problema. */
function abrirRevisaoDoProblema(
  ag: AgregadoDemanda,
  e: EntradaDoProblema,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  const etapaDaRevisao = etapaDoPapel("revisa_a_demanda");
  const { demanda_id: _, ...camposDaEntrada } = e;
  const revisao = {
    ...criarTicket(ag, { etapa: etapaDaRevisao, criado_por: FABRIQUINHA, agora: ctx.agora }),
    titulo: "Revisar o problema do encerramento",
    descricao: e.descricao,
  };
  return AgregadoDemanda.parse({
    ...ag,
    demanda: CICLO_DA_DEMANDA.mudar(ag.demanda, estadoDaDemandaNaEtapa(etapaDaRevisao), ctx.agora),
    tickets: [...ag.tickets, revisao],
    problemas: [
      ...ag.problemas,
      {
        demanda_id: ag.demanda.id,
        numero: ag.problemas.length + 1,
        origem: ProblemaDaDemanda.shape.origem.parse(ator.tipo),
        ...camposDaEntrada,
        registrado_em: ctx.agora,
        ticket_id: revisao.ticket_id,
      },
    ],
  });
}

/**
 * A demanda concluída guarda o encerramento integrado (base, PR final e SHA do merge) em `encerramentos_anteriores`,
 * zera o encerramento e o PR final atual e esquece a partida: a branch nova parte da base, que já tem o merge.
 */
function guardarEncerramentoConcluido(ag: AgregadoDemanda): AgregadoDemanda {
  const { encerramento } = ag;
  if (encerramento?.integracao === undefined) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} concluída não guarda o encerramento integrado`,
      "só a demanda concluída pelo encerramento reabre",
    );
  }
  const prFinal = existe(prDaDemanda(ag), `a demanda ${ag.demanda.id} não tem PR final`, "confira o encerramento");
  const { partida: _, ...demandaSemPartida } = ag.demanda;
  return {
    ...ag,
    demanda: demandaSemPartida,
    encerramento: undefined,
    pull_requests: ag.pull_requests.filter((p) => p.rodada_id !== undefined),
    encerramentos_anteriores: [
      ...ag.encerramentos_anteriores,
      {
        demanda_id: ag.demanda.id,
        numero: ag.encerramentos_anteriores.length + 1,
        base: encerramento.base,
        integracao: encerramento.integracao,
        pr: prFinal,
      },
    ],
  };
}

/**
 * Um problema registrado com a demanda em `encerrar_demanda` e o PR final ainda sem integrar cancela o `encerrar_demanda`
 * atual (e o `resolver_conflito` que restar), tira a espera do merge e a falha, mantém a base, a branch e o PR final e
 * devolve a demanda a `revisar_demanda`. Com a demanda `concluída`, só o Auditor e a ferramenta externa o registram, e o
 * encerramento integrado vira um encerramento anterior. Em `arquivada` e `cancelada` recusa.
 */
export function registrarProblemaNoEncerramento(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar um problema no encerramento", "fabriquinha", "auditor", "externo");
  const e = EntradaProblema.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  if (ag.demanda.estado === "concluida") {
    exigirAtor(ator, "registrar um problema na demanda concluída", "auditor", "externo");
    return abrirRevisaoDoProblema(guardarEncerramentoConcluido(ag), e, ator, ctx);
  }
  if (ag.demanda.estado !== etapaDoPapel("integra_a_demanda")) {
    throw new ErroDeRegra(
      "o problema só se registra com a demanda em encerramento ou concluída",
      `a demanda ${ag.demanda.id} está em ${ag.demanda.estado}`,
    );
  }
  if (ag.encerramento?.integracao !== undefined) {
    throw new ErroDeRegra("o PR final já foi integrado", "reabrir uma demanda integrada é outra demanda");
  }
  const encerrar = exigirEncerramento(ag);
  const interrompida: ResultadoDaTentativa = {
    tipo: "interrompida",
    por: FABRIQUINHA,
    motivo: "problema registrado no encerramento",
  };
  const semEncerrar = mudarTicket(
    ag,
    encerrar,
    "cancelado",
    ctx.agora,
    {},
    encerrar.estado === "em_execucao" ? interrompida : undefined,
  );
  const resolver = resolverPendente(ag);
  const semResolver =
    resolver === undefined || CICLO_DO_TICKET.ehTerminal(resolver.estado)
      ? semEncerrar
      : mudarTicket(semEncerrar, resolver, "cancelado", ctx.agora);
  return abrirRevisaoDoProblema(
    { ...semResolver, encerramento: ag.encerramento && semEsperaConflitoNemFalha(ag.encerramento) },
    e,
    ator,
    ctx,
  );
}

/**
 * CA-10: o PR final passou nas verificações; marca a espera pelo merge humano na plataforma e devolve
 * `encerrar_demanda` a `aberto`, para o agendador reler o PR a cada ciclo. Repetir só devolve o ticket a `aberto`.
 * Com integração confirmada recusa e deixa só a limpeza pendente.
 */
export function solicitarIntegracao(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "solicitar a integração", "fabriquinha");
  exigirDemandaDaEntrada(ag, EntradaSolicitacao.parse(entrada).demanda_id);
  const { atual, enc } = exigirTentativaAtiva(ag, "solicitar a integração");
  if (enc.integracao !== undefined) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} já integrou na base (${enc.integracao.sha})`,
      `não integre de novo; falta só a limpeza: ${enc.limpeza_pendente.join(", ") || "nada"}`,
    );
  }
  if (prDaDemanda(ag) === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não tem PR final`, "registre a tentativa antes de integrar");
  }
  if (enc.aguardando_merge_humano && atual.estado === "aberto") return ag;
  const { falha, ...resto } = enc;
  return AgregadoDemanda.parse({
    ...mudarTicket(ag, atual, "aberto", ctx.agora),
    encerramento: {
      ...resto,
      aguardando_merge_humano: true,
      ...(falha !== undefined && falha.etapa !== "integracao" && { falha }),
    },
  });
}

/**
 * Resposta proposta a um comentário do PR final sem o aval do Auditor: devolve `encerrar_demanda` a `aberto`, para o
 * `check_final` conferir de novo no próximo ciclo, sem registrar problema nem contar reabertura.
 */
export function aguardarAvalDoAuditor(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "aguardar o aval do Auditor", "fabriquinha");
  exigirDemandaDaEntrada(ag, EntradaSolicitacao.parse(entrada).demanda_id);
  const { atual, enc } = exigirTentativaAtiva(ag, "aguardar o aval do Auditor");
  if (enc.integracao !== undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} já integrou na base`, "não há aval a esperar");
  }
  return AgregadoDemanda.parse(mudarTicket(ag, atual, "aberto", ctx.agora));
}

/**
 * CA-7, CA-8 e CA-13: só a confirmação externa com o SHA marca a integração como feita; grava as pendências de limpeza e
 * limpa a falha de integração. Repetir a mesma confirmação devolve igual; outro SHA recusa.
 */
export function registrarIntegracao(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "registrar a integração", "fabriquinha");
  const e = EntradaIntegracao.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  if (!e.confirmada) {
    throw new ErroDeRegra("a integração não foi confirmada fora do domínio", "só registre a integração confirmada");
  }
  const ja = ag.encerramento?.integracao;
  if (ja !== undefined) {
    exigirEncerramento(ag);
    if (ja.sha === e.sha) return ag;
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} já integrou com o SHA ${ja.sha}`,
      "não registre outra integração",
    );
  }
  const { enc } = exigirTentativaAtiva(ag, "registrar a integração");
  const prFinal = prDaDemanda(ag);
  if (prFinal === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não tem PR final`, "registre a tentativa antes de integrar");
  }
  const { falha, aguardando_merge_humano: _, ...resto } = enc;
  return AgregadoDemanda.parse({
    ...ag,
    encerramento: {
      ...resto,
      integracao: { sha: e.sha },
      limpeza_pendente: e.limpeza_pendente,
      ...(falha !== undefined && falha.etapa !== "integracao" && { falha }),
    },
    pull_requests: comPrDaDemanda(ag, { ...prFinal, estado: "integrado", atualizado_em: ctx.agora }),
  });
}

/**
 * I-435: a demanda reaberta que não mudou código não tem o que publicar. O último encerramento anterior volta a ser o
 * atual, já integrado, e só falta a limpeza.
 */
export function retomarEncerramentoAnterior(ag: AgregadoDemanda, entrada: unknown, ator: Ator): AgregadoDemanda {
  exigirAtor(ator, "retomar o encerramento anterior", "fabriquinha");
  const e = EntradaRetomada.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  const atual = exigirEncerramento(ag);
  const anterior = ag.encerramentos_anteriores.at(-1);
  if (!CICLO_DO_TICKET.estaEmAndamento(atual.estado) || ag.encerramento !== undefined || anterior === undefined) {
    throw new ErroDeRegra(
      `a demanda ${ag.demanda.id} não tem encerramento anterior a retomar`,
      "só a demanda reaberta que ainda não publicou outro PR final o retoma",
    );
  }
  return AgregadoDemanda.parse({
    ...ag,
    encerramento: {
      demanda_id: ag.demanda.id,
      branch: branchDemanda(ag.demanda.id),
      base: anterior.base,
      integracao: anterior.integracao,
      limpeza_pendente: e.limpeza_pendente,
    },
    pull_requests: comPrDaDemanda(ag, anterior.pr),
    encerramentos_anteriores: ag.encerramentos_anteriores.slice(0, -1),
  });
}

/** CA-12 e CA-13: integração e limpeza confirmadas; a demanda fica `concluida` e o histórico não muda. */
export function concluirEncerramento(
  ag: AgregadoDemanda,
  entrada: unknown,
  ator: Ator,
  ctx: ContextoDemanda,
): AgregadoDemanda {
  exigirAtor(ator, "concluir o encerramento", "fabriquinha");
  const e = EntradaConclusao.parse(entrada);
  exigirDemandaDaEntrada(ag, e.demanda_id);
  if (ag.demanda.estado === "concluida" && ag.encerramento?.integracao !== undefined) return ag;
  const { atual, enc } = exigirTentativaAtiva(ag, "concluir o encerramento");
  if (enc.integracao === undefined) {
    throw new ErroDeRegra(`a demanda ${ag.demanda.id} não integrou na base`, "conclua só após a integração");
  }
  if (e.limpeza_pendente.length > 0) {
    throw new ErroDeRegra(
      `ainda há limpeza pendente: ${e.limpeza_pendente.join(", ")}`,
      "conclua só com a limpeza feita",
    );
  }
  const { falha: _, ...resto } = enc;
  const concluido = mudarTicket(ag, atual, "concluido", ctx.agora);
  return AgregadoDemanda.parse({
    ...concluido,
    demanda: CICLO_DA_DEMANDA.mudar(concluido.demanda, "concluida", ctx.agora),
    encerramento: { ...resto, limpeza_pendente: [] },
  });
}
