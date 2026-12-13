import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { setTimeout as dormir } from "node:timers/promises";
import { test } from "node:test";
import { plataformaDoSistema } from "../src/shared/infra/plataforma/plataforma.ts";
import { grupoEstaVivo } from "./grupo_de_processo.ts";

const SCRIPT_DO_LIDER = `
const { spawn } = require("node:child_process");
const filho = spawn(process.execPath, ["-e", "setTimeout(() => {}, 500)"], { stdio: "ignore" });
if (process.argv[1] === "esperar") filho.on("exit", () => process.exit());
else filho.unref();
`;

test("o grupo vivo é o que tem processo; o zumbi ou o que já saiu não conta, com ou sem init que o recolha", async () => {
  const grupoProprio = plataformaDoSistema().processoLideraGrupoProprio;
  const lider = spawn(process.execPath, ["-e", SCRIPT_DO_LIDER, grupoProprio ? "sair" : "esperar"], {
    detached: grupoProprio,
    stdio: "ignore",
  });
  const grupo = Number(lider.pid);
  await dormir(100);
  assert.equal(grupoEstaVivo(grupo), true);

  const limite = Date.now() + 5000;
  while (grupoEstaVivo(grupo) && Date.now() < limite) await dormir(50);
  assert.equal(grupoEstaVivo(grupo), false);
  assert.equal(grupoEstaVivo(2 ** 22), false, "um grupo que nunca existiu");
});
