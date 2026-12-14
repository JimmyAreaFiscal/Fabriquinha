import assert from "node:assert/strict";
import { test } from "node:test";
import type { DatabaseSync } from "node:sqlite";
import { abrirBancoTemporario } from "../../../../apoio-testes/banco/banco_temporario.ts";
import { relogioFixo } from "../../../shared/nucleo/relogio.ts";
import { consultarInicio } from "./inicio/consulta_inicio.ts";
import { consultarQuantidadeDePendencias } from "./inicio/quantidade_de_pendencias.ts";
import { consultarBoardDeDemandas } from "./demandas/leituras/board_de_demandas.ts";
import { consultarProjeto } from "./projeto/consulta_projeto.ts";
import { contarExecucoesSql } from "../../../../estresse/referencia/contador_de_execucoes_sql.ts";
import { semearVolume } from "../../../../estresse/referencia/semeadura_dos_volumes.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../banco_da_fabriquinha.ts";

const AGORA = "2026-11-12T12:00:00.000Z";
const relogio = relogioFixo(AGORA);
const semSessaoViva = () => undefined;

const LISTAGENS: Record<string, (banco: DatabaseSync) => unknown> = {
  inicio: (banco) =>
    consultarInicio(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), relogio, semSessaoViva),
  contadorDePendencias: (banco) =>
    consultarQuantidadeDePendencias(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogio,
      semSessaoViva,
    ),
  board: (banco) =>
    consultarBoardDeDemandas(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogio,
      semSessaoViva,
    ),
  projetoEmAndamento: (banco) =>
    consultarProjeto(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      "loja",
      { concluidas: false, arquivadas: false, canceladas: false },
      relogio,
      semSessaoViva,
    ),
  projetoComTodas: (banco) =>
    consultarProjeto(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      "loja",
      { concluidas: true, arquivadas: true, canceladas: true },
      relogio,
      semSessaoViva,
    ),
};

async function execucoesSqlDasListagens(demandas: number): Promise<Record<string, number>> {
  const { banco, fechar } = abrirBancoTemporario();
  try {
    semearVolume(banco, { nome: `${String(demandas)} demandas`, demandas, meses: 3 }, new Date(AGORA));
    banco
      .prepare(
        `UPDATE processo_demanda SET estado = 'arquivada'
      WHERE demanda_id IN (
        SELECT demanda_id FROM processo_demanda WHERE estado = 'concluida' LIMIT ?
      )`,
      )
      .run(Math.floor(demandas / 3));
    const execucoesPorListagem: Record<string, number> = {};
    for (const [nome, listar] of Object.entries(LISTAGENS)) {
      execucoesPorListagem[nome] = await contarExecucoesSql(() => Promise.resolve(listar(banco)));
    }
    return execucoesPorListagem;
  } finally {
    fechar();
  }
}

test("as listagens mantêm o mesmo número de execuções SQL com 30 e com 60 demandas", async () => {
  const comTrinta = await execucoesSqlDasListagens(30);
  const comSessenta = await execucoesSqlDasListagens(60);
  assert.deepEqual(comSessenta, comTrinta);
});
