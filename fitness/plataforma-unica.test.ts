/**
 * Fitness function: só a Plataforma (src/shared/infra/plataforma/) conhece o sistema operacional do host. Fora dela, o
 * código de produção não usa `process.platform`, `/bin/sh`, `process.kill(-` nem `xdg-open`; tudo passa pela Plataforma.
 * Os testes ficam de fora nesta demanda.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PASTAS_DE_PRODUCAO_VARRIDAS = ["src", "pacote-pi", "skills"];
const PASTA_DA_PLATAFORMA = "src/shared/infra/plataforma/";
const USO_PROIBIDO = /process\.platform|\/bin\/sh|process\.kill\(-|xdg-open/;

/** Uma entrada `arquivo:linha` por uso proibido no arquivo `caminho` (relativo à raiz do repositório). */
function usosProibidosDoArquivo(caminho: string, texto: string): string[] {
  if (caminho.startsWith(PASTA_DA_PLATAFORMA)) return [];
  return texto
    .split("\n")
    .flatMap((linha, indice) => (USO_PROIBIDO.test(linha) ? [`${caminho}:${String(indice + 1)}`] : []));
}

test("só a Plataforma usa process.platform, /bin/sh, process.kill(- e xdg-open", () => {
  const raiz = resolve(import.meta.dirname, "..");
  const achados: string[] = [];
  for (const pasta of PASTAS_DE_PRODUCAO_VARRIDAS) {
    for (const arquivo of readdirSync(join(raiz, pasta), { recursive: true, encoding: "utf8" })) {
      if (!arquivo.endsWith(".ts") || arquivo.endsWith(".test.ts") || arquivo.includes("node_modules")) continue;
      achados.push(...usosProibidosDoArquivo(`${pasta}/${arquivo}`, readFileSync(join(raiz, pasta, arquivo), "utf8")));
    }
  }
  assert.deepEqual(achados, []);
});

test("autoteste: aponta arquivo e linha de cada uso proibido e aceita a pasta da Plataforma", () => {
  const texto =
    "const a = 1;\nif (process.platform === 'win32') {}\nspawn('/bin/sh');\nprocess.kill(-pid);\nexec('xdg-open')";
  assert.deepEqual(usosProibidosDoArquivo("src/x.ts", texto), ["src/x.ts:2", "src/x.ts:3", "src/x.ts:4", "src/x.ts:5"]);
  assert.deepEqual(usosProibidosDoArquivo(`${PASTA_DA_PLATAFORMA}posix.ts`, texto), []);
  assert.deepEqual(usosProibidosDoArquivo("src/y.ts", "const b = 2;"), []);
});
