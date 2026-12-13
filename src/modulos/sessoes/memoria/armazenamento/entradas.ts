/**
 * As entradas brutas da memória de cada persona (tabela `entrada_memoria_persona`). A regra de negócio é da aplicação:
 * aqui só se lê e se grava.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { EntradaDaMemoria, NovaEntradaDaMemoria, ReprocessamentoDaMemoria } from "../nucleo/entrada.ts";

interface LinhaDaEntrada {
  id: number;
  persona_id: number;
  fonte: EntradaDaMemoria["fonte"];
  texto: string;
  demanda_id: string;
  rodada_id: number | null;
  ticket_id: number | null;
  execucao_id: string | null;
  em: string;
  reprocessamento_id: number | null;
  artefato_tipo: EntradaDaMemoria["artefato_tipo"] | null;
  artefato_id: string | null;
}

const entradaDaLinha = (linha: LinhaDaEntrada): EntradaDaMemoria => ({
  id: linha.id,
  persona_id: linha.persona_id,
  fonte: linha.fonte,
  texto: linha.texto,
  demanda_id: linha.demanda_id,
  ...(linha.rodada_id === null ? {} : { rodada_id: linha.rodada_id }),
  ...(linha.ticket_id === null ? {} : { ticket_id: linha.ticket_id }),
  ...(linha.execucao_id === null ? {} : { execucao_id: linha.execucao_id }),
  ...(linha.artefato_tipo === null ? {} : { artefato_tipo: linha.artefato_tipo }),
  ...(linha.artefato_id === null ? {} : { artefato_id: linha.artefato_id }),
  em: linha.em,
  ...(linha.reprocessamento_id === null ? {} : { reprocessamento_id: linha.reprocessamento_id }),
});

/** Grava a entrada pendente e a devolve com o número que recebeu. */
export function inserirEntradaDaMemoria(banco: DatabaseSync, nova: NovaEntradaDaMemoria): EntradaDaMemoria {
  const { lastInsertRowid } = instrucaoPreparada(
    banco,
    `INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, rodada_id, ticket_id, execucao_id, artefato_tipo, artefato_id, em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    nova.persona_id,
    nova.fonte,
    nova.texto,
    nova.demanda_id,
    nova.rodada_id ?? null,
    nova.ticket_id ?? null,
    nova.execucao_id ?? null,
    nova.artefato_tipo ?? null,
    nova.artefato_id ?? null,
    nova.em,
  );
  return { ...nova, id: Number(lastInsertRowid) };
}

/** A entrada de número `id`, ou `undefined` se não existe. */
export function buscarEntradaDaMemoria(banco: DatabaseSync, id: number): EntradaDaMemoria | undefined {
  const linha = instrucaoPreparada(banco, "SELECT * FROM entrada_memoria_persona WHERE id = ?").get(id);
  return linha === undefined ? undefined : entradaDaLinha(linha as unknown as LinhaDaEntrada);
}

/** Troca o texto da entrada `id`; quem chama garante que ela existe e está pendente. */
export function atualizarTextoDaEntradaDaMemoria(banco: DatabaseSync, id: number, texto: string): void {
  instrucaoPreparada(banco, "UPDATE entrada_memoria_persona SET texto = ? WHERE id = ?").run(texto, id);
}

/** Apaga a entrada `id`; quem chama garante que ela existe e está pendente. */
export function apagarEntradaDaMemoria(banco: DatabaseSync, id: number): void {
  instrucaoPreparada(banco, "DELETE FROM entrada_memoria_persona WHERE id = ?").run(id);
}

/** Todas as entradas da persona, da mais antiga à mais recente, as incorporadas inclusive. */
export const listarEntradasDaPersona = (banco: DatabaseSync, personaId: number): EntradaDaMemoria[] =>
  instrucaoPreparada(banco, "SELECT * FROM entrada_memoria_persona WHERE persona_id = ? ORDER BY id")
    .all(personaId)
    .map((linha) => entradaDaLinha(linha as unknown as LinhaDaEntrada));

/** Todos os reprocessamentos da persona, do mais antigo ao mais recente. */
export const listarReprocessamentosDaPersona = (banco: DatabaseSync, personaId: number): ReprocessamentoDaMemoria[] =>
  instrucaoPreparada(banco, "SELECT * FROM reprocessamento_memoria WHERE persona_id = ? ORDER BY id")
    .all(personaId)
    .map((linha) => {
      const { id, persona_id, demanda_id, execucao_id, resultado, motivo, em } = linha as unknown as {
        id: number;
        persona_id: number;
        demanda_id: string;
        execucao_id: string | null;
        resultado: ReprocessamentoDaMemoria["resultado"];
        motivo: string | null;
        em: string;
      };
      return {
        id,
        persona_id,
        demanda_id,
        ...(execucao_id === null ? {} : { execucao_id }),
        resultado,
        ...(motivo === null ? {} : { motivo }),
        em,
      };
    });

/** Grava o reprocessamento, de sucesso ou de falha, e o devolve com o número que recebeu. */
export function inserirReprocessamentoDaMemoria(
  banco: DatabaseSync,
  novo: Omit<ReprocessamentoDaMemoria, "id">,
): ReprocessamentoDaMemoria {
  const { lastInsertRowid } = instrucaoPreparada(
    banco,
    `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, execucao_id, resultado, motivo, em)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(novo.persona_id, novo.demanda_id, novo.execucao_id ?? null, novo.resultado, novo.motivo ?? null, novo.em);
  return { ...novo, id: Number(lastInsertRowid) };
}

/** Marca as entradas `ids` como incorporadas pelo reprocessamento. */
export function incorporarEntradasDaMemoria(
  banco: DatabaseSync,
  ids: readonly number[],
  reprocessamentoId: number,
): void {
  instrucaoPreparada(
    banco,
    "UPDATE entrada_memoria_persona SET reprocessamento_id = ? WHERE id IN (SELECT value FROM json_each(?))",
  ).run(reprocessamentoId, JSON.stringify(ids));
}
