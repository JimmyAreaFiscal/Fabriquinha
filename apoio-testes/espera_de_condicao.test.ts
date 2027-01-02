import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { esperarCondicaoOuFalhar } from "./espera_de_condicao.ts";

function condicaoQueChegaNaTerceiraConsulta(): () => boolean {
  let consultas = 0;
  return () => ++consultas === 3;
}

function simularRelogio(t: TestContext, relogio: string): void {
  if (relogio === "simulado") t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
}

for (const relogio of ["real", "simulado"]) {
  test(`com o relógio ${relogio}, a espera termina quando a condição síncrona chega`, async (t) => {
    simularRelogio(t, relogio);
    await esperarCondicaoOuFalhar(condicaoQueChegaNaTerceiraConsulta(), "a terceira consulta");
  });

  test(`com o relógio ${relogio}, a espera termina quando a condição assíncrona chega`, async (t) => {
    simularRelogio(t, relogio);
    const chegou = condicaoQueChegaNaTerceiraConsulta();
    await esperarCondicaoOuFalhar(() => Promise.resolve(chegou()), "a terceira consulta");
  });

  test(`com o relógio ${relogio}, a condição que não chega é recusada com o nome do que faltou`, async (t) => {
    simularRelogio(t, relogio);
    await assert.rejects(
      esperarCondicaoOuFalhar(() => false, "o build do outro projeto começar", 20),
      new Error("tempo esgotado esperando: o build do outro projeto começar"),
    );
  });
}
