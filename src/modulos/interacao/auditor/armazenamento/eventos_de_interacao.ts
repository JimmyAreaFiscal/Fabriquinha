import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import type { EventoDeInteracao } from "../nucleo/interacao_do_auditor.ts";

/** O período `[de, ate)` em instantes ISO UTC, e o projeto (sem ele, todos). */
interface FiltroDeEventosDeInteracao {
  de: string;
  ate: string;
  projeto?: string;
}

/**
 * Grava o evento de interação. Nunca lança: medir não pode quebrar a ação do Auditor, então a falha vai só para o log do
 * serviço e a gravação devolve `false`.
 * @testes os consumidores entram nos tickets seguintes
 */
export function gravarEventoDeInteracao(banco: DatabaseSync, evento: EventoDeInteracao): boolean {
  const { tipo, projeto, demanda, instante, ...dados } = evento;
  try {
    instrucaoPreparada(
      banco,
      "INSERT INTO eventos_de_interacao (tipo, dados, projeto, demanda, instante) VALUES (?, ?, ?, ?, ?)",
    ).run(tipo, JSON.stringify(dados), projeto, demanda, instante);
    return true;
  } catch (erro) {
    noLog(erro);
    return false;
  }
}

/**
 * Os eventos do período e do projeto, do mais antigo ao mais novo.
 * @testes os consumidores entram nos tickets seguintes
 */
export function inicioDaMedicao(banco: DatabaseSync): string {
  return String(instrucaoPreparada(banco, "SELECT instante FROM inicio_da_medicao WHERE id = 1").get()?.instante);
}

export function lerEventosDeInteracao(
  banco: DatabaseSync,
  { de, ate, projeto }: FiltroDeEventosDeInteracao,
): EventoDeInteracao[] {
  return instrucaoPreparada(
    banco,
    `SELECT tipo, dados, projeto, demanda, instante FROM eventos_de_interacao
       WHERE instante >= ? AND instante < ? AND (? IS NULL OR projeto = ?) ORDER BY instante, id`,
  )
    .all(de, ate, projeto ?? null, projeto ?? null)
    .map(
      (linha) =>
        ({
          tipo: linha.tipo,
          projeto: linha.projeto,
          demanda: linha.demanda,
          instante: linha.instante,
          ...(JSON.parse(String(linha.dados)) as object),
        }) as EventoDeInteracao,
    );
}
