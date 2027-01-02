import assert from "node:assert/strict";
import { test } from "node:test";
import { AgregadoDemanda } from "../../../processo/publico.ts";
import { Uso } from "../../../../sessoes/publico.ts";
import type { UsoDosTickets } from "../../../processo/publico.ts";
import {
  corpoDoPRFinal,
  marcaDoPRFinal,
  montarArvorePRs,
  montarDemonstracaoLimpeza,
  tituloDoPRFinal,
} from "./encerramento_demanda.ts";

const em = "2026-01-01T10:00:00Z";
const ticket = (ticket_id: number, etapa: string, rodada_id?: number) => ({
  demanda_id: "I-206",
  ticket_id,
  etapa,
  estado: "concluido",
  estado_alterado_em: em,
  criado_por: { tipo: "fabriquinha" },
  ...(rodada_id === undefined ? {} : { rodada_id }),
});
const linhas = (...custos: (number | null)[]) =>
  custos.map((custo) => ({
    modelo: "p/m",
    tokens_entrada: 1,
    tokens_saida: 1,
    tokens_cache_leitura: 0,
    tokens_cache_escrita: 0,
    custo,
    chamadas: 0,
  }));
const usosDeclarados = [
  { ferramenta: "claude", sessao: "a", custos: [1, 2] },
  { ferramenta: "codex", sessao: "b", custos: [4, null] },
];
const agregado = (tipo = "funcionalidade", comEncerramento = true) =>
  AgregadoDemanda.parse({
    demanda: {
      id: "I-206",
      projeto: "p",
      titulo: "Encerrar",
      tipo,
      descricao: "Descrição.",
      estado: "encerrar_demanda",
      estado_alterado_em: em,
      criada_por: { tipo: "externo", ferramenta: "x", sessao: "y" },
      enviada: true,
      branch: "fabriquinha/I-206",
    },
    tickets: [
      ticket(1, "planejar"),
      ticket(3, "implementar", 2),
      ticket(7, "encerrar_rodada", 2),
      ticket(8, "implementar", 3),
    ],
    rodadas: [2, 3].map((rodada_id) => ({
      demanda_id: "I-206",
      rodada_id,
      titulo: `R${String(rodada_id)}`,
      estado: "concluida",
      estado_alterado_em: "2026-01-01T00:00:00.000Z",
      e2e: false,
      branch: `fabriquinha/I-206-${String(rodada_id)}`,
    })),
    criterios_citados: [{ demanda_id: "I-206", rodada_id: 2, criterio_id: "CA-1" }],
    decisoes: [],
    evidencias: [
      {
        demanda_id: "I-206",
        ticket_id: 7,
        tipo: "pr_aberto",
        autor: { tipo: "fabriquinha" },
        dados: { id: "41", url: "http://pr/41" },
        em,
      },
    ],
    ...(comEncerramento
      ? {
          encerramento: {
            demanda_id: "I-206",
            branch: "fabriquinha/I-206",
            base: "develop",
            integracao: { sha: "abc123" },
            limpeza_pendente: [],
          },
        }
      : {}),
    pull_requests: [
      { rodada_id: 2, numero: 41, url: "http://pr/41", head: "def456", estado: "integrado", atualizado_em: em },
      ...(comEncerramento
        ? [{ numero: 50, url: "http://pr/50", head: "abc123", estado: "integrado" as const, atualizado_em: em }]
        : []),
    ],
  });
/** O Uso da demanda como `metricas` de Sessões o devolve: o custo medido de cada execução (`null`: sem custo) e os declarados. */
const usoDaDemanda = (
  execucoes: [number, number | null][],
  declarados: { ferramenta: string; sessao: string; custos: (number | null)[] }[] = [],
): UsoDosTickets => ({
  execucoes: execucoes.map(([n]) => ({
    id: `e${String(n)}`,
    sessao: `s${String(n)}`,
    demanda_id: "I-206",
    ticket_id: n,
    inicio: em,
    falha: false,
    persona_id: null,
    duracaoMs: 0,
  })),
  usoPorExecucao: new Map(execucoes.map(([n, custo]) => [`e${String(n)}`, Uso.de(linhas(custo), 1)])),
  declarados: declarados.map(({ ferramenta, sessao, custos }) => ({
    demanda_id: "I-206",
    ferramenta,
    sessao,
    uso: Uso.de(linhas(...custos), 1),
  })),
});

test("árvore: PR final, SHA, PR e critérios por rodada", () => {
  const a = montarArvorePRs(agregado(), usoDaDemanda([]));
  assert.deepEqual(a.pr_final, { numero: 50, url: "http://pr/50" });
  assert.equal(a.base, "develop");
  assert.equal(a.sha_integracao, "abc123");
  assert.deepEqual(a.rodadas[0]?.pr, { id: "41", url: "http://pr/41" });
  assert.deepEqual(a.rodadas[0].criterios, ["CA-1"]);
  assert.equal(a.rodadas[1]?.pr, null);
  assert.equal(a.tickets_sem_rodada[0]?.ticket, "I-206.T1");
});

test("árvore sem encerramento gravado usa nulos", () => {
  const a = montarArvorePRs(agregado("problema", false), usoDaDemanda([]));
  assert.deepEqual([a.pr_final, a.sha_integracao, a.base], [null, null, null]);
});

test("custo conhecido x incompleto, externos separados dos internos", () => {
  const a = montarArvorePRs(
    agregado(),
    usoDaDemanda(
      [
        [3, 1.5],
        [8, null],
      ],
      usosDeclarados,
    ),
  );
  assert.deepEqual(a.rodadas[0]?.tickets[0]?.custo, { valor: 1.5, situacao: "conhecido" });
  assert.deepEqual(a.rodadas[1]?.tickets[0]?.custo, { valor: 0, situacao: "incompleto" });
  assert.deepEqual(a.rodadas[0].tickets[1]?.custo, { valor: 0, situacao: "conhecido" });
  assert.deepEqual(a.custos.internos, { valor: 1.5, situacao: "incompleto" });
  assert.deepEqual(
    a.custos.externos.sessoes.map((s) => s.custo),
    [
      { valor: 3, situacao: "conhecido" },
      { valor: 4, situacao: "incompleto" },
    ],
  );
  assert.deepEqual(a.custos.externos.total, { valor: 7, situacao: "incompleto" });
});

test("ticket com todo uso medido é conhecido", () => {
  const a = montarArvorePRs(agregado(), usoDaDemanda([[3, 2]]));
  assert.deepEqual(a.rodadas[0]?.tickets[0]?.custo, { valor: 2, situacao: "conhecido" });
});

test("ticket sem sessão não torna o total interno incompleto (CA-14)", () => {
  const a = montarArvorePRs(
    agregado(),
    usoDaDemanda([
      [3, 0.75],
      [8, 0.5],
    ]),
  );
  assert.deepEqual(a.custos.internos, { valor: 1.25, situacao: "conhecido" });
});

test("limpeza: separa removidas e sobras", () => {
  const ok = montarDemonstracaoLimpeza(["worktree:/a/b", "branch_local:x", "branch_remota:x"], []);
  assert.deepEqual(ok.removidas[0], { tipo: "worktree", alvo: "/a/b" });
  assert.deepEqual(ok.sobras, []);
  const ruim = montarDemonstracaoLimpeza([], ["branch_remota:x"]);
  assert.deepEqual(ruim.sobras, [{ tipo: "branch_remota", alvo: "x" }]);
});

test("título, marca e corpo do PR final", () => {
  assert.equal(tituloDoPRFinal(agregado()), "feat: Encerrar [I-206]");
  assert.equal(tituloDoPRFinal(agregado("problema")), "fix: Encerrar [I-206]");
  assert.equal(marcaDoPRFinal("I-206"), "<!-- fabriquinha I-206 -->");
  const corpo = corpoDoPRFinal(agregado());
  assert.ok(corpo.startsWith("<!-- fabriquinha I-206 -->"));
  assert.ok(corpo.includes("- I-206.R2: R2 (http://pr/41)"));
  assert.ok(corpo.includes("- I-206.R3: R3\n"));
  assert.ok(corpoDoPRFinal({ ...agregado(), rodadas: [] }).includes("Nenhuma."));
});

const corpoSemItensDoBoards =
  "<!-- fabriquinha I-206 -->\n\n## Encerrar (I-206)\n\n## PRs das rodadas\n\n- I-206.R2: R2 (http://pr/41)\n- I-206.R3: R3\n";

test("CA-8: sem item do Boards, o corpo do PR final não tem a seção dos itens", () => {
  assert.equal(corpoDoPRFinal(agregado()), corpoSemItensDoBoards);
});

test("CA-2: o corpo do PR final cita o Bug do Boards com número, tipo e título", () => {
  const ag = agregado("problema");
  const link = "https://dev.azure.com/org/loja/_workitems/edit/512";
  const itens_do_boards = [{ numero: 512, tipo: "Bug", titulo: "Total errado no carrinho", link }];

  const corpo = corpoDoPRFinal({ ...ag, demanda: { ...ag.demanda, itens_do_boards } });

  assert.equal(corpo, `${corpoSemItensDoBoards}\n## Itens do Azure Boards\n\n- #512 Bug: Total errado no carrinho\n`);
});
