import { Endereco, etapaDoPapel } from "../../etapas/publico.ts";
import {
  type ResumoDaDemanda,
  faseDaEtapa,
  type Pendencia,
  pendenciasDoProcesso,
  type PullRequestDoEspaco,
  type TrabalhoVivo,
} from "../../processo/publico.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { Despacho, prontosParaExecutarAgora, situacaoDeUmaDemanda } from "./despacho.ts";

/**
 * Tudo o que a demanda tem parado esperando o Auditor: as Pendências do Processo e, por último, os despachos parados.
 * Quem junta as demandas ordena por `desde`. `predecessorasSatisfeitas` falso é Dependência: o ticket não é elegível e
 * nada é Pendência. `porIntegrar` são as predecessoras sem o merge do PR final: seguram o encerramento, que também não é
 * Pendência. Com `haRespostaProposta`, o encerramento espera o aval do Auditor, e não o despacho.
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
  }: {
    agora?: Instante;
    predecessorasSatisfeitas?: boolean;
    porIntegrar?: readonly string[];
    haRespostaProposta?: boolean;
  } = {},
): Pendencia[] {
  const pendencias = pendenciasDoProcesso(ag, vivos, prs, agora);
  const integracao = etapaDoPapel("integra_a_demanda");
  const esperaAvalDaResposta = haRespostaProposta && ag.demanda.estado === integracao;
  if (esperaAvalDaResposta) {
    pendencias.push({
      tipo: "resposta_a_comentario",
      item: Endereco.daDemanda(ag.demanda.id),
      motivo: "Resposta a comentário do PR final aguarda o seu aval",
      acao_esperada: "responder",
      fase: faseDaEtapa(integracao),
      desde: ag.demanda.estado_alterado_em,
    });
  }
  if (agendadorLigado) return pendencias;
  const selecao = new Despacho().selecionar(situacaoDeUmaDemanda(ag, predecessorasSatisfeitas, porIntegrar));
  return [
    ...pendencias,
    ...prontosParaExecutarAgora(selecao)
      .filter((t) => !(esperaAvalDaResposta && t.etapa === integracao))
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
