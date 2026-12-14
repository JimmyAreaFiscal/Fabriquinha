import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ComandoRodado } from "../../../../evidencias/publico.ts";
import { Projeto } from "../../../../../demandas/publico.ts";
import { AmbienteHostLocal } from "../../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  comandoQueEscreveDiretorioAtual,
  comandoQueEscreveTextoNaSaida,
  comandoQueImprimeVariavelDeAmbiente,
  comandoQueSaiComCodigo,
} from "../../../../../comandos_de_shell_para_teste.ts";
import { VerificacaoDeFitness } from "./fitness.ts";

const ambiente = new AmbienteHostLocal();
const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-fitness-")));
after(() => {
  rmSync(worktree, { recursive: true, force: true });
});

const verificacao = (fitness: { nome: string; comando: string }[]) =>
  new VerificacaoDeFitness(
    Projeto.parse({
      nome: "loja",
      branch_base: "main",
      chave_sonarqube: "loja",
      raiz_git: join(worktree, "repositorio-inexistente"),
      hospedagem: "github",
      verificacoes: { fitness: fitness.map((f) => ({ ...f, descricao: "d" })), linguagens: [] },
    }),
  );

test("fitness aprova com saída 0 e roda cada comando na worktree", async () => {
  const ok = await verificacao([
    { nome: "a", comando: comandoQueEscreveDiretorioAtual() },
    { nome: "b", comando: comandoQueSaiComCodigo(0) },
  ]).coletar({ ambiente, worktree });

  assert.equal(ok.tipo, "matriz_fitness");
  assert.equal(ok.passou, true);
  assert.equal(realpathSync(ok.logs[0]?.texto.trim() ?? ""), worktree);
  const { linhas } = ok.dados as { linhas: unknown[] };
  assert.equal(linhas.length, 2);
  assert.deepEqual(
    linhas.map((l) => ComandoRodado.parse(l).log),
    ok.logs.map((l) => l.nome),
  );
});

test("fitness com saída 1 reprova tecnicamente", async () => {
  const ruim = await verificacao([{ nome: "a", comando: comandoQueSaiComCodigo(1) }]).coletar({ ambiente, worktree });

  assert.equal(ruim.passou, false);
  assert.deepEqual(ruim.falhas, [
    { classe: "tecnica", motivo: "exit 1 saiu com código 1", comando: "exit 1", log: "a.log" },
  ]);
});

test("executar: fitness reprovada devolve reprovacao com o motivo e o log; o tipo é fitness", async () => {
  const comando = `${comandoQueEscreveTextoNaSaida("quebrou")}; ${comandoQueSaiComCodigo(1)}`;
  const fitness = verificacao([{ nome: "a", comando }]);

  assert.equal(fitness.tipo, "fitness");
  const resultado = await fitness.executar({ ambiente, worktree });
  assert.equal(resultado.tipo, "reprovacao");
  assert.deepEqual(
    { ...resultado, log: resultado.log.trim() },
    { tipo: "reprovacao", motivo: `${comando} saiu com código 1`, log: "quebrou" },
  );
});

test("o ambiente dos comandos não leva credenciais", async () => {
  process.env.SONAR_TOKEN = "segredo";
  const v = await verificacao([{ nome: "a", comando: comandoQueImprimeVariavelDeAmbiente("SONAR_TOKEN") }]).coletar({
    ambiente,
    worktree,
  });
  assert.equal(v.logs[0]?.texto.trim(), "");
});
