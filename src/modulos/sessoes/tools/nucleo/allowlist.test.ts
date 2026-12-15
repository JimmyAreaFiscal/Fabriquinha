import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  exigirNomesDeFerramentasPreenchidos,
  FERRAMENTAS_DE_LEITURA_E_EDICAO,
  FERRAMENTAS_DO_AGENTE,
  FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES,
} from "./allowlist.ts";

test("CA-3: a allowlist com um nome vazio é recusada com erro de regra", () => {
  assert.throws(() => {
    exigirNomesDeFerramentasPreenchidos(["read", ""]);
  }, ErroDeRegra);
  assert.throws(() => {
    exigirNomesDeFerramentasPreenchidos(["  "]);
  }, ErroDeRegra);
});

test("a allowlist de hoje e a vazia passam", () => {
  exigirNomesDeFerramentasPreenchidos(["read", "bash", "edit", "write", "perguntar", "Agent"]);
  exigirNomesDeFerramentasPreenchidos([]);
});

test("as listas de ferramentas das etapas têm o conteúdo de hoje", () => {
  assert.deepEqual(FERRAMENTAS_DE_LEITURA_E_EDICAO, ["read", "bash", "edit", "write"]);
  assert.deepEqual(FERRAMENTAS_DO_AGENTE, ["read", "bash", "edit", "write", "perguntar"]);
  assert.deepEqual(FERRAMENTAS_DO_AGENTE_COM_SUBAGENTES, [
    "read",
    "bash",
    "edit",
    "write",
    "perguntar",
    "Agent",
    "get_subagent_result",
  ]);
});
