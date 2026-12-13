/**
 * Fitness function: só a Plataforma (src/shared/infra/plataforma/) conhece o sistema operacional do host. Fora dela, o
 * código de produção não usa `process.platform`, `/bin/sh`, `process.kill(-` nem `xdg-open`; tudo passa pela Plataforma.
 * Os testes de `src/modulos/` também não usam `/bin/sh`, `process.kill(-`, `chmod` nem `xdg-open`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PASTAS_DE_PRODUCAO_VARRIDAS = ["src", "pacote-pi", "skills"];
const PASTA_DA_PLATAFORMA = "src/shared/infra/plataforma/";
const PASTA_DOS_TESTES_VARRIDOS = "src/modulos";
const USO_PROIBIDO_NA_PRODUCAO = /process\.platform|\/bin\/sh|process\.kill\(-|xdg-open/;
const USO_PROIBIDO_NOS_TESTES = /\/bin\/sh|process\.kill\(-|\bchmod|xdg-open/;

/** Uma entrada `arquivo:linha` por linha de `texto` que casa `usoProibido`; a pasta da Plataforma é isenta. */
function usosProibidosDoArquivo(
  caminho: string,
  texto: string,
  usoProibido: RegExp = USO_PROIBIDO_NA_PRODUCAO,
): string[] {
  if (caminho.startsWith(PASTA_DA_PLATAFORMA)) return [];
  return texto
    .split("\n")
    .flatMap((linha, indice) => (usoProibido.test(linha) ? [`${caminho}:${String(indice + 1)}`] : []));
}

function arquivosTs(raiz: string, pasta: string): string[] {
  return readdirSync(join(raiz, pasta), { recursive: true, encoding: "utf8" }).filter(
    (arquivo) => arquivo.endsWith(".ts") && !arquivo.includes("node_modules"),
  );
}

test("só a Plataforma usa process.platform, /bin/sh, process.kill(- e xdg-open", () => {
  const raiz = resolve(import.meta.dirname, "..");
  const achados: string[] = [];
  for (const pasta of PASTAS_DE_PRODUCAO_VARRIDAS) {
    for (const arquivo of arquivosTs(raiz, pasta)) {
      if (arquivo.endsWith(".test.ts")) continue;
      achados.push(...usosProibidosDoArquivo(`${pasta}/${arquivo}`, readFileSync(join(raiz, pasta, arquivo), "utf8")));
    }
  }
  assert.deepEqual(achados, []);
});

test("os testes de src/modulos não usam /bin/sh, process.kill(-, chmod nem xdg-open", () => {
  const raiz = resolve(import.meta.dirname, "..");
  const achados: string[] = [];
  for (const arquivo of arquivosTs(raiz, PASTA_DOS_TESTES_VARRIDOS)) {
    if (!arquivo.endsWith(".test.ts")) continue;
    const caminho = `${PASTA_DOS_TESTES_VARRIDOS}/${arquivo}`;
    achados.push(
      ...usosProibidosDoArquivo(caminho, readFileSync(join(raiz, caminho), "utf8"), USO_PROIBIDO_NOS_TESTES),
    );
  }
  assert.deepEqual(achados, []);
});

test("autoteste: aponta arquivo e linha de cada uso proibido e aceita a pasta da Plataforma", () => {
  const texto =
    "const a = 1;\nif (process.platform === 'win32') {}\nspawn('/bin/sh');\nprocess.kill(-pid);\nexec('xdg-open')";
  assert.deepEqual(usosProibidosDoArquivo("src/x.ts", texto), ["src/x.ts:2", "src/x.ts:3", "src/x.ts:4", "src/x.ts:5"]);
  assert.deepEqual(usosProibidosDoArquivo(`${PASTA_DA_PLATAFORMA}posix.ts`, texto), []);
  assert.deepEqual(usosProibidosDoArquivo("src/y.ts", "const b = 2;"), []);
  const textoDeTeste = "const a = 1;\nspawn('/bin/sh');\nprocess.kill(-pid);\nchmodSync(x, 0o755);\nexec('xdg-open')";
  assert.deepEqual(usosProibidosDoArquivo("src/modulos/x.test.ts", textoDeTeste, USO_PROIBIDO_NOS_TESTES), [
    "src/modulos/x.test.ts:2",
    "src/modulos/x.test.ts:3",
    "src/modulos/x.test.ts:4",
    "src/modulos/x.test.ts:5",
  ]);
});
