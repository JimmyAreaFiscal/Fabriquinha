import { encontrado, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import type { Relogio } from "../../../../../shared/nucleo/relogio.ts";
import {
  aprenderNaMemoria,
  type FatoLembrado,
  lembrarFatos,
  refletirFato,
  type VersaoDaMemoria,
} from "../../../../sessoes/publico.ts";
import { DEFINICAO_DO_ENCERRAR_DEMANDA } from "../../../etapas/publico.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import { execucoesDoTicket } from "../politica_dos_agentes/processo_do_ticket.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import { type EscopoDoAgente, exigirTicket, reconferirExecucao } from "./escopo.ts";

function personaDaExecucao(modulos: ModulosDoCiclo, agente: EscopoDoAgente): number {
  const execucaoId = agente.ator.trabalho_id;
  const { persona_id } = encontrado(
    execucoesDoTicket(modulos.sessoes, agente).find((execucao) => execucao.id === execucaoId),
    `a execução ${execucaoId} não existe`,
    "confira a execução",
  );
  if (persona_id === undefined) {
    throw new ErroDeRegra(
      `a execução ${execucaoId} não tem persona, e a memória é da persona`,
      "use numa execução de persona",
    );
  }
  return persona_id;
}

/** A execução da reflexão é a que roda no ticket do encerramento da demanda; nas outras, `comando` é ErroDeRegra. */
function exigirExecucaoDaReflexao(modulos: ModulosDoCiclo, agente: EscopoDoAgente, comando: string): void {
  const { etapa } = exigirTicket(carregarDemanda(modulos.banco, agente.demanda_id), agente.ticket_id);
  if (etapa !== DEFINICAO_DO_ENCERRAR_DEMANDA.nome) {
    throw new ErroDeRegra(
      `${comando} só vale na reflexão do encerramento da demanda`,
      "use na execução de reflexão que a Fabriquinha lança no encerramento",
    );
  }
}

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
  const persona_id = personaDaExecucao(modulos, agente);
  reconferirExecucao(modulos.banco, agente);
  return lembrarFatos(modulos.banco, {
    persona_id,
    situacao,
    demanda_id: agente.demanda_id,
    execucao_id: agente.ator.trabalho_id,
    em: relogio.agora(),
  });
}

interface PedidoDeReflexao {
  fato: string;
  resultado: string;
  conclusao: string;
  justificativa: string;
}

/**
 * Grava o fato da persona da execução da reflexão, com a demanda, o ticket, a execução e o instante, e devolve o número
 * dele; fora da reflexão, na execução sem persona ou com campo vazio é ErroDeRegra, sem gravar.
 */
export function refletirFatoDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDoAgente,
  pedido: PedidoDeReflexao,
  relogio: Relogio,
): number {
  exigirExecucaoDaReflexao(modulos, agente, "refletir");
  const persona_id = personaDaExecucao(modulos, agente);
  reconferirExecucao(modulos.banco, agente);
  return refletirFato(modulos.banco, {
    ...pedido,
    persona_id,
    demanda_id: agente.demanda_id,
    ticket_id: agente.ticket_id,
    execucao_id: agente.ator.trabalho_id,
    em: relogio.agora(),
  });
}

interface PedidoDeAprendizadoDaPersona {
  aprendizado: string;
  justificativa: string;
  texto: string;
}

/**
 * Publica o `texto` como o `memoria.md` novo da persona da execução da reflexão, com o aprendizado, a justificativa, a
 * demanda e a execução; fora da reflexão, na execução sem persona ou com texto acima de 100 linhas é ErroDeRegra, sem gravar.
 */
export function aprenderNaMemoriaDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDoAgente,
  pedido: PedidoDeAprendizadoDaPersona,
  relogio: Relogio,
): VersaoDaMemoria {
  exigirExecucaoDaReflexao(modulos, agente, "aprender");
  const persona_id = personaDaExecucao(modulos, agente);
  reconferirExecucao(modulos.banco, agente);
  return aprenderNaMemoria(modulos.banco, {
    ...pedido,
    persona_id,
    demanda_id: agente.demanda_id,
    execucao_id: agente.ator.trabalho_id,
    em: relogio.agora(),
  });
}
