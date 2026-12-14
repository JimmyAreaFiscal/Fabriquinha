import { encontrado, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import { type FatoLembrado, lembrarFatos } from "../../../../sessoes/publico.ts";
import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { type EscopoDoAgente, reconferirExecucao } from "./escopo.ts";

/**
 * Os fatos ativos da persona da execução do agente mais parecidos com `situacao`, gravados como lembrança da demanda e
 * da execução; a execução sem persona e a situação vazia são ErroDeRegra.
 */
export function lembrarFatosDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDoAgente,
  situacao: string,
  relogio: Relogio,
): FatoLembrado[] {
  if (situacao.trim() === "") {
    throw new ErroDeRegra("falta a situação a lembrar", "passe --situacao <a situação em que você está>");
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
      "lembre numa execução de persona",
    );
  }
  reconferirExecucao(banco, agente);
  return lembrarFatos(banco, {
    persona_id,
    situacao,
    demanda_id: agente.demanda_id,
    execucao_id: execucaoId,
    em: relogio.agora(),
  });
}
