import assert from "node:assert/strict";
import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { TicketDemanda } from "../../../processo/publico.ts";
import { catalogoDaEtapa, EtapaTicket, skillsEmbutidasDaEtapa } from "../../../etapas/publico.ts";
import { PACOTE } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import { HarnessPi, skillDoTipo } from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { registrarProjeto } from "../../../../../../apoio-testes/demandas_de_teste.ts";
import { alterarPersona } from "../../../../sessoes/publico.ts";
import { projetosCadastrados } from "../projetos_cadastrados.ts";
import { lancamentoDoTicket } from "./lancamento_do_ticket.ts";

process.env.PI_CODING_AGENT_DIR = mkdtempSync(join(tmpdir(), "fabriquinha-pi-do-auditor-"));
const base = {
  raiz: "/r",
  sessao: "s",
  dir: "/r/execucoes/E-1",
  repositorio: tmpdir(),
  modo: "autonomo" as const,
  skills: [] as string[],
};
/** A linha de comando que o adapter pi monta do lançamento do ticket. */
const argumentosDoAgenteDoTicket = (entrada: Parameters<typeof lancamentoDoTicket>[0]): string[] =>
  new HarnessPi().argumentosDoLancamento(lancamentoDoTicket(entrada), { caminhoNoAmbiente: (caminho) => caminho });
const ticket = (campos: Partial<TicketDemanda> = {}) =>
  ({ etapa: "implementar", ...campos }) as unknown as TicketDemanda;
const daEtapa = {
  etapa: "implementar" as const,
  configuracao_agente: { modelo: { provedor: "p2", nome: "m2" }, effort: "low" as const },
};
const flags = (args: string[], flag: string) => args.flatMap((a, i) => (args[i - 1] === flag ? [a] : []));

test("o lançamento é do ticket, com a sessão, a pasta e o repositório de onde vem a confiança", () => {
  assert.partialDeepStrictEqual(lancamentoDoTicket({ ...base, ticket: ticket(), etapasDoProjeto: [] }), {
    tipo: "ticket",
    sessao: "s",
    dir: "/r/execucoes/E-1",
    repositorio: tmpdir(),
  });
});

test("o pi roda sem a descoberta de skills e só com as entregues, uma por --skill (CA-21)", () => {
  const skills = ["revisao-sql", "artefato-plano"];
  const args = argumentosDoAgenteDoTicket({
    ...base,
    skills,
    ticket: ticket({ etapa: "planejar" }),
    etapasDoProjeto: [],
  });
  assert.ok(args.includes("--no-skills"));
  assert.deepEqual(
    flags(args, "--skill"),
    skills.map((nome) => join(base.dir, "skills", nome)),
  );
});

test("as ferramentas vão ao pi por etapa, sem SubagentWorkflow nem steer_subagent (CA-1, CA-2)", () => {
  const semSubagentes = "read,bash,edit,write,perguntar";
  const comSubagentes = `${semSubagentes},Agent,get_subagent_result`;
  const esperado = {
    encerrar_rodada: semSubagentes,
    ajustar_resultado: semSubagentes,
    resolver_conflito: semSubagentes,
    planejar: comSubagentes,
    implementar: comSubagentes,
    revisar_rodada: comSubagentes,
    revisar_demanda: comSubagentes,
  } as const;
  for (const [etapa, ferramentas] of Object.entries(esperado)) {
    const args = argumentosDoAgenteDoTicket({
      ...base,
      ticket: ticket({ etapa: etapa as EtapaTicket }),
      etapasDoProjeto: [],
    });
    assert.deepEqual(flags(args, "--tools"), [ferramentas], etapa);
  }
});

test("a consulta de revisar_rodada traz as ferramentas da etapa e mantém as exclusões (CA-4, CA-5)", () => {
  const args = argumentosDoAgenteDoTicket({
    ...base,
    modo: "consulta",
    ticket: ticket({ etapa: "revisar_rodada" }),
    etapasDoProjeto: [],
  });
  assert.deepEqual(flags(args, "--tools"), ["read,bash,edit,write,perguntar,Agent,get_subagent_result"]);
  assert.deepEqual(flags(args, "--exclude-tools"), ["ask_user_question,edit,write,bash,powershell"]);
  assert.ok(args.includes("--no-skills"));
  assert.deepEqual(
    flags(args, "-e").map((e) => e.split(/[\\/]/).at(-1)),
    ["guarda.ts", "pergunta.ts", "tempo_limite.ts", "protecoes_dos_subagentes.ts", "uso_dos_subagentes.ts"],
  );
});

test("modelo e effort: ticket, senão etapa do projeto, senão nenhum flag (CA-4 a CA-6)", () => {
  const doTicket = ticket({ configuracao_agente: { modelo: { provedor: "p1", nome: "m1" }, effort: "high" } });
  const a = argumentosDoAgenteDoTicket({ ...base, ticket: doTicket, etapasDoProjeto: [daEtapa] });
  assert.deepEqual([flags(a, "--provider"), flags(a, "--model"), flags(a, "--thinking")], [["p1"], ["m1"], ["high"]]);
  const b = argumentosDoAgenteDoTicket({ ...base, ticket: ticket(), etapasDoProjeto: [daEtapa] });
  assert.deepEqual([flags(b, "--provider"), flags(b, "--model"), flags(b, "--thinking")], [["p2"], ["m2"], ["low"]]);
  const c = argumentosDoAgenteDoTicket({ ...base, ticket: ticket(), etapasDoProjeto: [{ etapa: "planejar" }] });
  for (const f of ["--provider", "--model", "--thinking"]) assert.deepEqual(flags(c, f), []);
});

test("pacote real: toda skill de agente do catálogo existe, em todas as etapas", () => {
  for (const etapa of EtapaTicket.options) {
    const doCatalogo = catalogoDaEtapa(etapa)
      .filter((item) => item.produtor === "agente")
      .map((item) => skillDoTipo(item.tipo));
    assert.deepEqual(skillsEmbutidasDaEtapa(etapa), doCatalogo, `skills do catálogo para ${etapa}`);
    for (const skill of doCatalogo) assert.ok(existsSync(join(PACOTE, "skills", skill)), `${skill} falta no pacote`);
  }
});

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const PERSONA_DESENVOLVIMENTO = 1;
const PERSONA_REVISAO = 2;

function argumentosDoTicketDoProjeto(
  banco: ReturnType<typeof abrirBancoTemporario>["banco"],
  ticketLancado: TicketDemanda,
): string[] {
  const { etapas } = projetosCadastrados().projetoExistente(banco, "loja");
  return argumentosDoAgenteDoTicket({ ...base, ticket: ticketLancado, etapasDoProjeto: etapas });
}

function bancoComProjetoAlocado(etapas: { etapa: string; persona_id: number; effort?: "high" }[]) {
  const { banco } = abrirBancoTemporario();
  registrarProjeto(banco, {
    nome: "loja",
    branch_base: "main",
    chave_sonarqube: "k",
    raiz_git: "/nao/existe",
    hospedagem: "github",
    etapas,
    verificacoes: {
      fitness: [{ nome: "f", comando: "true", descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
    },
  });
  return banco;
}

test("o modelo e o effort da persona alocada vão ao pi quando o ticket e a alocação não dizem nada (CA-4)", () => {
  const banco = bancoComProjetoAlocado([{ etapa: "revisar_rodada", persona_id: PERSONA_REVISAO }]);
  const args = argumentosDoTicketDoProjeto(banco, ticket({ etapa: "revisar_rodada" }));
  assert.deepEqual(
    [flags(args, "--provider"), flags(args, "--model"), flags(args, "--thinking")],
    [["claude-bridge"], ["claude-opus-5-5"], ["medium"]],
  );
});

test("a sobreposição de effort da alocação vence o effort da persona, e o modelo segue o da persona (CA-5)", () => {
  const banco = bancoComProjetoAlocado([{ etapa: "implementar", persona_id: PERSONA_DESENVOLVIMENTO, effort: "high" }]);
  const args = argumentosDoTicketDoProjeto(banco, ticket());
  assert.deepEqual([flags(args, "--model"), flags(args, "--thinking")], [["claude-sonnet-5-5"], ["high"]]);
});

test("o modelo e o effort do ticket vencem os da persona (CA-6)", () => {
  const banco = bancoComProjetoAlocado([{ etapa: "implementar", persona_id: PERSONA_DESENVOLVIMENTO, effort: "high" }]);
  const doTicket = ticket({
    configuracao_agente: { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" }, effort: "low" },
  });
  const args = argumentosDoTicketDoProjeto(banco, doTicket);
  assert.deepEqual([flags(args, "--model"), flags(args, "--thinking")], [["claude-opus-5-5"], ["low"]]);
});

test("trocar o modelo da persona vale para o próximo ticket (CA-8)", () => {
  const banco = bancoComProjetoAlocado([{ etapa: "implementar", persona_id: PERSONA_DESENVOLVIMENTO }]);
  assert.deepEqual(flags(argumentosDoTicketDoProjeto(banco, ticket()), "--model"), ["claude-sonnet-5-5"]);
  alterarPersona(
    banco,
    PERSONA_DESENVOLVIMENTO,
    { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } },
    "2026-12-08T10:00:00.000Z",
  );
  assert.deepEqual(flags(argumentosDoTicketDoProjeto(banco, ticket()), "--model"), ["claude-opus-5-5"]);
});

test("o projeto conduzido traz a persona alocada de cada etapa com a configuração já combinada", () => {
  const banco = bancoComProjetoAlocado([{ etapa: "implementar", persona_id: PERSONA_REVISAO, effort: "high" }]);
  const { etapas } = projetosCadastrados().projetoExistente(banco, "loja");
  const implementar = etapas.find((e) => e.etapa === "implementar");
  assert.partialDeepStrictEqual(implementar, {
    persona_id: PERSONA_REVISAO,
    configuracao_agente: { modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" }, effort: "high" },
  });
});
