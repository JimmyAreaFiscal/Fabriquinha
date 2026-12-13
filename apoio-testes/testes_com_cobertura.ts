/**
 * Roda a suíte unitária com a trava de 100% de cobertura. O código da Plataforma do outro sistema operacional nunca
 * executa no host, então fica fora da conta: `posix.ts` no Windows e `windows.ts` no POSIX.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { rodandoNoWindows } from "./rodando_no_windows.ts";

const PLATAFORMA_DO_OUTRO_SISTEMA = rodandoNoWindows ? "posix.ts" : "windows.ts";

const argumentos = [
  "--disable-warning=ExperimentalWarning",
  "--import",
  "./apoio-testes/harness_do_teste.ts",
  "--test",
  "--experimental-test-coverage",
  "--test-coverage-exclude=**/*.test.ts",
  "--test-coverage-exclude=e2e/**",
  "--test-coverage-exclude=apoio-testes/**",
  "--test-coverage-exclude=pacote-pi/bin/**",
  `--test-coverage-exclude=**/infra/plataforma/${PLATAFORMA_DO_OUTRO_SISTEMA}`,
  "--test-coverage-lines=100",
  "--test-coverage-branches=100",
  "--test-coverage-functions=100",
  "--test-reporter=spec",
  "--test-reporter-destination=stdout",
  "--test-reporter=lcov",
  "--test-reporter-destination=coverage/lcov.info",
  "--test-reporter=./apoio-testes/reporter_de_anotacoes_do_github.ts",
  "--test-reporter-destination=stderr",
  "src/**/*.test.ts",
  "pacote-pi/**/*.test.ts",
  "estresse/referencia/*.test.ts",
];

mkdirSync("coverage", { recursive: true });
process.exitCode = spawnSync(process.execPath, argumentos, { stdio: "inherit" }).status ?? 1;
