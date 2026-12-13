/** Ponta a ponta num navegador real (F7 §7). Cada teste sobe a própria Fabriquinha numa raiz temporária (e2e/apoio.ts). */
import { createHash } from "node:crypto";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { calcularWorkersDoE2e } from "./apoio-testes/paralelismo_do_e2e.ts";

const pastaDaSaida = join(
  tmpdir(),
  `playwright-saida-${createHash("sha256").update(process.cwd()).digest("hex").slice(0, 16)}`,
);

export default defineConfig({
  testDir: "e2e",
  outputDir: pastaDaSaida,
  timeout: 90_000,
  fullyParallel: true,
  workers: calcularWorkersDoE2e(availableParallelism(), 1),
  forbidOnly: Boolean(process.env.CI),
  reporter: "list",
  use: {
    browserName: "chromium",
    viewport: { width: 1440, height: 900 },
    trace: "retain-on-failure",
  },
});
