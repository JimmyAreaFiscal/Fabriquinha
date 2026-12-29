/**
 * As personas (tabela `persona`) e o histórico das trocas de cada uma (tabela `alteracao_persona`). A regra de negócio
 * é da aplicação: aqui só se lê e se grava.
 */
import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { DiferencaDoCampo, NovaPersona, Persona } from "../nucleo/persona.ts";

/** Uma troca registrada no histórico da persona. */
export interface AlteracaoRegistrada extends DiferencaDoCampo {
  alterada_em: string;
}

interface LinhaDaPersona {
  id: number;
  nome: string;
  papel: string;
  autor_nome: string;
  autor_email: string;
  prompt_base: string;
  modelo_provedor: string;
  modelo_nome: string;
  effort: Persona["effort"];
  deletada_em: string | null;
}

const personaDaLinha = (linha: LinhaDaPersona): Persona => ({
  id: linha.id,
  nome: linha.nome,
  papel: linha.papel,
  autor_git: { nome: linha.autor_nome, email: linha.autor_email },
  prompt_base: linha.prompt_base,
  modelo: { provedor: linha.modelo_provedor, nome: linha.modelo_nome },
  effort: linha.effort,
  ...(linha.deletada_em !== null && { deletada_em: linha.deletada_em }),
});

/** Grava a persona nova, com a `semente` do rosto dela, e a devolve com o id que o banco deu a ela. */
export function inserirPersona(banco: DatabaseSync, nova: NovaPersona, semente: string): Persona {
  const { lastInsertRowid } = banco
    .prepare(
      `INSERT INTO persona (nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      nova.nome,
      nova.papel,
      nova.autor_git.nome,
      nova.autor_git.email,
      nova.prompt_base,
      nova.modelo.provedor,
      nova.modelo.nome,
      nova.effort,
      semente,
    );
  return { ...nova, id: Number(lastInsertRowid) };
}

/** A persona `id`, ou `undefined` se não existe. */
export function buscarPersona(banco: DatabaseSync, id: number): Persona | undefined {
  const linha = instrucaoPreparada(banco, "SELECT * FROM persona WHERE id = ?").get(id) as LinhaDaPersona | undefined;
  return linha && personaDaLinha(linha);
}

/** A semente do rosto da persona `id`, ou `undefined` se ela não existe. */
export const buscarSementeDoRosto = (banco: DatabaseSync, id: number): string | undefined =>
  (
    instrucaoPreparada(banco, "SELECT semente_do_rosto FROM persona WHERE id = ?").get(id) as
      { semente_do_rosto: string } | undefined
  )?.semente_do_rosto;

/** Troca a semente do rosto da persona `id`, sem tocar no histórico dela. */
export function gravarSementeDoRosto(banco: DatabaseSync, id: number, semente: string): void {
  banco.prepare("UPDATE persona SET semente_do_rosto = ? WHERE id = ?").run(semente, id);
}

/** Marca a persona `id` como deletada em `deletada_em`, ou como ativa com `null`. */
export function gravarDelecaoDaPersona(banco: DatabaseSync, id: number, deletada_em: string | null): void {
  banco.prepare("UPDATE persona SET deletada_em = ? WHERE id = ?").run(deletada_em, id);
}

/** Todas as personas, deletadas inclusive, na ordem em que foram cadastradas. */
export const listarPersonas = (banco: DatabaseSync): Persona[] =>
  (instrucaoPreparada(banco, "SELECT * FROM persona ORDER BY id").all() as unknown as LinhaDaPersona[]).map(
    personaDaLinha,
  );

/** Troca os dados da persona pelos de `alterada` e registra cada diferença no histórico dela em `instante`. */
export function gravarAlteracao(
  banco: DatabaseSync,
  alterada: Persona,
  diferencas: readonly DiferencaDoCampo[],
  instante: string,
): void {
  banco
    .prepare(
      `UPDATE persona SET papel = ?, autor_nome = ?, autor_email = ?, prompt_base = ?, modelo_provedor = ?,
         modelo_nome = ?, effort = ? WHERE id = ?`,
    )
    .run(
      alterada.papel,
      alterada.autor_git.nome,
      alterada.autor_git.email,
      alterada.prompt_base,
      alterada.modelo.provedor,
      alterada.modelo.nome,
      alterada.effort,
      alterada.id,
    );
  const registrar = banco.prepare(
    `INSERT INTO alteracao_persona (persona_id, campo, valor_anterior, valor_novo, alterada_em) VALUES (?, ?, ?, ?, ?)`,
  );
  for (const { campo, valor_anterior, valor_novo } of diferencas)
    registrar.run(alterada.id, campo, valor_anterior, valor_novo, instante);
}

/** O histórico da persona, da troca mais antiga à mais recente. */
export const lerHistoricoDaPersona = (banco: DatabaseSync, id: number): AlteracaoRegistrada[] =>
  instrucaoPreparada(
    banco,
    "SELECT campo, valor_anterior, valor_novo, alterada_em FROM alteracao_persona WHERE persona_id = ? ORDER BY id",
  )
    .all(id)
    .map((linha) => ({
      campo: linha.campo as AlteracaoRegistrada["campo"],
      valor_anterior: String(linha.valor_anterior),
      valor_novo: String(linha.valor_novo),
      alterada_em: String(linha.alterada_em),
    }));
