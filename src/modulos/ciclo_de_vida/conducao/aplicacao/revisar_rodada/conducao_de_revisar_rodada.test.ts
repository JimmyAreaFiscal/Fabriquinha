import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { AUDITOR, Endereco } from "../../../etapas/publico.ts";
import { motivoDaFalhaDoTicket, reabrirTicket, carregarDemanda } from "../../../processo/publico.ts";
import { raizDo } from "../../../../../shared/armazenamento/banco.ts";
import { abrirBancoDaFabriquinha } from "../../../../../server/system/banco_da_fabriquinha.ts";
import { servir } from "../../../../../../apoio-testes/servidor_web_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { caminhoDaWorktreeRodada } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { cenarioRevisao } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { conferirPromptComFoto } from "../prompt/fotos_retorno/conferir_foto.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";

const RELOGIO = relogioFixo("2026-01-01T00:00:00.000Z");
import { ConducaoDeRevisarRodada } from "./conducao_de_revisar_rodada.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { motorDoBanco } from "../../../../../../apoio-testes/sessoes_de_teste.ts";

type Banco = Parameters<typeof carregarDemanda>[0];
const REVISOR = Endereco.doTicket("I-1", 2);
const SEM_DECISAO = "a revisão terminou sem registrar a decisão";

/** A condução com os módulos do teste; `emParada` diz se o serviço está parando. */
const conducao = (banco: Banco, emParada: () => boolean = () => false) => {
  const modulos = modulosDoCicloDeTeste(banco);
  return new ConducaoDeRevisarRodada({
    ...modulos,
    emParada,
    relogio: RELOGIO,
    registro: anotar,
  });
};

const estado = (banco: Banco) => {
  const ag = carregarDemanda(banco, "I-1");
  const ticket = ag.tickets.find((t) => t.ticket_id === 2);
  assert.ok(ticket);
  return {
    ticket: ticket.estado,
    motivo: motivoDaFalhaDoTicket(ag.tentativas, ticket),
    demanda: ag.demanda.estado,
    rodada: ag.rodadas[0]?.estado,
    decisoes: ag.decisoes.length,
    evidencias: ag.evidencias.filter((e) => e.ticket_id === 2 && e.tipo === "matriz_fitness").length,
  };
};

test("o pi roda na worktree da rodada, com a fitness gravada antes, e sem decisão o ticket falha com o motivo", async () => {
  const { c, banco, pastas } = await cenarioRevisao();
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const e = estado(banco);
  assert.deepEqual([e.ticket, e.motivo, e.evidencias], ["falhou", SEM_DECISAO, 1]);
  assert.deepEqual(pastas(), [caminhoDaWorktreeRodada(c.raiz, "loja", { demanda_id: "I-1", rodada_id: 1 })]);
});

test("o revisor que decide deixa o ticket concluído, sem falha", async () => {
  const { banco, piFalso } = await cenarioRevisao();
  const { porta } = await servir(abrirBancoDaFabriquinha(raizDo(banco)));
  motorDoBanco(banco).urlDaApi = `http://127.0.0.1:${String(porta)}`;
  piFalso.roteirizar([
    {
      cli: [
        [
          "revisao",
          "decidir",
          "I-1.T2",
          "reprovar",
          "--motivo",
          "falta teste",
          "--correcoes",
          JSON.stringify([{ ticket_id: 1, titulo: "corrige", descricao: "d", arquivos_previstos: [], depende: [] }]),
          "--defeitos",
          JSON.stringify([{ id: "D-1", descricao: "falta teste", caso_concreto: "src/a.ts:1 sem teste" }]),
        ],
      ],
    },
  ]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const e = estado(banco);
  assert.deepEqual([e.ticket, e.decisoes], ["concluido", 1]);
});

test("a revisão seguinte traz os defeitos da reprovação com o caso concreto e a orientação da conferência (CA-3)", async () => {
  const { banco, piFalso } = await cenarioRevisao();
  const { porta } = await servir(abrirBancoDaFabriquinha(raizDo(banco)));
  motorDoBanco(banco).urlDaApi = `http://127.0.0.1:${String(porta)}`;
  const defeitos = [
    { id: "D-1", descricao: "falta teste", caso_concreto: "src/a.ts:1 sem teste", criterio: "CA-2" },
    { id: "D-2", descricao: "nome genérico", caso_concreto: "src/b.ts:3 função dados()" },
  ];
  piFalso.roteirizar([
    {
      cli: [
        [
          "revisao",
          "decidir",
          "I-1.T2",
          "reprovar",
          "--motivo",
          "falta teste",
          "--correcoes",
          JSON.stringify([{ ticket_id: 1, titulo: "corrige", descricao: "d", arquivos_previstos: [], depende: [] }]),
          "--defeitos",
          JSON.stringify(defeitos),
        ],
      ],
    },
  ]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const SEGUINTE = Endereco.doTicket("I-1", 5);
  comDemanda(banco, "I-1", (ag) => {
    const revisao = ag.tickets.find((t) => t.ticket_id === REVISOR.ticket_id);
    assert.ok(revisao);
    return {
      ...ag,
      rodadas: ag.rodadas.map((r) => ({ ...r, estado: "revisar_rodada" as const })),
      tickets: [
        ...ag.tickets.map((t) => (t.etapa === "implementar" ? { ...t, estado: "concluido" as const } : t)),
        { ...revisao, ticket_id: 5, estado: "aberto" as const },
      ],
    };
  });
  piFalso.roteirizar([{}]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, SEGUINTE));
  const prompt = piFalso.prompts().at(-1)?.prompt ?? "";
  const secao = prompt.split("## Revisões anteriores da rodada")[1]?.split("## Arquivos alterados")[0] ?? "";
  assert.match(secao, /Defeito D-1 \(CA-2\): falta teste\n {4}Caso concreto: src\/a\.ts:1 sem teste/);
  assert.match(secao, /Defeito D-2: nome genérico\n {4}Caso concreto: src\/b\.ts:3 função dados\(\)/);
  assert.match(secao, /passe `--conferencia <json\|->` com cada defeito/);
});

interface DecisaoInjetada {
  ticket_id: number;
  etapa: "revisar_rodada" | "revisar_demanda";
  defeitos: string[];
}

async function secaoDasRevisoesAnterioresDaUltimaRevisao(decisoesAnteriores: DecisaoInjetada[]): Promise<string> {
  const { banco, piFalso } = await cenarioRevisao();
  const ultimo = Math.max(...decisoesAnteriores.map((d) => d.ticket_id)) + 1;
  comDemanda(banco, "I-1", (ag) => {
    const revisao = ag.tickets.find((t) => t.ticket_id === REVISOR.ticket_id);
    assert.ok(revisao);
    const clone = (ticket_id: number, etapa: string, estado: "aberto" | "concluido") => ({
      ...revisao,
      ticket_id,
      etapa: etapa as "revisar_rodada",
      estado,
      ...(etapa === "revisar_demanda" && { rodada_id: undefined }),
    });
    return {
      ...ag,
      rodadas: ag.rodadas.map((r) => ({ ...r, estado: "revisar_rodada" as const })),
      tickets: [
        ...ag.tickets.filter((t) => t.ticket_id !== REVISOR.ticket_id),
        ...decisoesAnteriores.map((d) => clone(d.ticket_id, d.etapa, "concluido")),
        clone(ultimo, "revisar_rodada", "aberto"),
      ],
      decisoes: decisoesAnteriores.map((d, i) => ({
        demanda_id: "I-1",
        ticket_id: d.ticket_id,
        decisao_id: i + 1,
        gate: d.etapa === "revisar_rodada" ? ("gate_revisao_rodada" as const) : ("gate_revisao_demanda" as const),
        resultado: "reprovado" as const,
        motivo: "refaça",
        defeitos: d.defeitos.map((id) => ({ id, descricao: `descrição ${id}`, caso_concreto: `caso ${id}` })),
        por: AUDITOR,
        em: RELOGIO.agora(),
      })),
    };
  });
  piFalso.roteirizar([{}]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, Endereco.doTicket("I-1", ultimo)));
  const prompt = piFalso.prompts().at(-1)?.prompt ?? "";
  return prompt.split("## Revisões anteriores da rodada")[1]?.split("## Arquivos alterados")[0] ?? "";
}

test("a rodada sem reprovação própria não orienta a conferência dos defeitos de outra revisão", async () => {
  const secao = await secaoDasRevisoesAnterioresDaUltimaRevisao([
    { ticket_id: 5, etapa: "revisar_demanda", defeitos: ["D-1"] },
  ]);
  assert.doesNotMatch(secao, /--conferencia/);
});

test("a terceira revisão orienta a conferência só dos defeitos da última reprovação", async () => {
  const secao = await secaoDasRevisoesAnterioresDaUltimaRevisao([
    { ticket_id: 5, etapa: "revisar_rodada", defeitos: ["D-1", "D-2"] },
    { ticket_id: 6, etapa: "revisar_rodada", defeitos: ["D-3"] },
  ]);
  assert.match(secao, /passe `--conferencia <json\|->` com cada defeito da última reprovação da revisão \(D-3\):/);
  assert.doesNotMatch(secao, /\(D-1, D-2\)|\(D-3, /);
});

test("pi com falha deixa o ticket falhou, sem decisão e com a rodada em revisao", async () => {
  const { banco, piFalso } = await cenarioRevisao();
  piFalso.roteirizar([{ parada: "error", erro: "limite de uso" }]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const e = estado(banco);
  assert.deepEqual(
    [e.ticket, e.motivo, e.rodada, e.demanda, e.decisoes],
    ["falhou", "o agente parou com stopReason error: limite de uso", "revisar_rodada", "em_execucao", 0],
  );
});

test("preparação que lança falha o ticket sem rodar o pi e vai ao log", async () => {
  const { c, banco, pastas } = await cenarioRevisao();
  banco.exec("DELETE FROM linguagem_projeto");
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  assert.match(estado(banco).motivo ?? "", /não tem configuração/);
  assert.deepEqual(pastas(), []);
  assert.match(readFileSync(`${c.raiz}/log`, "utf8"), /preparação falhou: .*não tem configuração/);
});

test("preparação interrompida pela parada do serviço falha como serviço reiniciado", async () => {
  const { banco } = await cenarioRevisao();
  banco.exec("DELETE FROM linguagem_projeto");
  await conducao(banco, () => true).conduzir(reservadoPeloDespacho(banco, REVISOR));
  assert.equal(estado(banco).motivo, "serviço reiniciado");
});

test("ticket reaberto leva a instrução ao prompt como reabertura", async () => {
  const { c, banco, piFalso } = await cenarioRevisao();
  piFalso.roteirizar([{ parada: "error", erro: "limite de uso" }]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  comDemanda(banco, "I-1", (ag) =>
    reabrirTicket(ag, { ticket_id: 2, instrucao: "refaça com atenção" }, AUDITOR, { agora: RELOGIO.agora() }),
  );
  piFalso.roteirizar([{}]);
  await conducao(banco).conduzir(reservadoPeloDespacho(banco, REVISOR));
  const prompts = readdirSync(`${c.raiz}/execucoes`).map((d) =>
    readFileSync(`${c.raiz}/execucoes/${d}/prompt.md`, "utf8"),
  );
  assert.ok(prompts.some((p) => p.includes("refaça com atenção")));
  conferirPromptComFoto(piFalso.prompts().at(-1)?.prompt ?? "", c.raiz, "revisao_reabertura");
});

test("ticket inexistente é rejeitado", async () => {
  const { banco } = await cenarioRevisao();
  await assert.rejects(conducao(banco).conduzir(Endereco.doTicket("I-1", 99)), /I-1.T99 não existe/);
});
