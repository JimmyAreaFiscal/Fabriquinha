import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { relogioFixo } from "../nucleo/relogio.ts";
import { anotar, logDaOperacao, logsDeOperacaoDaDemanda, noLog } from "./registro.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-registro-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

test("logDaOperacao: cria execucoes e devolve o <nome>.log dela", () => {
  assert.equal(logDaOperacao(raiz, "encerramento-I-1"), join(raiz, "execucoes", "encerramento-I-1.log"));
  assert.equal(existsSync(join(raiz, "execucoes")), true);
});

test("anotar e noLog escrevem a hora do Relogio injetado", (t) => {
  const log = join(raiz, "anotar.log");
  const relogio = relogioFixo("2026-05-01T12:00:00.000Z");
  anotar(log, "começou", relogio);
  assert.equal(readFileSync(log, "utf8"), "2026-05-01T12:00:00.000Z começou\n");

  const erro = t.mock.method(console, "error", () => undefined);
  noLog("falhou", relogio);
  assert.deepEqual(erro.mock.calls[0]?.arguments, ["2026-05-01T12:00:00.000Z fabriquinha:", "falhou"]);
});

test("logsDeOperacaoDaDemanda: só os .log com o sufixo da demanda, sem confundir I-1 com I-11 nem pegar .json ou pastas", () => {
  const outra = mkdtempSync(join(tmpdir(), "fabriquinha-registro-"));
  try {
    assert.deepEqual(logsDeOperacaoDaDemanda(outra, "I-1"), []);
    mkdirSync(join(outra, "execucoes", "E-1"), { recursive: true });
    mkdirSync(join(outra, "execucoes", "encerramento-I-1.log.d"));
    const nomes = [
      "encerramento-I-1.log",
      "planejamento-I-1.log",
      "encerramento-I-1.R2.log",
      "encerramento-I-11.log",
      "encerramento-I-1.json",
      "encerramento-I-1.log.zst",
      "I-1.log",
    ];
    for (const nome of nomes) writeFileSync(join(outra, "execucoes", nome), "x");
    assert.deepEqual(
      logsDeOperacaoDaDemanda(outra, "I-1"),
      ["encerramento-I-1.log", "encerramento-I-1.R2.log", "planejamento-I-1.log"].map((nome) =>
        join(outra, "execucoes", nome),
      ),
    );
  } finally {
    rmSync(outra, { recursive: true, force: true });
  }
});
