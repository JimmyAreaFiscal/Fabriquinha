import assert from "node:assert/strict";
import { test } from "node:test";
import { linhasDeFalha } from "./linhas_de_falha.ts";

test("reporter spec: traz o bloco de falhas sem a pilha interna do node e sem o fim do bloco", () => {
  const log = [
    "✔ passou (0.4ms)",
    "ℹ tests 2",
    "ℹ fail 1",
    "✖ failing tests:",
    "",
    "test at src/x.test.ts:12:3",
    "✖ confere o total (1.2ms)",
    "  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
    "",
    "  1 !== 2",
    "",
    "      at TestContext.<anonymous> (file:///app/src/x.test.ts:13:10)",
    "      at Test.runInAsyncScope (node:async_hooks:211:14)",
    "      at Test.run (node:internal/test_runner/test:1047:25)",
    "",
    "test at src/y.test.ts:5:1",
    "✖ outro teste (0.1ms)",
    "  Error: falhou",
    "ℹ start of coverage report",
    "ℹ file | line % | branch % | funcs % | uncovered lines",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    [
      "test at src/x.test.ts:12:3",
      "✖ confere o total (1.2ms)",
      "  AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:",
      "  1 !== 2",
      "      at TestContext.<anonymous> (file:///app/src/x.test.ts:13:10)",
    ].join("\n"),
    ["test at src/y.test.ts:5:1", "✖ outro teste (0.1ms)", "  Error: falhou"].join("\n"),
  ]);
});

test("reporter spec: bloco que vai até o fim do log e linhas soltas antes do primeiro teste", () => {
  const log = ["✖ failing tests:", "solta", "test at a.test.ts:1:1", "✖ a (1ms)"].join("\n");
  assert.deepEqual(linhasDeFalha(log), ["test at a.test.ts:1:1\n✖ a (1ms)"]);
});

test("cobertura: traz o limiar e só as linhas da tabela abaixo de 100%", () => {
  const log = [
    "Error: 99.98% branch coverage does not meet threshold of 100%.",
    "ℹ start of coverage report",
    "ℹ file          | line % | branch % | funcs % | uncovered lines",
    "ℹ src           |        |          |         |",
    "ℹ  a.ts         | 100.00 |   100.00 |  100.00 |",
    "ℹ  b.ts         | 100.00 |    90.00 |  100.00 | 10-12",
    "ℹ  c.ts         |  80.00 |   100.00 |  100.00 | 3",
    "ℹ  d.ts         | 100.00 |   100.00 |   50.00 | 7",
    "ℹ all files     |  99.98 |    99.98 |  100.00 |",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    "Error: 99.98% branch coverage does not meet threshold of 100%.",
    "b.ts         | 100.00 |    90.00 |  100.00 | 10-12",
    "c.ts         |  80.00 |   100.00 |  100.00 | 3",
    "d.ts         | 100.00 |   100.00 |   50.00 | 7",
    "all files     |  99.98 |    99.98 |  100.00 |",
  ]);
});

test("cobertura: sem a linha do limiar, a tabela não é falha", () => {
  const log = "ℹ  b.ts         | 100.00 |    90.00 |  100.00 | 10-12";
  assert.deepEqual(linhasDeFalha(log), []);
});

test("TAP: traz o not ok com location e error, sem o resumo nem a pilha", () => {
  const log = [
    "TAP version 13",
    "# Subtest: passa",
    "ok 1 - passa",
    "  ---",
    "  duration_ms: 0.5",
    "  ...",
    "not ok 3 - nenhum export sem importador",
    "  ---",
    "  duration_ms: 1.2",
    "  location: '/app/fitness/exports.test.ts:5:1'",
    "  failureType: 'testCodeFailure'",
    "  error: |-",
    "    sobrando: src/a.ts",
    "    chave: valor",
    "  code: 'ERR_ASSERTION'",
    "  stack: |-",
    "    at Test.run (node:internal/test_runner/test:1047:25)",
    "  ...",
    "# tests 3",
    "# pass 2",
    "# fail 1",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    [
      "not ok 3 - nenhum export sem importador",
      "location: '/app/fitness/exports.test.ts:5:1'",
      "error: |-",
      "sobrando: src/a.ts",
      "chave: valor",
    ].join("\n"),
  ]);
});

test("TAP: not ok sem bloco YAML traz só a linha", () => {
  assert.deepEqual(linhasDeFalha("not ok 1 - x\nok 2 - y\n# fail 1"), ["not ok 1 - x"]);
});

test("tsc: traz cada erro com arquivo, linha e código", () => {
  const log = [
    "src/a.ts(10,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/b.ts:3:7 - error TS2304: Cannot find name 'x'.",
    "Found 2 errors.",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    "src/a.ts(10,5): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/b.ts:3:7 - error TS2304: Cannot find name 'x'.",
  ]);
});

test("eslint: traz cada erro com arquivo, linha e regra", () => {
  const log = [
    "> eslint .",
    "/app/src/a.ts",
    "  10:5  error    Unexpected any  @typescript-eslint/no-explicit-any",
    "  12:1  warning  Unused         no-unused-vars",
    "",
    "✖ 2 problems (1 error, 1 warning)",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    "/app/src/a.ts 10:5  error    Unexpected any  @typescript-eslint/no-explicit-any",
    "/app/src/a.ts 12:1  warning  Unused         no-unused-vars",
  ]);
});

test("prettier: traz cada arquivo apontado e não o resumo", () => {
  const log = [
    "Checking formatting...",
    "[warn] src/b.ts",
    "[warn] src/c.ts",
    "[warn] Code style issues found in 2 files. Run Prettier with --write to fix.",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), ["[warn] src/b.ts", "[warn] src/c.ts"]);
});

test("Playwright: traz título e arquivo:linha:coluna com a primeira linha do erro", () => {
  const log = [
    "  1 failed",
    "  1) [chromium] › e2e/x.spec.ts:20:5 › mostra o cartão ──────────────────",
    "",
    "    Error: expect(locator).toBeVisible()",
    "",
    "    Locator: getByText('cartão')",
    "  2) e2e/y.spec.ts:8:3 › sem projeto",
    "    Error: segundo",
    "  3) [firefox] › e2e/z.spec.ts:1:1 › no fim do log",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    "1) [chromium] › e2e/x.spec.ts:20:5 › mostra o cartão\nError: expect(locator).toBeVisible()",
    "2) e2e/y.spec.ts:8:3 › sem projeto\nError: segundo",
    "3) [firefox] › e2e/z.spec.ts:1:1 › no fim do log",
  ]);
});

test("pytest: traz a linha FAILED inteira", () => {
  const log = [
    "tests/test_y.py::test_z FAILED",
    "FAILED tests/test_y.py::test_z - AssertionError: assert 1 == 2",
    "1 failed, 3 passed in 0.12s",
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), ["FAILED tests/test_y.py::test_z - AssertionError: assert 1 == 2"]);
});

test("log do GitHub Actions (--log-failed): ignora job, passo e data de cada linha e traz as falhas e os ##[error]", () => {
  const linha = (texto: string) => `windows\tRun tests\t2026-12-13T10:00:00.1234567Z ${texto}`;
  const log = [
    linha("ℹ tests 2"),
    linha("✖ failing tests:"),
    linha("test at src/x.test.ts:12:3"),
    linha("✖ confere o total (1.2ms)"),
    linha("ℹ pass 1"),
    linha("##[error]Process completed with exit code 1."),
  ].join("\n");
  assert.deepEqual(linhasDeFalha(log), [
    "test at src/x.test.ts:12:3\n✖ confere o total (1.2ms)",
    "Process completed with exit code 1.",
  ]);
});

test("log do Azure DevOps: ignora a data de cada linha e traz as linhas ##[error], inclusive com BOM", () => {
  const log = [
    "### Run tests",
    "﻿2026-12-13T10:00:00.1234567Z src/a.ts(3,5): error TS2322: tipo errado",
    "2026-12-13T10:00:01.0000000Z ##[error]Cmd.exe exited with code '1'.",
  ].join("\r\n");
  assert.deepEqual(linhasDeFalha(log), ["src/a.ts(3,5): error TS2322: tipo errado", "Cmd.exe exited with code '1'."]);
});

test("formato não reconhecido devolve lista vazia", () => {
  assert.deepEqual(linhasDeFalha("test result: FAILED. 0 passed; 1 failed\r\nerror: test failed"), []);
});
