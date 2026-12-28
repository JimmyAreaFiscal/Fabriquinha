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
import {
  type EscopoDaConversa,
  type EscopoDoAgente,
  ehEscopoDaConversa,
  exigirTicket,
  reconferirExecucao,
} from "./escopo.ts";

type EscopoDaMemoria = EscopoDoAgente | EscopoDaConversa;

function origemDoFato(agente: EscopoDaMemoria): { demanda_id: string; ticket_id?: number } {
  return ehEscopoDaConversa(agente)
    ? { demanda_id: `conversa:${agente.sessao}` }
    : { demanda_id: agente.demanda_id, ticket_id: agente.ticket_id };
}

function personaDaExecucao(modulos: ModulosDoCiclo, agente: EscopoDaMemoria): number {
  if (ehEscopoDaConversa(agente)) return agente.persona_id;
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

function ehTicketDoEncerramento(modulos: ModulosDoCiclo, agente: EscopoDoAgente): boolean {
  const { etapa } = exigirTicket(carregarDemanda(modulos.banco, agente.demanda_id), agente.ticket_id);
  return etapa === DEFINICAO_DO_ENCERRAR_DEMANDA.nome;
}

/** A execução da reflexão é a que roda no ticket do encerramento da demanda, ou a conversa com a persona; nas outras, `comando` é ErroDeRegra. */
function exigirExecucaoDaReflexao(modulos: ModulosDoCiclo, agente: EscopoDaMemoria, comando: string): void {
  if (!ehEscopoDaConversa(agente) && !ehTicketDoEncerramento(modulos, agente)) {
    throw new ErroDeRegra(
      `${comando} só vale na reflexão do encerramento da demanda`,
      "use na execução de reflexão que a Fabriquinha lança no encerramento",
    );
  }
}

/**
 * Os fatos ativos da persona da execução do agente semelhantes a `situacao`, gravados como lembrança da demanda (na
 * conversa, `conversa:<sessão>`) e da execução; a execução sem persona, a situação vazia e a busca indisponível são
 * ErroDeRegra.
 */
export async function lembrarFatosDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDaMemoria,
  situacao: string,
  relogio: Relogio,
): Promise<FatoLembrado[]> {
  if (situacao.trim() === "") {
    throw new ErroDeRegra("falta a situação a lembrar", "passe --situacao <a situação em que você está>");
  }
  const persona_id = personaDaExecucao(modulos, agente);
  const pedido = {
    persona_id,
    situacao,
    demanda_id: origemDoFato(agente).demanda_id,
    execucao_id: agente.ator.trabalho_id,
    da_reflexao: !ehEscopoDaConversa(agente) && ehTicketDoEncerramento(modulos, agente),
    em: relogio.agora(),
  };
  return lembrarFatos(modulos.banco, modulos.modelo, pedido, () => {
    reconferirExecucao(modulos.banco, agente);
  });
}

interface PedidoDeReflexao {
  fato: string;
  resultado: string;
  conclusao: string;
  justificativa: string;
  substitui?: number[] | undefined;
  distinto_de?: number[] | undefined;
}

/**
 * Grava o fato da persona da execução da reflexão ou da conversa, com a origem (demanda e ticket, ou `conversa:<sessão>`), a
 * execução e o instante, e devolve o número dele; fora da reflexão, na execução sem persona ou com campo vazio é ErroDeRegra,
 * sem gravar. O fato semelhante a um ativo segue a regra de `refletirFato`, com o `substitui` e o `distinto_de` do pedido.
 */
export async function refletirFatoDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDaMemoria,
  pedido: PedidoDeReflexao,
  relogio: Relogio,
): Promise<number> {
  exigirExecucaoDaReflexao(modulos, agente, "refletir");
  const persona_id = personaDaExecucao(modulos, agente);
  const { substitui, distinto_de, ...fato } = pedido;
  const novo = {
    ...fato,
    persona_id,
    ...origemDoFato(agente),
    execucao_id: agente.ator.trabalho_id,
    em: relogio.agora(),
  };
  return refletirFato(modulos.banco, modulos.modelo, novo, { substitui, distinto_de }, () => {
    reconferirExecucao(modulos.banco, agente);
  });
}

interface PedidoDeAprendizadoDaPersona {
  aprendizado: string;
  justificativa: string;
  texto: string;
}

/**
 * Publica o `texto` como o `memoria.md` novo da persona da execução da reflexão ou da conversa, com o aprendizado, a
 * justificativa, a origem (a demanda, ou a sessão da conversa) e a execução; fora da reflexão, na execução sem persona ou
 * com texto acima de 100 linhas é ErroDeRegra, sem gravar.
 */
export function aprenderNaMemoriaDaPersona(
  modulos: ModulosDoCiclo,
  agente: EscopoDaMemoria,
  pedido: PedidoDeAprendizadoDaPersona,
  relogio: Relogio,
): VersaoDaMemoria {
  exigirExecucaoDaReflexao(modulos, agente, "aprender");
  const persona_id = personaDaExecucao(modulos, agente);
  reconferirExecucao(modulos.banco, agente);
  return aprenderNaMemoria(modulos.banco, {
    ...pedido,
    persona_id,
    ...(ehEscopoDaConversa(agente) ? { sessao_da_conversa: agente.sessao } : { demanda_id: agente.demanda_id }),
    execucao_id: agente.ator.trabalho_id,
    em: relogio.agora(),
  });
}
