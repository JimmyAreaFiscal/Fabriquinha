import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import type { EventoDeArtefato } from "../nucleo/abertura_de_artefato.ts";
import type { EventoDeInteracao } from "../nucleo/interacao_do_auditor.ts";
import type { EventoDeVisita } from "../nucleo/visita_de_tela.ts";

/** O período `[de, ate)` em instantes ISO UTC, e o projeto (sem ele, todos). */
interface FiltroDeEventosDeInteracao {
  de: string;
  ate: string;
  projeto?: string;
}

/**
 * Grava o evento de interação, de artefato ou de visita; o de visita pode não ter projeto nem demanda. Nunca lança: medir não pode quebrar a ação do Auditor, então a falha vai só para o log do
 * serviço e a gravação devolve `false`.
 * @testes os consumidores entram nos tickets seguintes
 */
export function registrarEventoDeInteracao(
  banco: DatabaseSync,
  evento: EventoDeInteracao | EventoDeArtefato | EventoDeVisita,
): boolean {
  const { tipo, projeto, demanda, instante, ...dados } = evento;
  try {
    instrucaoPreparada(
      banco,
      "INSERT INTO eventos_de_interacao (tipo, dados, projeto, demanda, instante) VALUES (?, ?, ?, ?, ?)",
    ).run(tipo, JSON.stringify(dados), projeto ?? null, demanda ?? null, instante);
    return true;
  } catch (erro) {
    noLog(erro);
    return false;
  }
}

/**
 * O instante em que a medição começou.
 * @testes os consumidores entram nos tickets seguintes
 */
export function inicioDaMedicao(banco: DatabaseSync): string {
  return String(instrucaoPreparada(banco, "SELECT instante FROM inicio_da_medicao WHERE id = 1").get()?.instante);
}

function lerEventosDosTipos<Evento>(
  banco: DatabaseSync,
  { de, ate, projeto }: FiltroDeEventosDeInteracao,
  tipos: readonly string[],
): Evento[] {
  return instrucaoPreparada(
    banco,
    `SELECT tipo, dados, projeto, demanda, instante FROM eventos_de_interacao
       WHERE instante >= ? AND instante < ? AND (? IS NULL OR projeto = ?)
         AND tipo IN (SELECT value FROM json_each(?)) ORDER BY instante, id`,
  )
    .all(de, ate, projeto ?? null, projeto ?? null, JSON.stringify(tipos))
    .map(
      (linha) =>
        ({
          tipo: linha.tipo,
          ...(linha.projeto === null ? {} : { projeto: linha.projeto }),
          ...(linha.demanda === null ? {} : { demanda: linha.demanda }),
          instante: linha.instante,
          ...(JSON.parse(String(linha.dados)) as object),
        }) as Evento,
    );
}

/**
 * Os eventos do chat (resposta a pergunta e mensagem livre) do período e do projeto, do mais antigo ao mais novo.
 * @testes os consumidores entram nos tickets seguintes
 */
export function lerEventosDeInteracao(banco: DatabaseSync, filtro: FiltroDeEventosDeInteracao): EventoDeInteracao[] {
  return lerEventosDosTipos(banco, filtro, ["resposta_a_pergunta", "mensagem_livre"]);
}

/**
 * Os eventos de artefato (abertura e fim) do período e do projeto, do mais antigo ao mais novo.
 * @testes os consumidores entram nos tickets seguintes
 */
export function lerEventosDeArtefato(banco: DatabaseSync, filtro: FiltroDeEventosDeInteracao): EventoDeArtefato[] {
  return lerEventosDosTipos(banco, filtro, ["abertura_de_artefato", "fim_de_artefato"]);
}

/**
 * Os eventos de visita (visita à página, clique e fim) do período e do projeto, do mais antigo ao mais novo; sem projeto,
 * entram também os das páginas globais.
 * @testes os consumidores entram nos tickets seguintes
 */
export function lerEventosDeVisita(banco: DatabaseSync, filtro: FiltroDeEventosDeInteracao): EventoDeVisita[] {
  return lerEventosDosTipos(banco, filtro, ["visita_de_tela", "clique_na_visita", "fim_da_visita"]);
}
