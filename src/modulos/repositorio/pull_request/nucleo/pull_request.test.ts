import assert from "node:assert/strict";
import { test } from "node:test";
import { prDoEscopo, prDoEspaco } from "./pull_request.ts";

const pr = (rodada_id?: number) => ({
  rodada_id,
  numero: rodada_id ?? 9,
  url: "https://pr/1",
  head: "abc",
  estado: "aberto" as const,
  atualizado_em: "2026-01-01T00:00:00.000Z",
});
const ag = { pull_requests: [pr(3), pr()] };

test("prDoEspaco devolve o PR da rodada, ou o final da demanda sem rodada, sem campos extras", () => {
  assert.deepEqual(prDoEspaco(ag, 3), { numero: 3, url: "https://pr/1", head: "abc", estado: "aberto" });
  assert.equal(prDoEspaco(ag, undefined)?.numero, 9);
  assert.equal(prDoEspaco(ag, 4), undefined);
  assert.equal(prDoEspaco({}, undefined), undefined);
});

test("prDoEscopo acha pelo rodada_id exato", () => {
  assert.equal(prDoEscopo(ag.pull_requests, 3)?.numero, 3);
  assert.equal(prDoEscopo(undefined, 3), undefined);
});
