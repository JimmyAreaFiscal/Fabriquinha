/**
 * As versões dos arquivos de memória de cada persona (tabela `versao_memoria_persona`). A regra de negócio é da
 * aplicação: aqui só se lê e se grava.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { OrigemDaMemoria, VersaoDaMemoria } from "../nucleo/memoria.ts";

interface LinhaDaVersao {
  persona_id: number;
  arquivo: string;
  versao: number;
  conteudo: string | null;
  origem: OrigemDaMemoria;
  referencia: string | null;
  aprendizado: string | null;
  justificativa: string | null;
  execucao_id: string | null;
  em: string;
}

const versaoDaLinha = (linha: LinhaDaVersao): VersaoDaMemoria => ({
  persona_id: linha.persona_id,
  arquivo: linha.arquivo,
  versao: linha.versao,
  ...(linha.conteudo === null ? {} : { conteudo: linha.conteudo }),
  origem: linha.origem,
  ...(linha.referencia === null ? {} : { referencia: linha.referencia }),
  ...(linha.aprendizado === null ? {} : { aprendizado: linha.aprendizado }),
  ...(linha.justificativa === null ? {} : { justificativa: linha.justificativa }),
  ...(linha.execucao_id === null ? {} : { execucao_id: linha.execucao_id }),
  em: linha.em,
});

/** Uma versão nova de um arquivo, com o número que a segue. `conteudo` indefinido grava o arquivo apagado. */
interface NovaVersaoDaMemoria {
  persona_id: number;
  arquivo: string;
  conteudo?: string;
  origem: OrigemDaMemoria;
  referencia?: string;
  aprendizado?: string;
  justificativa?: string;
  execucao_id?: string;
  em: string;
}

/** Grava a versão seguinte do arquivo e a devolve com o número que recebeu. */
export function inserirVersaoDaMemoria(banco: DatabaseSync, nova: NovaVersaoDaMemoria): VersaoDaMemoria {
  const { versao } = instrucaoPreparada(
    banco,
    "SELECT COALESCE(MAX(versao), 0) + 1 AS versao FROM versao_memoria_persona WHERE persona_id = ? AND arquivo = ?",
  ).get(nova.persona_id, nova.arquivo) as { versao: number };
  instrucaoPreparada(
    banco,
    `INSERT INTO versao_memoria_persona (persona_id, arquivo, versao, conteudo, origem, referencia, aprendizado, justificativa, execucao_id, em)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    nova.persona_id,
    nova.arquivo,
    versao,
    nova.conteudo ?? null,
    nova.origem,
    nova.referencia ?? null,
    nova.aprendizado ?? null,
    nova.justificativa ?? null,
    nova.execucao_id ?? null,
    nova.em,
  );
  return { ...nova, versao };
}

/** Todas as versões do arquivo da persona, da mais antiga à mais recente. */
export const listarVersoesDoArquivoDaMemoria = (
  banco: DatabaseSync,
  personaId: number,
  arquivo: string,
): VersaoDaMemoria[] =>
  instrucaoPreparada(banco, "SELECT * FROM versao_memoria_persona WHERE persona_id = ? AND arquivo = ? ORDER BY versao")
    .all(personaId, arquivo)
    .map((linha) => versaoDaLinha(linha as unknown as LinhaDaVersao));

/** A versão mais recente de cada arquivo da persona, apagados inclusive, por nome de arquivo. */
export const listarVersoesAtuaisDaMemoria = (banco: DatabaseSync, personaId: number): VersaoDaMemoria[] =>
  instrucaoPreparada(
    banco,
    `SELECT v.* FROM versao_memoria_persona v
     WHERE v.persona_id = ?
       AND v.versao = (SELECT MAX(versao) FROM versao_memoria_persona WHERE persona_id = v.persona_id AND arquivo = v.arquivo)
     ORDER BY v.arquivo`,
  )
    .all(personaId)
    .map((linha) => versaoDaLinha(linha as unknown as LinhaDaVersao));
