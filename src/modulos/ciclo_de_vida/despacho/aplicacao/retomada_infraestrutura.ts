import type { DatabaseSync } from "node:sqlite";
import { formatarTicketRef, resolverConfiguracaoAgente } from "../../etapas/publico.ts";
import {
  type CondicaoDeRetomada,
  POLITICA_DE_TENTATIVAS,
  retomarFalhaDeInfraestruturaDoTicket,
  type TicketDemanda,
} from "../../processo/publico.ts";
import { type Relogio, relogioDoSistema, relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import { agregadosParaDespacho } from "../armazenamento/despacho_demanda.ts";
import { ESTADOS_DESPACHADOS, retomadasPrevistas } from "../nucleo/despacho.ts";
import type { Modelo } from "../../../sessoes/publico.ts";
import { type ProjetoConduzido, projetosCadastrados } from "../../conducao/publico.ts";

/** O modelo que o ticket roda (o dele, o da etapa no projeto ou nenhum), lendo cada projeto uma vez por leitor. */
export function leitorDoModeloDoTicket(banco: DatabaseSync) {
  const etapasPorProjeto = new Map<string, ProjetoConduzido["etapas"]>();
  return (projeto: string) =>
    (ticket: TicketDemanda): Modelo | undefined => {
      const etapas = etapasPorProjeto.get(projeto) ?? projetosCadastrados().projetoExistente(banco, projeto).etapas;
      etapasPorProjeto.set(projeto, etapas);
      return resolverConfiguracaoAgente({
        ticket: ticket.configuracao_agente,
        etapaDoProjeto: etapas.find((e) => e.etapa === ticket.etapa)?.configuracao_agente,
        padrao: {},
      }).modelo;
    };
}

const podeRetomarNesteCiclo = (condicao: CondicaoDeRetomada, conjuntoConferidoComODocker: () => boolean): boolean =>
  condicao !== "conjunto_do_docker" || conjuntoConferidoComODocker();

/**
 * Devolve a `aberto` os tickets falhos cuja retomada prevista já venceu; a recusa por conjunto não conferido espera a
 * conferência e a da cota troca para o modelo reserva. Devolve os endereços retomados; o erro de um não para os outros.
 */
export function retomarFalhasDeInfraestrutura(
  banco: DatabaseSync,
  conjuntoConferidoComODocker: () => boolean,
  relogio: Relogio = relogioDoSistema,
): string[] {
  const agora = relogio.agora();
  const relogioDoComecoDaVarredura = relogioFixo(agora);
  const retomados: string[] = [];
  const modelosDoProjeto = leitorDoModeloDoTicket(banco);
  for (const ag of agregadosParaDespacho(banco, ESTADOS_DESPACHADOS)) {
    const modeloNoProjeto = modelosDoProjeto(ag.demanda.projeto);
    const previstas = retomadasPrevistas(ag, { modeloDoTicket: modeloNoProjeto, despachoLigado: true, agora });
    for (const t of ag.tickets) {
      const prevista = previstas.get(t.ticket_id);
      if (!prevista || "volta_em" in prevista) continue;
      if (!podeRetomarNesteCiclo(prevista.condicao, conjuntoConferidoComODocker)) continue;
      const modelo =
        prevista.condicao === "proximo_ciclo_com_outro_provedor"
          ? POLITICA_DE_TENTATIVAS.modeloReserva(modeloNoProjeto(t))
          : undefined;
      try {
        retomarFalhaDeInfraestruturaDoTicket(banco, t, modelo, relogioDoComecoDaVarredura);
        retomados.push(formatarTicketRef(t));
      } catch (erro) {
        noLog(erro);
      }
    }
  }
  return retomados;
}
