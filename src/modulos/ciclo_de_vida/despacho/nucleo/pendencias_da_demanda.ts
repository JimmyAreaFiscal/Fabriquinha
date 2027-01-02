import { Endereco, etapaDoPapel } from "../../etapas/publico.ts";
import {
  type ResumoDaDemanda,
  faseDaEtapa,
  type Pendencia,
  pendenciasDoProcesso,
  type PullRequestDoEspaco,
  type TicketDemanda,
  type TrabalhoVivo,
} from "../../processo/publico.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import type { Modelo } from "../../../sessoes/publico.ts";
import { Despacho, prontosParaExecutarAgora, retomadasPrevistas, situacaoDeUmaDemanda } from "./despacho.ts";

/**
 * Tudo o que a demanda tem parado esperando o Auditor: as Pendências do Processo e, por último, os despachos parados.
 * Quem junta as demandas ordena por `desde`. `predecessorasSatisfeitas` falso é Dependência: o ticket não é elegível e
 * nada é Pendência. `porIntegrar` são as predecessoras sem o merge do PR final: seguram o encerramento, que também não é
 * Pendência. Com `haRespostaProposta` (PR final) ou `rodadasComRespostaProposta`, o encerramento espera o aval do
 * Auditor, e não o despacho.
 */
export function pendenciasDaDemanda(
  ag: ResumoDaDemanda,
  vivos: readonly TrabalhoVivo[],
  prs: readonly PullRequestDoEspaco[],
  agendadorLigado: boolean,
  {
    agora = relogioDoSistema.agora(),
    predecessorasSatisfeitas = true,
    porIntegrar = [],
    haRespostaProposta = false,
    rodadasComRespostaProposta = [],
    modeloDoTicket = () => undefined,
  }: {
    agora?: Instante;
    predecessorasSatisfeitas?: boolean;
    porIntegrar?: readonly string[];
    haRespostaProposta?: boolean;
    rodadasComRespostaProposta?: readonly number[];
    modeloDoTicket?: (ticket: TicketDemanda) => Modelo | undefined;
  } = {},
): Pendencia[] {
  const retomadas = retomadasPrevistas(ag, { modeloDoTicket, despachoLigado: agendadorLigado, agora });
  const pendencias = pendenciasDoProcesso(ag, vivos, prs, agora, retomadas);
  const integracao = etapaDoPapel("integra_a_demanda");
  const publicacao = etapaDoPapel("publica_o_pr_da_rodada");
  const esperaAvalDaResposta = haRespostaProposta && ag.demanda.estado === integracao;
  const respostaAguardando = {
    tipo: "resposta_a_comentario",
    motivo: "Resposta a comentário do PR aguarda o seu aval",
    acao_esperada: "responder",
  } as const;
  if (esperaAvalDaResposta) {
    pendencias.push({
      ...respostaAguardando,
      item: Endereco.daDemanda(ag.demanda.id),
      fase: faseDaEtapa(integracao),
      desde: ag.demanda.estado_alterado_em,
    });
  }
  for (const rodada of ag.rodadas.filter((r) => rodadasComRespostaProposta.includes(r.rodada_id))) {
    pendencias.push({
      ...respostaAguardando,
      item: Endereco.daRodada(ag.demanda.id, rodada.rodada_id),
      fase: faseDaEtapa(publicacao),
      desde: rodada.estado_alterado_em,
    });
  }
  const esperaOAval = (t: { etapa: string; rodada_id?: number | undefined }): boolean =>
    (esperaAvalDaResposta && t.etapa === integracao) ||
    (t.etapa === publicacao && rodadasComRespostaProposta.includes(Number(t.rodada_id)));
  if (agendadorLigado) return pendencias;
  const selecao = new Despacho().selecionar(situacaoDeUmaDemanda(ag, predecessorasSatisfeitas, porIntegrar));
  return [
    ...pendencias,
    ...prontosParaExecutarAgora(selecao)
      .filter((t) => !esperaOAval(t))
      .map((t): Pendencia => ({
        tipo: "despacho_parado",
        item: Endereco.doTicket(ag.demanda.id, t.ticket_id),
        motivo: "Ticket aberto e elegível, com o agendador desligado",
        acao_esperada: "executar",
        fase: faseDaEtapa(t.etapa),
        desde: t.estado_alterado_em,
      })),
  ];
}
