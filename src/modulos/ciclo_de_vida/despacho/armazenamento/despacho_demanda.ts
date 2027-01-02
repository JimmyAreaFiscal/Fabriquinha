import type { DatabaseSync } from "node:sqlite";
import {
  type AgregadoDemanda,
  carregarDemanda,
  demandasComDecisaoAprovadaDoGate,
  demandasNosEstados,
  type EstadoDemanda,
  listarSessoesDosTickets,
} from "../../processo/publico.ts";
import { Endereco } from "../../etapas/publico.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";

/**
 * Os agregados das demandas em um dos `estados` (os da demanda em andamento em que o agendador despacha; quem os escolhe
 * é a aplicação), na ordem de criação.
 */
export const agregadosParaDespacho = (banco: DatabaseSync, estados: readonly EstadoDemanda[]): AgregadoDemanda[] =>
  lerEmSnapshot(banco, () => demandasNosEstados(banco, estados).map((id) => carregarDemanda(banco, id)));

/** As demandas de `demandaIds` com uma Decisão aprovada do gate da revisão integral, lidas em lote sem carregar o agregado. */
export const demandasComRevisaoIntegralAprovada = (banco: DatabaseSync, demandaIds: readonly string[]): Set<string> =>
  demandasComDecisaoAprovadaDoGate(banco, "gate_revisao_demanda", demandaIds);

/** Os tickets com trabalho vivo: execução aberta, com ou sem o pi no ar. */
export const trabalhosVivos = (banco: DatabaseSync): Endereco[] =>
  listarSessoesDosTickets(montarSessoesDeAgente({ banco }), { abertas: true }).map(({ demanda_id, ticket_id }) =>
    Endereco.doTicket(demanda_id, ticket_id),
  );
