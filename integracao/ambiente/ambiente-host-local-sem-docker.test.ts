/**
 * I-286, CA-1: com `tipo = host_local`, o padrão, uma rodada inteira (implementar, revisar_rodada e encerrar_rodada) roda
 * no host e o sbx nunca é chamado: o sbx falso, à frente no PATH, termina com o registro vazio.
 */
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { instalarSbxFalso } from "../../apoio-testes/falsos/sbx_falso.ts";
import { encerrar, revisar, rodadaEmRevisao } from "../apoio-execucao.ts";
import { base, criarCenario } from "../apoio.ts";
import { ghFalso } from "../falsos.ts";
import { configuracaoDoAmbiente } from "../../src/shared/armazenamento/configuracao_do_ambiente.ts";

ghFalso(base);

test("com host_local, uma rodada do implementar ao encerramento não chama o sbx", async (t) => {
  const sbx = instalarSbxFalso(join(base, "sbx"));
  const c = criarCenario(t);
  assert.equal(configuracaoDoAmbiente(c.banco).tipo, "host_local");
  const id = await rodadaEmRevisao(c);
  await revisar(c, id, { resultado: "aprovado" });
  await encerrar(c, id);
  assert.deepEqual(sbx.registro(), []);
});
