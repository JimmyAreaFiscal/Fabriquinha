import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { Endereco } from "../../etapas/publico.ts";
import { agregadosParaDespacho, demandasComRevisaoIntegralAprovada, trabalhosVivos } from "./despacho_demanda.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";

const ESTADOS_LIDOS = ["planejar", "em_execucao", "revisar_demanda", "encerrar_demanda"] as const;
const T = "'2026-01-01T00:00:00.000Z'";

const banco = () => {
  const b = new DatabaseSync(":memory:");
  b.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(b);
  b.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('p', '/repo/p', 'main', 'github', 'k')`);
  return b;
};
const demanda = (b: DatabaseSync, id: string, estado: string) => {
  b.exec(
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES ('${id}', 'p', 't', 'problema', 'd', '${estado}', ${T}, 'f', 's', 1, 'fabriquinha/${id}');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda)`,
  );
};
let execucoes = 0;
const execucao = (b: DatabaseSync, id: string, n: number, inicio: string, fim: string | null) => {
  const sessao = `S-${id}-${String(n)}`;
  b.exec(
    `INSERT OR IGNORE INTO trabalho_agentico VALUES ('${sessao}', 'ticket', '${id}.T${String(n)}', '${id}', 'autonomo', 'ref')`,
  );
  b.exec(
    `INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-${String(++execucoes)}', '${sessao}', ${inicio}, ${fim ?? "NULL"}, 0)`,
  );
};

test("CA-1 a CA-6: lê só as demandas nos estados pedidos, sem consultar as dependências entre elas", () => {
  const b = banco();
  demanda(b, "I-4", "em_execucao");
  demanda(b, "I-6", "planejar");
  demanda(b, "I-7", "revisar_demanda");
  demanda(b, "I-8", "encerrar_demanda");
  demanda(b, "I-9", "gate_planejamento");
  b.exec("INSERT INTO dependencia_demanda VALUES ('I-6', 'I-4')");
  b.exec("INSERT INTO dependencia_demanda VALUES ('I-7', 'I-8')");
  const lidas = agregadosParaDespacho(b, ESTADOS_LIDOS).map((agregado) => agregado.demanda.id);
  assert.deepEqual(lidas, ["I-4", "I-6", "I-7", "I-8"]);
  assert.equal(b.isTransaction, false);
});

test("trabalhos vivos: só os tickets com execução aberta, com ou sem o pi no ar", () => {
  const b = banco();
  demanda(b, "I-1", "em_execucao");
  for (const n of [1, 2, 3]) {
    b.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', ${String(n)}, 'resolver_conflito', 'em_execucao', ${T})`);
  }
  execucao(b, "I-1", 1, T, null);
  execucao(b, "I-1", 2, T, T);
  execucao(b, "I-1", 3, T, null);
  assert.deepEqual(trabalhosVivos(b), [Endereco.doTicket("I-1", 1), Endereco.doTicket("I-1", 3)]);
});

const decisaoDaRevisaoIntegral = (b: DatabaseSync, id: string, decisao_id: number, resultado: string) => {
  b.exec(`INSERT OR IGNORE INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
    VALUES ('${id}', 1, 'revisar_demanda', 'concluido', ${T})`);
  b.exec(`INSERT INTO decisao_ticket (demanda_id, ticket_id, decisao_id, gate, resultado, por_tipo, em)
    VALUES ('${id}', 1, ${String(decisao_id)}, 'gate_revisao_demanda', '${resultado}', 'auditor', ${T})`);
};

test("demandas com a revisão integral aprovada: só as citadas com uma decisão aprovada do gate, mesmo depois de reprovada", () => {
  const b = banco();
  for (const id of ["I-1", "I-2", "I-3", "I-4"]) demanda(b, id, "revisar_demanda");
  decisaoDaRevisaoIntegral(b, "I-1", 1, "aprovado");
  decisaoDaRevisaoIntegral(b, "I-2", 1, "reprovado");
  decisaoDaRevisaoIntegral(b, "I-2", 2, "aprovado");
  decisaoDaRevisaoIntegral(b, "I-3", 1, "reprovado");
  assert.deepEqual(demandasComRevisaoIntegralAprovada(b, ["I-1", "I-2", "I-3", "I-4"]), new Set(["I-1", "I-2"]));
  assert.deepEqual(demandasComRevisaoIntegralAprovada(b, ["I-2", "I-4"]), new Set(["I-2"]));
  assert.deepEqual(demandasComRevisaoIntegralAprovada(b, []), new Set());
});
