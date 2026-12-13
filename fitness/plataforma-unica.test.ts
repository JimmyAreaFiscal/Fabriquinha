/**
 * Fitness function: só a Plataforma (src/shared/infra/plataforma/) conhece o sistema operacional do host. Em todo o
 * repositório, testes inclusive, ninguém fora dela usa `process.platform`, `/bin/sh`, `process.kill(-` nem `xdg-open`;
 * tudo passa pela Plataforma. Os testes de `src/modulos/` também não usam `chmod`.
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { test } from "node:test";

const PASTA_DA_PLATAFORMA = "src/shared/infra/plataforma/";
const PASTA_DOS_TESTES_SEM_CHMOD = "src/modulos/";
const ESTA_FITNESS = "fitness/plataforma-unica.test.ts";
const PASTAS_IGNORADAS = new Set(["node_modules", "coverage", ".git", ".scannerwork", "test-results", "bin"]);
const EXTENSOES_DE_CODIGO = /\.(?:ts|tsx|js|mjs|cjs)$/;
const USO_PROIBIDO = /process\.platform|\/bin\/sh|process\.kill\(-|xdg-open/;
const USO_PROIBIDO_NOS_TESTES_DE_MODULOS = /process\.platform|\/bin\/sh|process\.kill\(-|\bchmod|xdg-open/;

/** Uma entrada `arquivo:linha` por linha de `texto` que casa `usoProibido`; a pasta da Plataforma é isenta. */
function usosProibidosDoArquivo(caminho: string, texto: string, usoProibido: RegExp = USO_PROIBIDO): string[] {
  if (caminho.startsWith(PASTA_DA_PLATAFORMA)) return [];
  return texto
    .split("\n")
    .flatMap((linha, indice) => (usoProibido.test(linha) ? [`${caminho}:${String(indice + 1)}`] : []));
}

function usoProibidoDoArquivo(caminho: string): RegExp {
  const ehTesteDeModulo = caminho.startsWith(PASTA_DOS_TESTES_SEM_CHMOD) && caminho.endsWith(".test.ts");
  return ehTesteDeModulo ? USO_PROIBIDO_NOS_TESTES_DE_MODULOS : USO_PROIBIDO;
}

function arquivosDeCodigoDoRepositorio(raiz: string): string[] {
  return readdirSync(raiz, { recursive: true, encoding: "utf8" })
    .map((caminho) => caminho.replaceAll("\\", "/"))
    .filter((caminho) => EXTENSOES_DE_CODIGO.test(caminho) && caminho !== ESTA_FITNESS)
    .filter((caminho) => !caminho.split("/").some((parte) => PASTAS_IGNORADAS.has(parte)));
}

test("só a Plataforma usa process.platform, /bin/sh, process.kill(- e xdg-open, testes inclusive", () => {
  const raiz = resolve(import.meta.dirname, "..");
  const achados = arquivosDeCodigoDoRepositorio(raiz).flatMap((caminho) =>
    usosProibidosDoArquivo(caminho, readFileSync(join(raiz, caminho), "utf8"), usoProibidoDoArquivo(caminho)),
  );
  assert.deepEqual(achados, []);
});

test("autoteste: aponta arquivo e linha de cada uso proibido e aceita a pasta da Plataforma", () => {
  const texto =
    "const a = 1;\nif (process.platform === 'win32') {}\nspawn('/bin/sh');\nprocess.kill(-pid);\nexec('xdg-open')";
  assert.deepEqual(usosProibidosDoArquivo("src/x.ts", texto), ["src/x.ts:2", "src/x.ts:3", "src/x.ts:4", "src/x.ts:5"]);
  assert.deepEqual(usosProibidosDoArquivo("e2e/apoio.ts", texto), [
    "e2e/apoio.ts:2",
    "e2e/apoio.ts:3",
    "e2e/apoio.ts:4",
    "e2e/apoio.ts:5",
  ]);
  assert.deepEqual(usosProibidosDoArquivo(`${PASTA_DA_PLATAFORMA}posix.ts`, texto), []);
  assert.deepEqual(usosProibidosDoArquivo("src/y.ts", "const b = 2;"), []);
  assert.equal(usoProibidoDoArquivo("src/x.test.ts"), USO_PROIBIDO);
  const textoDeTeste = "const a = 1;\nspawn('/bin/sh');\nprocess.kill(-pid);\nchmodSync(x, 0o755);\nexec('xdg-open')";
  const caminhoDeTesteDeModulo = "src/modulos/x.test.ts";
  assert.deepEqual(
    usosProibidosDoArquivo(caminhoDeTesteDeModulo, textoDeTeste, usoProibidoDoArquivo(caminhoDeTesteDeModulo)),
    [
      `${caminhoDeTesteDeModulo}:2`,
      `${caminhoDeTesteDeModulo}:3`,
      `${caminhoDeTesteDeModulo}:4`,
      `${caminhoDeTesteDeModulo}:5`,
    ],
  );
});
