/**
 * O harness dos testes: em produção a composição monta a gestão de Ambientes; os testes usam os casos de uso sem a
 * composição, e o `npm test` e o `npm run integracao` carregam este módulo antes de cada arquivo (`--import`). O harness
 * das Sessões é o pi (o falso, quando o teste aponta `FABRIQUINHA_PI` para ele); quem precisa de outro monta o seu.
 * Carrega também a abertura do banco da composição, que liga ao Ciclo de Vida a leitura de Demandas, para o teste que
 * abre o banco sozinho.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "../src/server/system/banco_da_fabriquinha.ts";
import { ligarGestaoDeAmbientesNosModulos } from "./falsos/ambiente_falso.ts";
import { lancadorDoPiFalso } from "./falsos/pi_falso.ts";

process.env.TZ ??= "America/Sao_Paulo";

if (process.env.PI_CODING_AGENT_DIR === undefined) {
  const dirDoPiDosTestes = mkdtempSync(join(tmpdir(), "fabriquinha-pi-agent-"));
  writeFileSync(join(dirDoPiDosTestes, "auth.json"), "{}");
  process.env.PI_CODING_AGENT_DIR = dirDoPiDosTestes;
  process.on("exit", () => {
    rmSync(dirDoPiDosTestes, { recursive: true, force: true });
  });
}

const homeDosTestes = mkdtempSync(join(tmpdir(), "fabriquinha-home-"));
process.env.HOME = homeDosTestes;
process.env.USERPROFILE = homeDosTestes;
process.env.GIT_CONFIG_COUNT = "1";
process.env.GIT_CONFIG_KEY_0 = "core.autocrlf";
process.env.GIT_CONFIG_VALUE_0 = "false";
process.on("exit", () => {
  rmSync(homeDosTestes, { recursive: true, force: true });
});

process.env.TZ ??= "America/Sao_Paulo";

process.env.FABRIQUINHA_PI ??= lancadorDoPiFalso();

process.env.FABRIQUINHA_SEM_DOWNLOAD_DO_MODELO = "1";

ligarGestaoDeAmbientesNosModulos();
