/**
 * A métrica "uso" (MELHORIAS §11, decisão 6 da migração das interfaces): o Uso de cada Trabalho Agêntico dos grupos
 * pedidos, a execução do período e a sessão externa declarada. O dono vai como veio; quem o interpreta e agrupa é quem
 * pede.
 */
import type { DatabaseSync } from "node:sqlite";
import {
  lerUsoDasExecucoes,
  lerUsoDeclaradoEmLote,
  linhaDeUsoDaExecucao,
  Uso,
} from "../../metricas_de_execucao/publico.ts";
import { execucoesEmLote } from "../armazenamento/sessoes_e_execucoes.ts";
import type { IdDaExecucao } from "../nucleo/sessao.ts";

/**
 * Os grupos de donos, o tipo deles (ausente, todos) e o período `[inicio, fim)` do início das execuções; a ponta ausente
 * não restringe.
 */
export interface PedidoDasMetricasDeUso {
  tipo?: string;
  grupos: readonly string[];
  periodo: { inicio?: string; fim?: string };
}

/** O Uso do pedido: cada execução é um Trabalho, e cada sessão externa declarada, outro. */
export interface UsoPorDono {
  /** As execuções iniciadas no período, na ordem do início. */
  execucoes: ReturnType<typeof execucoesEmLote>;
  /** O Uso medido de cada execução que tem algum, na ordem em que foi gravado: a ordem das somas. */
  usoPorExecucao: ReadonlyMap<IdDaExecucao, Uso>;
  /** Cada sessão externa declarada dos grupos, de qualquer período (a declaração não tem data), na ordem gravada. */
  declarados: { grupo: string; ferramenta: string; sessao: string; uso: Uso }[];
}

export function usoDasMetricas(banco: DatabaseSync, { tipo, grupos, periodo }: PedidoDasMetricasDeUso): UsoPorDono {
  const execucoes = execucoesEmLote(banco, { donos: { tipo, grupos }, periodo });
  const linhasPorExecucao = Map.groupBy(
    lerUsoDasExecucoes(
      banco,
      execucoes.map((execucao) => execucao.id),
    ),
    (uso) => uso.execucao_id,
  );
  return {
    execucoes,
    usoPorExecucao: new Map(
      [...linhasPorExecucao].map(([execucao, usos]) => [execucao, Uso.de(usos.map(linhaDeUsoDaExecucao), 1)]),
    ),
    declarados: lerUsoDeclaradoEmLote(banco, grupos).map(({ demanda_id, ferramenta, sessao, linhas }) => ({
      grupo: demanda_id,
      ferramenta,
      sessao,
      uso: Uso.de(linhas, 1),
    })),
  };
}
