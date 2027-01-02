import {
  type AgregadoDemanda,
  carregarDemanda,
  type TicketDemanda,
  listarSessoesDosTickets,
} from "../../processo/publico.ts";
import { espacoDoTicket, ocupanteDoDono } from "../../../repositorio/publico.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import { mensagem } from "../../../../shared/nucleo/erros.ts";
import { anotar, logDaOperacao } from "../../../../shared/infra/registro.ts";
import { projetosCadastrados } from "./projetos_cadastrados.ts";
import type { ModulosDoCiclo } from "./modulos_do_ciclo.ts";

type ModulosDaDevolucao = Pick<ModulosDoCiclo, "ambientes" | "banco" | "repositorio" | "sessoes">;

/** O dono de um Espaço: a demanda (sem `rodada_id`) ou uma rodada dela. */
interface DonoDoEspaco {
  demanda_id: string;
  rodada_id?: number | undefined;
}

/**
 * Devolve ao conjunto o Ambiente do Espaço de `dono`, salvo se um pi dos tickets dele está vivo: limpar o container por
 * baixo dele o mataria. A falha só vai ao log: o Ambiente segue alocado, como antes da devolução.
 * Com `poupandoTicketEmExecucao`, também não devolve se um ticket do Espaço está em execução: a condução dele já
 * reservou o Ambiente e pode estar preparando o Espaço, ainda sem pi vivo (a preparação solta da aprovação do plano).
 */
export async function devolverAmbienteDoEspaco(
  modulos: ModulosDaDevolucao,
  dono: DonoDoEspaco,
  poupandoTicketEmExecucao = false,
): Promise<void> {
  const { banco, repositorio, sessoes } = modulos;
  const demanda = carregarDemanda(banco, dono.demanda_id);
  const tickets = demanda.tickets.filter((ticket) => ticket.rodada_id === dono.rodada_id);
  if (poupandoTicketEmExecucao && tickets.some((ticket) => ticket.estado === "em_execucao")) return;
  const ticketsDoEspaco = new Set(tickets.map((ticket) => ticket.ticket_id));
  const temPiVivoNoEspaco = listarSessoesDosTickets(sessoes, { demandas: [dono.demanda_id] }).some(
    (sessao) => sessao.situacao !== undefined && ticketsDoEspaco.has(sessao.ticket_id),
  );
  if (temPiVivoNoEspaco) return;
  const projeto = projetosCadastrados().carregarProjeto(banco, demanda.demanda.projeto);
  const raiz = raizDo(banco);
  const log = logDaOperacao(raiz, `devolucao-${dono.demanda_id}`);
  try {
    await repositorio.devolverAmbiente(projeto, espacoDoTicket(demanda, dono, projeto, raiz), log);
  } catch (erro) {
    anotar(log, `devolver o Ambiente falhou: ${mensagem(erro)}`);
  }
}

/**
 * O Espaço do ticket fica ocioso até uma decisão humana: a demanda no gate do plano ou da demanda, ou em `em_execucao`
 * (só as rodadas trabalham, e o Espaço da demanda espera a revisão); a rodada no gate do PR, na sessão de ajustes, que
 * conversa com o Auditor, ou com o encerramento aberto à espera do aval das respostas aos comentários.
 */
function espacoDoTicketEsperaOHumano(demanda: AgregadoDemanda, ticket: TicketDemanda): boolean {
  const rodada = demanda.rodadas.find((candidata) => candidata.rodada_id === ticket.rodada_id);
  if (rodada === undefined)
    return ["gate_planejamento", "gate_demanda", "em_execucao"].includes(demanda.demanda.estado);
  const esperaOAvalDaResposta = rodada.estado === "encerrar_rodada" && ticket.estado === "aberto";
  return rodada.estado === "gate_pr" || rodada.estado === "ajustar_resultado" || esperaOAvalDaResposta;
}

/**
 * Depois do fim da execução do ticket: se o Espaço dele espera uma decisão humana (`espacoDoTicketEsperaOHumano`), o
 * ticket falhou à espera do Auditor ou o sandbox do Espaço não responde (I-320), o Espaço devolve o Ambiente. O `limpar`
 * da devolução contra o sandbox sem resposta falha e o devolve `sujo`: a próxima alocação pega outro.
 */
export async function devolverAmbienteSeOTicketEsperaOHumano(
  modulos: ModulosDaDevolucao,
  ticketEncerrado: { demanda_id: string; ticket_id: number },
): Promise<void> {
  const demanda = carregarDemanda(modulos.banco, ticketEncerrado.demanda_id);
  const ticket = demanda.tickets.find((candidato) => candidato.ticket_id === ticketEncerrado.ticket_id);
  if (ticket === undefined) return;
  const dono = { demanda_id: ticketEncerrado.demanda_id, rodada_id: ticket.rodada_id };
  const sandboxSemResposta = await modulos.ambientes.ambienteDo(ocupanteDoDono(dono)).sandboxCaiu();
  if (sandboxSemResposta || espacoDoTicketEsperaOHumano(demanda, ticket) || ticket.estado === "falhou") {
    if (sandboxSemResposta) {
      anotar(
        logDaOperacao(raizDo(modulos.banco), `devolucao-${dono.demanda_id}`),
        "o sandbox do Espaço não responde: devolvido para limpeza e, se a limpeza falhar, marcado sujo",
      );
    }
    await devolverAmbienteDoEspaco(modulos, dono);
  }
}
