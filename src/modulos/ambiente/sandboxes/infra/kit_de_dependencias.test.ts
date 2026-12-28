import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { garantirKitDeDependencias } from "./kit_de_dependencias.ts";

const base = mkdtempSync(join(tmpdir(), "fabriquinha-kit-"));
const pastaDosKits = join(base, "kits");
const raizGit = join(base, "repo");
const BRANCH_BASE = "principal";
const REF_REMOTA_DA_BASE = `refs/remotes/origin/${BRANCH_BASE}`;
const gitDoClone = (...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Teste", "-c", "user.email=teste@exemplo.com", "-C", raizGit, ...args], {
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
  }).toString();

/** Grava os arquivos no clone, os commita na branch base e os publica na ref remota dela, de onde o Kit lê. */
function commitarNaBranchBase(conteudoPorCaminho: Record<string, string>): void {
  for (const [caminho, conteudo] of Object.entries(conteudoPorCaminho)) {
    mkdirSync(dirname(join(raizGit, caminho)), { recursive: true });
    writeFileSync(join(raizGit, caminho), conteudo);
  }
  gitDoClone("add", ...Object.keys(conteudoPorCaminho));
  gitDoClone("commit", "-q", "-m", Object.keys(conteudoPorCaminho).join(" "));
  gitDoClone("update-ref", REF_REMOTA_DA_BASE, "HEAD");
}
mkdirSync(raizGit);
gitDoClone("init", "-q", "-b", BRANCH_BASE);
commitarNaBranchBase({
  "web/package.json": '{"name":"web"}',
  "web/package-lock.json": "{}",
  "requirements.txt": "requests==2.32.0\n",
});

after(() => {
  rmSync(base, { recursive: true, force: true });
});

const kitDe = (...arquivos_de_dependencias: string[]) =>
  garantirKitDeDependencias(pastaDosKits, {
    nome: "meu-projeto",
    raiz_git: raizGit,
    branch_base: BRANCH_BASE,
    arquivos_de_dependencias,
  });
const arquivoDoKit = (kit: string, nome: string) => readFileSync(join(kit, nome), "utf8");

/** As instruções da receita, com as linhas continuadas (`\` no fim) juntas numa só. */
const instrucoesDaReceita = (kit: string) =>
  arquivoDoKit(kit, "dependencias.dockerfile")
    .replaceAll(/\\\n\s*/g, "")
    .split("\n")
    .filter(Boolean);

test("o Kit mora numa pasta nomeada pelo hash do conteúdo, e o mesmo pedido, até simultâneo, devolve a mesma", async () => {
  const kits = await Promise.all([1, 2, 3].map(() => kitDe("requirements.txt", "web/package.json")));
  const [kit = ""] = kits;
  assert.equal(new Set(kits).size, 1);
  assert.equal(dirname(kit), pastaDosKits);
  assert.match(kit, /[0-9a-f]{64}$/);
  assert.equal(await kitDe("requirements.txt", "web/package.json"), kit);
  assert.deepEqual(
    readdirSync(pastaDosKits).filter((nome) => nome.startsWith("rascunho-")),
    [],
  );
});

test("o arquivo de dependências ou o lockfile que muda gera outro Kit", async () => {
  const antes = await kitDe("web/package.json");
  commitarNaBranchBase({ "web/package.json": '{"name":"web","dependencies":{"zod":"^4"}}' });
  const comOutroArquivo = await kitDe("web/package.json");
  commitarNaBranchBase({ "web/package-lock.json": '{"lockfileVersion":3}' });
  const comOutroLockfile = await kitDe("web/package.json");
  assert.equal(new Set([antes, comOutroArquivo, comOutroLockfile]).size, 3);
});

test("o kit.yaml é um mixin v3 que aponta a receita e põe o venv e o node_modules à frente do PATH", async () => {
  const descritor = arquivoDoKit(await kitDe("requirements.txt"), "kit.yaml");
  assert.ok(descritor.startsWith('# syntax=docker/sandbox-kit:3\nschemaVersion: "3"\nkind: mixin\n'), descritor);
  assert.match(descritor, /default: "\/dependencias\/\.venv\/bin:\/dependencias\/node_modules\/\.bin:.*\/usr\/sbin:/);
  assert.match(descritor, /env: PATH\ndockerfile: dependencias\.dockerfile\n/);
});

for (const [arquivo, comNpm] of [
  ["web/package.json", true],
  ["requirements.txt", false],
] as const)
  test(`a receita do ${arquivo} instala em /dependencias e leva só /out para a vaga, com pids, git, Python e fuso`, async () => {
    const kit = await kitDe(arquivo);
    const instrucoes = instrucoesDaReceita(kit);
    const receita = instrucoes.join("\n");
    assert.deepEqual(
      instrucoes.filter((instrucao) => instrucao.startsWith("FROM ")),
      ["FROM node:22-trixie-slim AS build", "FROM scratch"],
    );
    assert.ok(instrucoes.includes("COPY --from=build /out /"), receita);
    assert.ok(instrucoes.includes("ENV TZ=America/Sao_Paulo"), receita);
    assert.ok(instrucoes.includes("RUN uv venv --seed --python 3.11 .venv"), receita);
    for (const trecho of [
      "/out/fabriquinha/pids",
      "/out/etc/gitconfig",
      "directory = *",
      "chown -R 1000:1000 /out/dependencias /out/fabriquinha",
    ])
      assert.ok(receita.includes(trecho), `falta ${trecho} em: ${receita}`);
    assert.equal(instrucoes.includes("RUN npm ci"), comNpm);
    assert.equal(receita.includes("playwright install --with-deps chromium"), comNpm);
    assert.equal(instrucoes.includes("RUN uv pip install --python .venv/bin/python -r requirements.txt"), !comNpm);
  });

test("recusa o arquivo que não entende, o repetido, o que não existe e o package.json sem package-lock.json", async () => {
  await assert.rejects(kitDe("Dockerfile"), /não suportados/);
  await assert.rejects(kitDe("requirements.txt", "outra/requirements.txt"), /não suportados/);
  await assert.rejects(kitDe("api/requirements.txt"), /api\/requirements.txt não existe/);
  commitarNaBranchBase({ "sem-lock/package.json": '{"name":"sem-lock"}' });
  await assert.rejects(kitDe("sem-lock/package.json"), /não tem package-lock.json/);
});

test("lê as dependências de origin/<branch_base>: a cópia de trabalho e a branch local atrás ou à frente não mudam o Kit", async () => {
  const daRefRemota = await kitDe("requirements.txt");
  const commitDaRefRemota = gitDoClone("rev-parse", REF_REMOTA_DA_BASE).trim();
  writeFileSync(join(raizGit, "requirements.txt"), "requests==9.9.9\n");
  mkdirSync(join(raizGit, "so-na-copia"), { recursive: true });
  writeFileSync(join(raizGit, "so-na-copia", "requirements.txt"), "six\n");
  assert.equal(await kitDe("requirements.txt"), daRefRemota);
  await assert.rejects(
    kitDe("so-na-copia/requirements.txt"),
    /so-na-copia\/requirements.txt não existe em origin\/principal/,
  );
  gitDoClone("commit", "-q", "-am", "só na branch local");
  assert.equal(await kitDe("requirements.txt"), daRefRemota);
  gitDoClone("update-ref", REF_REMOTA_DA_BASE, "HEAD");
  gitDoClone("reset", "-q", "--hard", commitDaRefRemota);
  assert.notEqual(await kitDe("requirements.txt"), daRefRemota);
});
