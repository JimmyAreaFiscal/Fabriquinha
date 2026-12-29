/**
 * Fitness function: só o Ambiente chama o sbx (CONCEITOS.md §7), pelo GeradorDeAmbientes e pelo AmbienteMicrovm, e todo
 * `sbx create` leva nome, limite de memória e de CPU. O serviço não chama o docker: o Ambiente é uma microVM, o SonarQube é
 * um serviço do Auditor e o scanner roda no host (`sonar-scanner` do PATH). Uma vaga sem limite toma a máquina, e uma sem
 * o nome do slot fica fora do controle do Auditor.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PASTAS = ["src", "pacote-pi", "skills"];
const PASTAS_DO_SBX = ["src/modulos/ambiente/sandboxes/infra/", "src/modulos/ambiente/execucao/infra/microvm/"];
const DESCRICAO_DAS_PASTAS_DO_SBX = PASTAS_DO_SBX.join(" e ");
const CHAMADA_DO_DOCKER = /\bdocker\s+(run|create|exec|start)\b|"docker"/;
const CHAMADA_DO_SBX = /\bsbx\s+(create|run|exec|rm)\b|"sbx"/;
const CRIACAO_DE_VAGA = /\bsbx\s+(?:create|run)\s+-[^\n]*|"(?:create|run)",[^;]*;/g;
const EXIGIDOS_NA_CRIACAO = ["--name", "--memory", "--cpus"];

/** O que há de errado no arquivo `caminho` (relativo à raiz do repositório); lista vazia se nada. */
function problemasDoArquivo(caminho: string, texto: string): string[] {
  if (CHAMADA_DO_DOCKER.test(texto)) return [`${caminho}: o serviço não chama o docker`];
  if (!PASTAS_DO_SBX.some((pasta) => caminho.startsWith(pasta)))
    return CHAMADA_DO_SBX.test(texto) ? [`${caminho}: sbx fora de ${DESCRICAO_DAS_PASTAS_DO_SBX}`] : [];
  return [...texto.matchAll(CRIACAO_DE_VAGA)].flatMap(([criacao]) =>
    EXIGIDOS_NA_CRIACAO.filter((exigido) => !criacao.includes(exigido)).map(
      (faltando) => `${caminho}: criação de vaga sem ${faltando}`,
    ),
  );
}

test("só o Ambiente chama o sbx, toda criação de vaga leva nome, memória e CPU, e ninguém chama o docker", () => {
  const raiz = resolve(import.meta.dirname, "..");
  const achados: string[] = [];
  for (const pasta of PASTAS) {
    for (const arquivo of readdirSync(join(raiz, pasta), { recursive: true, encoding: "utf8" })) {
      if (!/\.(ts|md|sh)$/.test(arquivo) || arquivo.endsWith(".test.ts")) continue;
      achados.push(...problemasDoArquivo(`${pasta}/${arquivo}`, readFileSync(join(raiz, pasta, arquivo), "utf8")));
    }
  }
  assert.deepEqual(achados, []);
});

test("autoteste: acusa sbx create sem limite, sbx fora do Ambiente e docker em qualquer lugar; aceita a criação completa", () => {
  const dentro = `${PASTAS_DO_SBX[0] ?? ""}x.ts`;
  const completa = `sbx create --name a-slot-1 --cpus 1 --memory 1024m shell`;
  assert.deepEqual(problemasDoArquivo(dentro, completa), []);
  for (const pasta of PASTAS_DO_SBX)
    assert.deepEqual(problemasDoArquivo(`${pasta}x.ts`, `executar("sbx", ["exec", nome])`), []);
  assert.deepEqual(problemasDoArquivo(dentro, `["create", "--name", n, "--cpus", "1", "--memory", "1g"];`), []);
  assert.deepEqual(problemasDoArquivo(dentro, `sbx create --name a --cpus 1 shell`), [
    `${dentro}: criação de vaga sem --memory`,
  ]);
  assert.deepEqual(problemasDoArquivo(dentro, `["create", "--name", n, "--memory", "1g"];`), [
    `${dentro}: criação de vaga sem --cpus`,
  ]);
  assert.deepEqual(problemasDoArquivo(dentro, `sbx run --cpus 1 --memory 1g shell`), [
    `${dentro}: criação de vaga sem --name`,
  ]);
  for (const fora of [completa, `executar("sbx", [])`])
    assert.deepEqual(problemasDoArquivo("src/outro.ts", fora), [
      `src/outro.ts: sbx fora de ${DESCRICAO_DAS_PASTAS_DO_SBX}`,
    ]);
  for (const caminho of [dentro, "src/outro.ts"])
    assert.deepEqual(problemasDoArquivo(caminho, `executar("docker", [])`), [
      `${caminho}: o serviço não chama o docker`,
    ]);
});
