import assert from "node:assert/strict";
import { test } from "node:test";
import { ConfiguracaoDoAmbiente } from "./configuracao_do_ambiente.ts";

test("ConfiguracaoDoAmbiente: host_local por padrão, conjunto sem limite, e limites mínimos da vaga", () => {
  assert.deepEqual(ConfiguracaoDoAmbiente.parse({}), {
    tipo: "host_local",
    memoria_maxima_mb: 2048,
    cpus: 2,
    capacidade_do_conjunto: null,
    destinos_de_rede: ["api.anthropic.com:443"],
  });
  assert.equal(ConfiguracaoDoAmbiente.safeParse({ tipo: "microvm", memoria_maxima_mb: 512, cpus: 1 }).success, true);
  for (const errada of [
    { tipo: "vm" },
    { tipo: "container" },
    { memoria_maxima_mb: 511 },
    { cpus: 0 },
    { capacidade_do_conjunto: 0 },
    { capacidade_do_conjunto: 1.5 },
  ])
    assert.equal(ConfiguracaoDoAmbiente.safeParse(errada).success, false, JSON.stringify(errada));
});

test("ConfiguracaoDoAmbiente: o número de CPUs é inteiro na microvm e pode ser decimal no host_local", () => {
  const erro = ConfiguracaoDoAmbiente.safeParse({ tipo: "microvm", cpus: 1.5 }).error;
  assert.deepEqual(
    erro?.issues.map(({ path, message }) => [path, message]),
    [[["cpus"], "no tipo microvm o número de CPUs é inteiro"]],
  );
  assert.equal(ConfiguracaoDoAmbiente.parse({ tipo: "host_local", cpus: 1.5 }).cpus, 1.5);
});

test("ConfiguracaoDoAmbiente: cada destino de rede é host:porta", () => {
  const destinos = ["pypi.org:443", "localhost:1", "10.0.0.1:65535"];
  assert.deepEqual(ConfiguracaoDoAmbiente.parse({ destinos_de_rede: destinos }).destinos_de_rede, destinos);
  assert.deepEqual(ConfiguracaoDoAmbiente.parse({ destinos_de_rede: [] }).destinos_de_rede, []);
  for (const errado of [
    "pypi.org",
    "pypi.org:",
    ":443",
    "pypi.org:0",
    "pypi.org:65536",
    "https://pypi.org:443",
    "pypi.org:443 x",
  ]) {
    const erro = ConfiguracaoDoAmbiente.safeParse({ destinos_de_rede: [errado] }).error;
    assert.equal(erro?.issues[0]?.message, `"${errado}" não é host:porta, como pypi.org:443`, errado);
  }
});

test("ConfiguracaoDoAmbiente: recusa o campo que saiu, citando o nome dele", () => {
  for (const removido of ["conjunto", "minimo_do_conjunto", "ociosidade_para_eliminar_min"]) {
    const erro = ConfiguracaoDoAmbiente.safeParse({ [removido]: 1 }).error;
    assert.match(String(erro?.issues[0]?.message), new RegExp(removido), removido);
  }
});
