import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, test } from "node:test";
import { garantirKitDaImagemBase, garantirKitDaVaga } from "./kit_da_vaga.ts";

const pastaDosKits = mkdtempSync(join(tmpdir(), "fabriquinha-kit-da-vaga-"));
after(() => {
  rmSync(pastaDosKits, { recursive: true, force: true });
});

const linhasDoKit = async (portaDaApi: number, destinosDeRede: string[]) =>
  readFileSync(join(await garantirKitDaVaga(pastaDosKits, portaDaApi, destinosDeRede), "kit.yaml"), "utf8").split("\n");

test("o Kit da vaga a mantém viva sem sessão e libera só a porta da API e os destinos da Configuração", async () => {
  const linhas = await linhasDoKit(4999, ["api.anthropic.com:443", "pypi.org:443"]);
  assert.ok(linhas.includes("  - type: com.docker.sandbox/long-running@1"));
  assert.ok(linhas.includes("  - type: com.docker.sandbox/network-policy@1"));
  assert.deepEqual(linhas.slice(linhas.indexOf("        allow:") + 1).filter(Boolean), [
    '          - "localhost:4999"',
    '          - "api.anthropic.com:443"',
    '          - "pypi.org:443"',
  ]);
});

test("o Kit da vaga guarda o Docker interno num volume, que mantém as imagens entre as demandas do slot", async () => {
  const linhas = await linhasDoKit(4999, []);
  const inicioDoVolume = linhas.indexOf("  - type: com.docker.sandbox/volume@1");
  assert.deepEqual(linhas.slice(inicioDoVolume, inicioDoVolume + 4), [
    "  - type: com.docker.sandbox/volume@1",
    "    config:",
    "      path: /var/lib/docker",
    "      size: 40g",
  ]);
});

test("o Kit da imagem base é um workload local com a shell do sbx fixada por digest, sem o aviso de versão do npm e com o Docker no armazenamento clássico", async () => {
  const kit = await garantirKitDaImagemBase(pastaDosKits);
  const descritor = readFileSync(join(kit, "kit.yaml"), "utf8").split("\n");
  assert.equal(descritor[0], "# syntax=docker/sandbox-kit:3");
  assert.ok(descritor.includes('schemaVersion: "3"') && descritor.includes("kind: workload"));
  assert.ok(descritor.includes("dockerfile: imagem.dockerfile"));
  assert.deepEqual(readFileSync(join(kit, "imagem.dockerfile"), "utf8").split("\n"), [
    "FROM docker.io/sbx/shell@sha256:8c717c549fb6290283d8544d972d7ebe0b846293a44a9beb33028703a9bc8f0e",
    "ENV NPM_CONFIG_UPDATE_NOTIFIER=false",
    "USER root",
    `RUN mkdir -p /etc/docker && echo '{"features":{"containerd-snapshotter":false}}' > /etc/docker/daemon.json`,
    "USER agent",
    "",
  ]);
  assert.equal(await garantirKitDaImagemBase(pastaDosKits), kit);
  assert.match(basename(kit), /^imagem-da-vaga-[0-9a-f]{64}$/);
});

test("a mesma política devolve o mesmo Kit, e a que muda devolve outro", async () => {
  const kit = await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443"]);
  assert.equal(await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443"]), kit);
  assert.notEqual(await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443", "pypi.org:443"]), kit);
  assert.notEqual(await garantirKitDaVaga(pastaDosKits, 5000, ["api.anthropic.com:443"]), kit);
});
