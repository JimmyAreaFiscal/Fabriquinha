import { encontrado, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { escrever } from "../../../../../shared/armazenamento/banco.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { type EscopoDoAgente, exigirTicket, reconferirExecucao } from "./escopo.ts";

/**
 * Registra `texto` como aprendizado na memória da persona da execução do agente, com a demanda, a rodada, o ticket e a
 * execução de origem; a execução sem persona e o texto vazio são ErroDeRegra. O aprendizado é opcional: nenhuma etapa o exige.
 */
export function registrarAprendizado(
  modulos: ModulosDoCiclo,
  agente: EscopoDoAgente,
  texto: string,
  relogio: Relogio,
): void {
  if (texto.trim() === "") {
    throw new ErroDeRegra("falta o texto do aprendizado", "passe --texto <o que você aprendeu>");
  }
  const { banco, sessoes } = modulos;
  const execucaoId = agente.ator.trabalho_id;
  const { persona_id } = encontrado(
    execucoesDoTicket(sessoes, agente).find((execucao) => execucao.id === execucaoId),
    `a execução ${execucaoId} não existe`,
    "confira a execução",
  );
  if (persona_id === undefined) {
    throw new ErroDeRegra(
      `a execução ${execucaoId} não tem persona, e a memória é da persona`,
      "registre o aprendizado numa execução de persona",
    );
  }
  const { rodada_id } = exigirTicket(carregarDemanda(banco, agente.demanda_id), agente.ticket_id);
  escrever(banco, () => {
    reconferirExecucao(banco, agente);
    modulos.registrarEntradaDaMemoria({
      persona_id,
      fonte: "aprendizado",
      texto,
      demanda_id: agente.demanda_id,
      rodada_id,
      ticket_id: agente.ticket_id,
      execucao_id: execucaoId,
      em: relogio.agora(),
    });
  });
}
