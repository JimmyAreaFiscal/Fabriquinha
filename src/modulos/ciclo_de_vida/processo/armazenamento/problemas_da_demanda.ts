import type { DatabaseSync } from "node:sqlite";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { ProblemaDaDemanda } from "../nucleo/agregado/agregado_demanda.ts";

/** Os problemas das demandas, em lote e sem carregar o agregado; com `periodo`, os registrados em `[inicio, fim)`. */
export const problemasEmLote = (
  banco: DatabaseSync,
  filtro: { demandas: readonly string[]; periodo?: { inicio?: string; fim?: string } },
): ProblemaDaDemanda[] =>
  instrucaoPreparada(
    banco,
    `SELECT demanda_id, numero, origem, passo, descricao, registrado_em, ticket_id, checks_falhos, comentarios_abertos
       FROM problema_demanda
       WHERE demanda_id IN (SELECT value FROM json_each($demandas))
         AND ($inicio IS NULL OR registrado_em >= $inicio) AND ($fim IS NULL OR registrado_em < $fim)
       ORDER BY rowid`,
  )
    .all({
      demandas: JSON.stringify(filtro.demandas),
      inicio: filtro.periodo?.inicio ?? null,
      fim: filtro.periodo?.fim ?? null,
    })
    .map((linha) => ({
      demanda_id: linha.demanda_id as string,
      numero: linha.numero as number,
      origem: linha.origem as ProblemaDaDemanda["origem"],
      passo: linha.passo as ProblemaDaDemanda["passo"],
      descricao: linha.descricao as string,
      registrado_em: linha.registrado_em as string,
      ticket_id: linha.ticket_id as number,
      ...(typeof linha.checks_falhos === "string" && { checks_falhos: JSON.parse(linha.checks_falhos) as string[] }),
      ...(typeof linha.comentarios_abertos === "number" && { comentarios_abertos: linha.comentarios_abertos }),
    }));
