import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { garantirKitDaVaga } from "./kit_da_vaga.ts";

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

test("a mesma política devolve o mesmo Kit, e a que muda devolve outro", async () => {
  const kit = await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443"]);
  assert.equal(await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443"]), kit);
  assert.notEqual(await garantirKitDaVaga(pastaDosKits, 4999, ["api.anthropic.com:443", "pypi.org:443"]), kit);
  assert.notEqual(await garantirKitDaVaga(pastaDosKits, 5000, ["api.anthropic.com:443"]), kit);
});
