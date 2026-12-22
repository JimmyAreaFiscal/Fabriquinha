import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { EstadoDemanda } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import type { CicloDeVida } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../../modulos/demandas/publico.ts";
import { bloqueiosDaDemanda, predecessorasDasDemandas, predecessorasPorIntegrar } from "./predecessoras.ts";

const predecessora = (demanda_id: string, estado: EstadoDemanda, revisaoIntegralAprovada = false) => ({
  demanda_id,
  estado,
  revisaoIntegralAprovada,
});

test("bloqueiam as predecessoras que não satisfazem a Dependência; concluída e arquivada satisfazem", () => {
  const predecessoras = EstadoDemanda.options.map((estado, i) => predecessora(`I-${String(i + 1)}`, estado));
  assert.deepEqual(
    bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, predecessoras).map((p) => p.estado),
    EstadoDemanda.options.filter((estado) => estado !== "concluida" && estado !== "arquivada"),
  );
  assert.deepEqual(bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, []), []);
});

test("CA-1: a única predecessora não concluída, com a revisão integral aprovada, não bloqueia", () => {
  assert.deepEqual(bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, [predecessora("I-1", "revisar_demanda", true)]), []);
  assert.deepEqual(
    bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, [
      predecessora("I-1", "concluida"),
      predecessora("I-2", "encerrar_demanda", true),
    ]),
    [],
  );
});

test("CA-2: a única predecessora não concluída, sem a revisão integral aprovada, bloqueia", () => {
  assert.deepEqual(
    bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, [predecessora("I-1", "revisar_demanda")]).map((p) => p.demanda_id),
    ["I-1"],
  );
});

test("CA-4: com duas predecessoras não concluídas, ambas revisadas, as duas bloqueiam", () => {
  assert.deepEqual(
    bloqueiosDaDemanda(CATALOGO_DO_CICLO_DE_VIDA, [
      predecessora("I-1", "encerrar_demanda", true),
      predecessora("I-2", "encerrar_demanda", true),
    ]).map((p) => p.demanda_id),
    ["I-1", "I-2"],
  );
});

test("a predecessora não satisfeita só conta como revisada com uma decisão aprovada do gate da revisão integral", () => {
  const estados = new Map(
    [
      ["I-1", "revisar_demanda"],
      ["I-2", "revisar_demanda"],
      ["I-3", "revisar_demanda"],
      ["I-4", "concluida"],
    ].map(([id, estado]) => [id, { estado }]),
  );
  const decisoesDe = new Map([
    ["I-1", [{ gate: "gate_revisao_demanda", resultado: "aprovado", ticket_id: 1 }]],
    ["I-2", [{ gate: "gate_revisao_demanda", resultado: "reprovado", ticket_id: 1 }]],
    ["I-3", [{ gate: "gate_pr", resultado: "aprovado", ticket_id: 1 }]],
  ]);
  const cicloDeVida = {
    estados: () => estados,
    etapas: () => CATALOGO_DO_CICLO_DE_VIDA,
    andamentos: ({ demandas }: { demandas: string[] }) =>
      demandas.map((id) => ({ demanda: { id }, decisoes: decisoesDe.get(id) ?? [], problemas: [] })),
  } as unknown as CicloDeVida;
  const gestaoDeDemandas = {
    pedidos: () => [{ id: "I-9", predecessoras: ["I-1", "I-2", "I-3", "I-4"] }],
  } as unknown as GestaoDeDemandas;
  const lidas = predecessorasDasDemandas(cicloDeVida, gestaoDeDemandas, ["I-9", "I-8"]);
  assert.deepEqual(
    lidas.get("I-9")?.map((p) => [p.demanda_id, p.revisaoIntegralAprovada]),
    [
      ["I-1", true],
      ["I-2", false],
      ["I-3", false],
      ["I-4", false],
    ],
  );
  assert.deepEqual(lidas.get("I-8"), []);
});

test("por integrar são as predecessoras não satisfeitas, mesmo as liberadas pela revisão integral", () => {
  assert.deepEqual(
    predecessorasPorIntegrar(CATALOGO_DO_CICLO_DE_VIDA, [
      predecessora("I-1", "concluida"),
      predecessora("I-2", "encerrar_demanda", true),
      predecessora("I-3", "arquivada"),
    ]),
    ["I-2"],
  );
});
