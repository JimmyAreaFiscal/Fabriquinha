import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfiguracaoDoAmbiente } from "./configuracao_do_ambiente.ts";

test("ConfiguracaoDoAmbiente: host_local por padrão, conjunto sem limite, e limites mínimos do container", () => {
  assert.deepEqual(ConfiguracaoDoAmbiente.parse({}), {
    tipo: "host_local",
    memoria_maxima_mb: 2048,
    cpus: 2,
    capacidade_do_conjunto: null,
  });
  assert.equal(
    ConfiguracaoDoAmbiente.safeParse({ tipo: "container", memoria_maxima_mb: 512, cpus: 0.5 }).success,
    true,
  );
  for (const errada of [
    { tipo: "vm" },
    { memoria_maxima_mb: 511 },
    { cpus: 0 },
    { capacidade_do_conjunto: 0 },
    { capacidade_do_conjunto: 1.5 },
  ])
    assert.equal(ConfiguracaoDoAmbiente.safeParse(errada).success, false, JSON.stringify(errada));
});

test("ConfiguracaoDoAmbiente: recusa o campo que saiu, citando o nome dele", () => {
  for (const removido of ["conjunto", "minimo_do_conjunto", "ociosidade_para_eliminar_min"]) {
    const erro = ConfiguracaoDoAmbiente.safeParse({ [removido]: 1 }).error;
    assert.match(String(erro?.issues[0]?.message), new RegExp(removido), removido);
  }
});
