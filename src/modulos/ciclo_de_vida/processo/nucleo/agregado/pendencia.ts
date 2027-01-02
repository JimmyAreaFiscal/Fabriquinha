import type { ResumoDaDemanda, PullRequestDoEspaco } from "./agregado_demanda.ts";
import { ticketAtualDaEtapa } from "../item_de_trabalho.ts";
import {
  CATALOGO_DE_ETAPAS,
  Endereco,
  type EtapaTicket,
  etapaDoPapel,
  type FaseDaEtapa,
} from "../../../etapas/publico.ts";
import type { Instante } from "../../../../../shared/nucleo/primitivos.ts";
import { relogioDoSistema } from "../../../../../shared/nucleo/relogio.ts";
import {
  type CondicaoDeRetomada,
  motivoDaFalhaDoTicket,
  type RetomadaPrevista,
  tentativasDoTicket,
} from "../tentativa.ts";
import { exigirSemPendencias } from "../transicoes/transicoes_demanda.ts";

/** Por que o Auditor é esperado. */
/** @testes o teste confere o tipo de cada Pendência; a produção o usa pelo `Pendencia` */
export type TipoPendencia =
  | "gate_humano"
  | "item_bloqueado"
  | "retomada_automatica"
  | "dialogo_do_agente"
  | "revisao_parada"
  | "acao_externa"
  | "resposta_a_comentario"
  | "despacho_parado";

/** O que o Auditor faz para resolver a Pendência. */
/** @testes o teste confere a ação de cada Pendência; a produção a usa pelo `Pendencia` */
export type AcaoEsperada =
  "decidir_gate" | "reabrir_com_instrucao" | "responder" | "integrar_na_plataforma" | "executar";

/** Em que fase da demanda a Pendência está: o Auditor prioriza por ela. */
/** @testes o teste confere a fase de cada Pendência; a produção a usa pelo `Pendencia` */
export type FasePendencia = FaseDaEtapa;

/** A fase do ticket, pela Etapa dele. */
export const faseDaEtapa = (etapa: EtapaTicket): FasePendencia => CATALOGO_DE_ETAPAS[etapa].fase;

/**
 * `motivo` é o texto pronto para exibição; `desde` é quando a espera começou; `volta_em` ou `condicao` dizem quando o
 * ticket da `retomada_automatica` volta.
 */
/** @testes o teste confere o valor devolvido por `pendenciasDaDemanda` */
export interface Pendencia {
  tipo: TipoPendencia;
  item: Endereco;
  motivo: string;
  acao_esperada: AcaoEsperada;
  fase: FasePendencia;
  desde: Instante;
  volta_em?: Instante;
  condicao?: CondicaoDeRetomada;
}

/**
 * A sessão interativa viva que espera o Auditor: a pergunta do diálogo, quando o processo tem uma, ou a conversa; `desde` é
 * a hora da pergunta (ou da parada, na conversa).
 */
/** @testes o teste monta o trabalho vivo que a produção lê do condutor */
export interface TrabalhoVivo {
  ticket: Endereco;
  pergunta?: string;
  desde: Instante;
}

/** O agendador abre a revisão integral a cada minuto; parada além disso, a demanda precisa do Auditor. */
const TOLERANCIA_REVISAO_PARADA_MS = 2 * 60_000;

/**
 * Todas as rodadas concluídas, nada aberto, rodando ou falho, e a revisão integral não abriu na tolerância: a recusa que
 * o agendador só deixa no log do serviço. O motivo é a regra da revisão aplicada ao agregado em memória, sem abri-la.
 */
/** @testes o teste exercita direto; a produção a usa só dentro do módulo */
export function motivoDaRevisaoParada(
  ag: ResumoDaDemanda,
  agora: Instante,
): { motivo: string; desde: Instante } | undefined {
  const { estado, estado_alterado_em } = ag.demanda;
  const prontaParaRevisao =
    estado === "em_execucao" &&
    ag.rodadas.length > 0 &&
    ag.rodadas.every((r) => r.estado === "concluida") &&
    !ag.tickets.some((t) => ["aberto", "em_execucao", "falhou"].includes(t.estado));
  if (!prontaParaRevisao) return undefined;
  const desde = ag.tickets.reduce(
    (ultimo, t) => (t.estado_alterado_em > ultimo ? t.estado_alterado_em : ultimo),
    estado_alterado_em,
  );
  if (Date.parse(agora) - Date.parse(desde) < TOLERANCIA_REVISAO_PARADA_MS) return undefined;
  try {
    exigirSemPendencias(ag);
    return {
      motivo: "A revisão integral não começou; veja o log do serviço (journalctl --user -u fabriquinha)",
      desde,
    };
  } catch (recusa) {
    return { motivo: `A revisão integral foi rejeitada: ${(recusa as Error).message}`, desde };
  }
}

/**
 * O que o estado do desenvolvimento da demanda tem parado esperando o Auditor, na ordem: gates e sessão de ajustes (estado
 * da demanda, depois das rodadas), merge final, itens bloqueados, diálogos vivos e revisão parada. O despacho parado vem
 * depois, pelo Despacho; quem junta as demandas ordena por `desde`.
 */
export function pendenciasDoProcesso(
  ag: ResumoDaDemanda,
  vivos: readonly TrabalhoVivo[],
  prs: readonly PullRequestDoEspaco[],
  agora: Instante = relogioDoSistema.agora(),
  retomadas: ReadonlyMap<number, RetomadaPrevista> = new Map(),
): Pendencia[] {
  const { id: demandaId, estado, estado_alterado_em } = ag.demanda;
  const daDemanda = Endereco.daDemanda(demandaId);
  const vivosDaDemanda = vivos.filter((v) => v.ticket.demanda_id === demandaId);
  const pendencias: Pendencia[] = [];
  if (estado === "gate_demanda") {
    pendencias.push({
      tipo: "gate_humano",
      item: daDemanda,
      motivo: "Aprovação da demanda aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "demanda",
      desde: estado_alterado_em,
    });
  }
  if (estado === "gate_planejamento") {
    pendencias.push({
      tipo: "gate_humano",
      item: daDemanda,
      motivo: "Aprovação do planejamento aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "planejamento",
      desde: estado_alterado_em,
    });
  }
  for (const r of ag.rodadas) {
    const item = Endereco.daRodada(demandaId, r.rodada_id);
    if (r.estado === "gate_pr") {
      const pr = prs.find((p) => p.rodada_id === r.rodada_id);
      pendencias.push({
        tipo: "gate_humano",
        item,
        motivo: `${pr ? `PR #${String(pr.numero)}` : "PR"} da rodada aguarda decisão`,
        acao_esperada: "decidir_gate",
        fase: "desenvolvimento",
        desde: r.estado_alterado_em,
      });
    }
    const etapaDeAjustes = etapaDoPapel("ajusta_o_pr_reprovado");
    if (r.estado === etapaDeAjustes) {
      const ticketDeAjustes = ticketAtualDaEtapa(ag, etapaDeAjustes, r.rodada_id);
      const jaVivo = vivosDaDemanda.some((v) => v.ticket.ticket_id === ticketDeAjustes?.ticket_id);
      if (!jaVivo) {
        pendencias.push({
          tipo: "dialogo_do_agente",
          item,
          motivo: "A sessão de ajustes do resultado aguarda o Auditor",
          acao_esperada: "responder",
          fase: faseDaEtapa(etapaDeAjustes),
          desde: r.estado_alterado_em,
        });
      }
    }
  }
  const aguardandoMerge = ag.encerramento?.aguardando_merge_humano === true;
  if (aguardandoMerge) {
    const prFinal = prs.find((p) => p.rodada_id === undefined);
    const ticketDoMerge = ticketAtualDaEtapa(ag, etapaDoPapel("integra_a_demanda"));
    pendencias.push({
      tipo: "acao_externa",
      item: daDemanda,
      motivo: `Integrar o PR final${prFinal ? ` #${String(prFinal.numero)}` : ""} na plataforma`,
      acao_esperada: "integrar_na_plataforma",
      fase: faseDaEtapa(etapaDoPapel("integra_a_demanda")),
      desde: ticketDoMerge?.estado_alterado_em ?? estado_alterado_em,
    });
  }
  for (const t of ag.tickets.filter((ticket) => ticket.estado === "falhou")) {
    const motivo = motivoDaFalhaDoTicket(ag.tentativas, t);
    const retomada = retomadas.get(t.ticket_id);
    pendencias.push({
      ...(retomada
        ? { tipo: "retomada_automatica", motivo: motivo ?? "Falha de infraestrutura", ...retomada }
        : {
            tipo: "item_bloqueado",
            motivo: motivo === undefined ? "Tentativas esgotadas" : `Tentativas esgotadas: ${motivo}`,
          }),
      item: Endereco.doTicket(demandaId, t.ticket_id),
      acao_esperada: "reabrir_com_instrucao",
      fase: faseDaEtapa(t.etapa),
      desde: tentativasDoTicket(ag.tentativas, t.ticket_id).at(-1)?.fim ?? t.estado_alterado_em,
    });
  }
  for (const v of vivosDaDemanda) {
    const ticketVivo = ag.tickets.find((t) => t.ticket_id === v.ticket.ticket_id);
    pendencias.push({
      tipo: "dialogo_do_agente",
      item: v.ticket,
      motivo: v.pergunta === undefined ? "A conversa da sessão aguarda o Auditor" : `O agente pergunta: ${v.pergunta}`,
      acao_esperada: "responder",
      fase: ticketVivo ? faseDaEtapa(ticketVivo.etapa) : "desenvolvimento",
      desde: v.desde,
    });
  }
  const parada = motivoDaRevisaoParada(ag, agora);
  if (parada) {
    pendencias.push({
      tipo: "revisao_parada",
      item: daDemanda,
      motivo: parada.motivo,
      acao_esperada: "reabrir_com_instrucao",
      fase: "encerramento",
      desde: parada.desde,
    });
  }
  return pendencias;
}
