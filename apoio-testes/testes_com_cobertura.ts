/**
 * Roda a suíte unitária com a trava de 100% de cobertura. O código da Plataforma do outro sistema operacional nunca
 * executa no host, então fica fora da conta: `posix.ts` no Windows e `windows.ts` no POSIX.
 * No Windows, também ficam fora os arquivos que só os testes com o docker falso ou com o pi falso de prompt de várias
 * linhas cobrem por inteiro: esses testes são pulados lá (sandboxes não suportados no Windows), e o Linux segue
 * exigindo 100% deles.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { rodandoNoWindows } from "./rodando_no_windows.ts";

const PLATAFORMA_DO_OUTRO_SISTEMA = rodandoNoWindows ? "posix.ts" : "windows.ts";

const ARQUIVOS_COBERTOS_SO_POR_TESTES_PULADOS_NO_WINDOWS = [
  "src/modulos/ambiente/execucao/aplicacao/gestao_de_ambientes.ts",
  "src/modulos/ambiente/execucao/infra/container/ambiente_container.ts",
  "src/modulos/ambiente/redes/nucleo/regras_de_rede.ts",
  "src/modulos/ambiente/sandboxes/aplicacao/conjunto_de_sandboxes.ts",
  "src/modulos/ambiente/sandboxes/infra/credenciais_dos_agentes.ts",
  "src/modulos/ambiente/sandboxes/infra/gerador_de_ambientes.ts",
  "src/modulos/ciclo_de_vida/conducao/aplicacao/devolucao_do_ambiente.ts",
  "src/modulos/ciclo_de_vida/conducao/aplicacao/encerrar_rodada/encerramento_rodada.ts",
  "src/modulos/ciclo_de_vida/conducao/aplicacao/execucao/execucao_demanda.ts",
  "src/modulos/ciclo_de_vida/despacho/aplicacao/despacho.ts",
  "src/modulos/repositorio/commits/infra/commit.ts",
  "src/modulos/repositorio/espaco_de_trabalho/infra/worktree.ts",
  "src/modulos/sessoes/execucao/aplicacao/motor_das_sessoes.ts",
  "src/server/system/api/ambientes/consulta_ambientes.ts",
  "src/server/system/api/configuracao/configuracao.ts",
];

const exclusoesDoWindows = rodandoNoWindows
  ? ARQUIVOS_COBERTOS_SO_POR_TESTES_PULADOS_NO_WINDOWS.map((arquivo) => `--test-coverage-exclude=${arquivo}`)
  : [];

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
  ...exclusoesDoWindows,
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
