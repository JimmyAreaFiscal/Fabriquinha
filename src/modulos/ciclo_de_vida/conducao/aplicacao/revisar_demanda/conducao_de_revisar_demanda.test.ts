/**
 * Condução do revisar_demanda com pi falso e git real temporário (concluir, falhar).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { Endereco, FABRIQUINHA } from "../../../etapas/publico.ts";
import { motivoDaFalhaDoTicket, carregarDemanda } from "../../../processo/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { abrirBancoDaFabriquinha } from "../../../../../server/system/banco_da_fabriquinha.ts";
import { servir } from "../../../../../../apoio-testes/servidor_web_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { caminhoDaWorktreeDemanda, commitarArquivo } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { cenarioRevisao, montarTicket } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { ConducaoDeRevisarDemanda } from "./conducao_de_revisar_demanda.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { motorDoBanco } from "../../../../../../apoio-testes/sessoes_de_teste.ts";

type Banco = Parameters<typeof carregarDemanda>[0];
const REVISOR = Endereco.doTicket("I-1", 3);

const conducao = (banco: Banco) =>
  new ConducaoDeRevisarDemanda({
    ...modulosDoCicloDeTeste(banco),
    relogio: relogioFixo("2026-01-01T00:00:00.000Z"),
    registro: anotar,
  });

const estado = (banco: Banco) => {
  const ag = carregarDemanda(banco, "I-1");
  const ticket = ag.tickets.find((t) => t.ticket_id === 3);
  assert.ok(ticket);
  return {
    ticket: ticket.estado,
    motivo: motivoDaFalhaDoTicket(ag.tentativas, ticket),
    demanda: ag.demanda.estado,
    decisoes: ag.decisoes.length,
  };
};

test("o ticket global roda na worktree da demanda e, sem decisão, falha", async () => {
  const { c, banco, pastas } = await cenarioRevisao({ integral: true });
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  assert.equal(estado(banco).motivo, "a revisão terminou sem registrar a decisão");
  assert.deepEqual(pastas(), [caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1")]);
});

test("CA-1, CA-2: a matriz do ticket é gravada antes do pi e o prompt dele a traz com o log", async () => {
  const { banco, piFalso } = await cenarioRevisao({ integral: true });
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const matriz = carregarDemanda(banco, "I-1").evidencias.filter(
    (e) => e.ticket_id === 3 && e.tipo === "matriz_fitness",
  );
  assert.equal(matriz.length, 1);
  const prompt = piFalso.prompts()[0]?.prompt ?? "";
  assert.match(
    prompt,
    /## Matriz de fitness functions\n[\s\S]*- \*\*f\*\* \(d\): `exit 0` saiu com código 0; log `f\.log`/,
  );
  assert.match(prompt, /- `f\.log`: `/);
});

test("CA-7: preparação que lança falha o ticket sem matriz e sem rodar o pi", async () => {
  const { banco, pastas } = await cenarioRevisao({ integral: true });
  banco.exec("DELETE FROM linguagem_projeto");
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  assert.match(estado(banco).motivo ?? "", /não tem configuração/);
  assert.deepEqual(pastas(), []);
  assert.equal(carregarDemanda(banco, "I-1").evidencias.filter((e) => e.tipo === "matriz_fitness").length, 0);
});

test("pi com falha deixa o ticket falhou e a demanda em revisar_demanda", async () => {
  const { banco, piFalso } = await cenarioRevisao({ integral: true });
  piFalso.roteirizar([{ parada: "error", erro: "limite de uso" }]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const e = estado(banco);
  assert.deepEqual([e.ticket, e.demanda, e.decisoes], ["falhou", "revisar_demanda", 0]);
});

test("o revisor que decide deixa o ticket concluído, sem falha", async () => {
  const { banco, piFalso } = await cenarioRevisao({ integral: true });
  const { porta } = await servir(abrirBancoDaFabriquinha(raizDo(banco)));
  motorDoBanco(banco).urlDaApi = `http://127.0.0.1:${String(porta)}`;
  comDemanda(banco, "I-1", (ag) => ({
    ...ag,
    evidencias: [
      ...ag.evidencias,
      {
        demanda_id: "I-1",
        tipo: "criterios_aceite",
        autor: ag.demanda.criada_por,
        dados: { criterios: [{ id: "CA-2", dado: "d", quando: "e", entao: "f" }] },
        em: "2026-01-01T00:00:00.000Z",
      },
    ] as never,
  }));
  const plano = {
    demanda_id: "I-1",
    criterios: ["CA-2"],
    rodadas: [{ demanda_id: "I-1", rodada_id: 1, titulo: "corrige", e2e: false, criterios: ["CA-2"] }],
    tickets: [{ demanda_id: "I-1", ticket_id: 1, titulo: "c", descricao: "d", rodada_id: 1 }],
  };
  const defeitos = [{ id: "D-1", descricao: "falta tratar erro", caso_concreto: "src/a.ts:1 devolve 500" }];
  piFalso.roteirizar([
    {
      cli: [
        [
          ...["revisao", "decidir", "I-1.T3", "reprovar", "--motivo", "falta tratar erro"],
          ...["--plano", JSON.stringify(plano), "--defeitos", JSON.stringify(defeitos)],
        ],
      ],
    },
  ]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const e = estado(banco);
  assert.deepEqual([e.ticket, e.decisoes], ["concluido", 1]);
});

test("CA-1: a primeira revisão grava o arquivos_alterados antes do pi e o prompt traz o modo completo antes da matriz", async () => {
  const { c, banco, piFalso } = await cenarioRevisao({ integral: true });
  const commitado = commitarArquivo(caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1"), "feature.ts", "export {};\n");
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const alterados = carregarDemanda(banco, "I-1").evidencias.filter(
    (e) => e.ticket_id === 3 && e.tipo === "arquivos_alterados",
  );
  assert.equal(alterados.length, 1);
  assert.equal(alterados[0]?.dados.head, commitado);
  const prompt = piFalso.prompts()[0]?.prompt ?? "";
  assert.match(
    prompt,
    /## Revisões integrais anteriores\n[\s\S]*\*\*completo\*\* \(primeira revisão integral da demanda\)[\s\S]*## Matriz de fitness functions/,
  );
  assert.ok(prompt.includes(commitado));
});

test("CA-2: a revisão seguinte traz o modo incremental, os defeitos, o commit revisado e o diff até o commit atual", async () => {
  const { c, banco, piFalso } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  for (const nome of ["a.ts", "b.ts", "c.ts"]) commitarArquivo(worktree, nome, "export {};\n");
  const revisado = commitarArquivo(worktree, "feature.ts", "export {};\n");
  const corrigido = commitarArquivo(worktree, "feature.ts", "export const x = 1;\n");
  comDemanda(banco, "I-1", (ag) => ({
    ...ag,
    tickets: [
      ...ag.tickets.map((t) => (t.ticket_id === 3 ? { ...t, estado: "concluido" } : t)),
      montarTicket("I-1", 4, "revisar_demanda"),
    ] as never,
    decisoes: [
      {
        demanda_id: "I-1",
        ticket_id: 3,
        decisao_id: 1,
        gate: "gate_revisao_demanda",
        resultado: "reprovado",
        motivo: "m",
        defeitos: [{ id: "D-1", descricao: "falta tratar erro", caso_concreto: "src/a.ts:1 devolve 500" }],
        por: { tipo: "auditor" },
        em: "2026-01-01T00:00:00.000Z",
      },
    ] as never,
    evidencias: [
      ...ag.evidencias,
      {
        demanda_id: "I-1",
        ticket_id: 3,
        tipo: "arquivos_alterados",
        autor: FABRIQUINHA,
        dados: {
          base: revisado,
          head: revisado,
          arquivos: ["feature.ts", "a.ts", "b.ts", "c.ts"].map((caminho) => ({
            caminho,
            status: "A",
            adicionadas: 1,
            removidas: 0,
            previsto: null,
          })),
          previstosNaoTocados: [],
        },
        em: "2026-01-01T00:00:00.000Z",
      },
    ] as never,
  }));
  const revisorSeguinte = Endereco.doTicket("I-1", 4);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, revisorSeguinte));
  const prompt = piFalso.prompts()[0]?.prompt ?? "";
  assert.match(prompt, /Modo desta revisão: \*\*incremental\*\*/);
  assert.match(prompt, /- D-1: falta tratar erro\n {2}- Caso concreto: src\/a\.ts:1 devolve 500/);
  assert.ok(prompt.includes(`commit que ela revisou: \`${revisado}\``));
  assert.ok(prompt.includes(`Commit revisado agora: \`${corrigido}\``));
  assert.match(prompt, /- `feature\.ts` \(M, \+1 −1\)/);
});
