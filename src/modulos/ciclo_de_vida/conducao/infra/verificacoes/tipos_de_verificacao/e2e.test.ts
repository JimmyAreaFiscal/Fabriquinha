import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { AmbienteHostLocal } from "../../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  comandoQueEscreveDiretorioAtual,
  comandoQueEscreveTextoNaSaida,
  comandoQueSaiComCodigo,
} from "../../../../../comandos_de_shell_para_teste.ts";
import { VerificacaoE2E } from "./e2e.ts";

const ambiente = new AmbienteHostLocal();
const worktree = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-e2e-")));
after(() => {
  rmSync(worktree, { recursive: true, force: true });
});
mkdirSync(join(worktree, "back"));

const e2e = (build: string, execucao: string) =>
  new VerificacaoE2E({ caminho_linguagem: "back", comando_build: build, comando_execucao: execucao, codigo_falha: 7 });

test("build e execução com saída 0 passam, na pasta da linguagem, com um log para cada", async () => {
  const resultado = await e2e(comandoQueEscreveDiretorioAtual(), comandoQueEscreveTextoNaSaida("rodou")).executar({
    ambiente,
    worktree,
  });

  assert.equal(resultado.tipo, "passou");
  const logs = resultado.relatorio?.logs ?? [];
  assert.deepEqual(
    logs.map((l) => l.nome),
    ["e2e-back-build.log", "e2e-back.log"],
  );
  assert.equal(realpathSync(logs[0]?.texto.trim() ?? ""), realpathSync(join(worktree, "back")));
  assert.equal(logs[1]?.texto.trim(), "rodou");
});

test("só o codigo_falha reprova a execução; outro código é falha de infraestrutura", async () => {
  const SAIDA_ZERO = comandoQueSaiComCodigo(0);
  const comandoQueReprova = `${comandoQueEscreveTextoNaSaida("falhou")}; ${comandoQueSaiComCodigo(7)}`;
  const reprovada = await e2e(SAIDA_ZERO, comandoQueReprova).executar({ ambiente, worktree });
  assert.equal(reprovada.tipo, "reprovacao");
  assert.deepEqual(
    { ...reprovada, log: reprovada.log.trim() },
    { tipo: "reprovacao", motivo: `${comandoQueReprova} saiu com código 7`, log: "falhou" },
  );
  const saidaNove = comandoQueSaiComCodigo(9);
  assert.deepEqual(await e2e(SAIDA_ZERO, saidaNove).executar({ ambiente, worktree }), {
    tipo: "falha_infraestrutura",
    causa: "comando_ausente",
    motivo: `${saidaNove} saiu com código inesperado 9`,
  });
});

test("a falha da execução aponta o log da execução", async () => {
  const registro = await e2e("true", "exit 7").coletar({ ambiente, worktree });

  assert.equal(registro.falhas[0]?.classe === "tecnica" && registro.falhas[0].log, "e2e-back.log");
});

test("build com saída diferente de 0 reprova e a execução não roda; o tipo é e2e", async () => {
  const verificacao = e2e(comandoQueSaiComCodigo(2), comandoQueEscreveTextoNaSaida("rodou"));
  const registro = await verificacao.coletar({ ambiente, worktree });

  assert.equal(verificacao.tipo, "e2e");
  assert.equal(registro.tipo, "execucao_testes");
  assert.equal(registro.passou, false);
  assert.equal(registro.logs.length, 1);
  assert.equal(registro.falhas[0]?.classe === "tecnica" && registro.falhas[0].log, "e2e-back-build.log");
});
