import assert from "node:assert/strict";
import { test } from "node:test";
import { AUDITOR, FABRIQUINHA } from "../../../etapas/publico.ts";
import { AgregadoDemanda, prDaDemanda } from "../agregado/agregado_demanda.ts";
import { ErroDeEscopo, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import {
  concluirEncerramento,
  concluirResolucaoConflito,
  LIMITE_DE_REABERTURAS_AUTOMATICAS,
  podeTentarEncerramento,
  reaberturasAutomaticasSeguidas,
  registrarBaseAtualizada,
  registrarConflitoEncerramento,
  registrarFalhaEncerramento,
  registrarIntegracao,
  registrarProblemaNoEncerramento,
  aguardarAvalDoAuditor,
  registrarTentativaEncerramento,
  retomarEncerramentoAnterior,
  solicitarIntegracao,
} from "./transicoes_encerramento.ts";
import { comTentativaAberta } from "../tentativa.ts";
import { reabrirTicket } from "./transicoes_demanda.ts";

const t0 = "2026-01-01T00:00:00Z";
const t1 = "2026-01-02T00:00:00Z";
const c = { agora: t1 };
const D = "I-1";
const tk = (ticket_id: number, etapa: string, status: string) => ({
  demanda_id: D,
  ticket_id,
  etapa,
  estado: status,
  estado_alterado_em: t0,
  criado_por: FABRIQUINHA,
});
const montar = (m: Record<string, unknown> = {}, status = "aberto", estado = "encerrar_demanda") =>
  AgregadoDemanda.parse({
    demanda: {
      id: D,
      projeto: "p",
      titulo: "t",
      tipo: "funcionalidade",
      descricao: "d",
      estado,
      estado_alterado_em: t0,
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
      enviada: true,
      branch: "fabriquinha/I-1",
    },
    tickets: [tk(1, "entender_e_desenhar", "concluido"), tk(2, "encerrar_demanda", status)],
    decisoes: [],
    evidencias: [],
    ...m,
  });
const pr = { numero: 7, url: "https://h/pr/7" };
const prDoEspaco = { ...pr, head: "s1", estado: "aberto" as const, atualizado_em: t1 };
const tentativa = (m: Record<string, unknown> = {}) => ({ demanda_id: D, base: "develop", pr, sha: "s1", ...m });
const prog = (m: Record<string, unknown> = {}) => ({
  demanda_id: D,
  branch: "fabriquinha/I-1",
  base: "develop",
  sha_verificado: "s1",
  limpeza_pendente: [],
  ...m,
});
const comProgresso = (m: Record<string, unknown> = {}, status = "aberto", pull_requests: unknown[] = [prDoEspaco]) =>
  montar({ encerramento: prog(m), pull_requests }, status);
const emConflito = (statusResolver = "aberto") =>
  montar({
    tickets: [
      tk(1, "entender_e_desenhar", "concluido"),
      tk(2, "encerrar_demanda", "aberto"),
      tk(3, "resolver_conflito", statusResolver),
    ],
    encerramento: prog({ conflito_pendente: { ticket_id: 3 } }),
    pull_requests: [prDoEspaco],
  });
const resolucao = (m: Record<string, unknown> = {}) => ({
  demanda_id: D,
  testes: true,
  fitness: true,
  sonar: true,
  sha: "s2",
  ...m,
});
const regra = (fn: () => unknown) => {
  assert.throws(fn, ErroDeRegra);
};

test("CA-1 e CA-3: primeira tentativa grava PR, branch, base da entrada e SHA, sem mutar a entrada", () => {
  const ag = montar();
  const antes = structuredClone(ag);
  const novo = registrarTentativaEncerramento(ag, tentativa(), FABRIQUINHA, c);
  assert.deepEqual(novo.encerramento, prog());
  assert.equal(novo.encerramento.base, "develop");
  assert.deepEqual(novo.pull_requests, [prDoEspaco]);
  assert.deepEqual(ag, antes);
});

test("CA-2 e CA-13: retomada reaproveita o PR; repetição idêntica devolve agregado igual; PR ou base diferentes recusam", () => {
  const ag = comProgresso();
  assert.deepEqual(registrarTentativaEncerramento(ag, tentativa(), FABRIQUINHA, c), ag);
  regra(() => registrarTentativaEncerramento(ag, tentativa({ pr: { numero: 8, url: "u" } }), FABRIQUINHA, c));
  regra(() => registrarTentativaEncerramento(ag, tentativa({ base: "main" }), FABRIQUINHA, c));
  const semPr = montar({ encerramento: prog({ sha_verificado: undefined }) });
  assert.deepEqual(prDaDemanda(registrarTentativaEncerramento(semPr, tentativa(), FABRIQUINHA, c)), prDoEspaco);
});

test("tentativa aceita limpa conflito_pendente e falha de check_final, mas mantém a de integração", () => {
  const livre = emConflito("concluido");
  const novo = registrarTentativaEncerramento(
    AgregadoDemanda.parse({
      ...livre,
      encerramento: { ...livre.encerramento, falha: { etapa: "check_final", motivo: "x" } },
    }),
    tentativa({ sha: "s2" }),
    FABRIQUINHA,
    c,
  );
  assert.equal(novo.encerramento?.conflito_pendente, undefined);
  assert.equal(novo.encerramento?.falha, undefined);
  assert.equal(novo.encerramento?.sha_verificado, "s2");
  const integ = comProgresso({ falha: { etapa: "integracao", motivo: "x" } });
  assert.equal(
    registrarTentativaEncerramento(integ, tentativa(), FABRIQUINHA, c).encerramento?.falha?.etapa,
    "integracao",
  );
});

test("a tentativa tira a espera do merge humano: a verificação só volta a valer quando o check_final passar", () => {
  const novo = registrarTentativaEncerramento(
    comProgresso({ aguardando_merge_humano: true }, "em_execucao"),
    tentativa({ sha: "s2" }),
    FABRIQUINHA,
    c,
  );
  assert.equal(novo.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(novo.encerramento?.sha_verificado, "s2");
});

test("tentativa recusa quando podeTentarEncerramento é falso, outro ator, outra demanda e estado errado", () => {
  regra(() => registrarTentativaEncerramento(emConflito("aberto"), tentativa(), FABRIQUINHA, c));
  regra(() => registrarTentativaEncerramento(montar({}, "falhou"), tentativa(), FABRIQUINHA, c));
  regra(() => registrarTentativaEncerramento(montar({}, "aberto", "em_execucao"), tentativa(), FABRIQUINHA, c));
  regra(() => registrarTentativaEncerramento(montar(), tentativa({ demanda_id: "I-2" }), FABRIQUINHA, c));
  assert.throws(() => registrarTentativaEncerramento(montar(), tentativa(), AUDITOR, c), ErroDeEscopo);
  assert.throws(() => registrarTentativaEncerramento(montar(), tentativa({ extra: 1 }), FABRIQUINHA, c));
});

test("tentativa aceita o encerrar_demanda reservado (em_execucao) e mantém as demais regras", () => {
  const novo = registrarTentativaEncerramento(montar({}, "em_execucao"), tentativa(), FABRIQUINHA, c);
  assert.deepEqual(prDaDemanda(novo), prDoEspaco);
  regra(() => registrarTentativaEncerramento(montar({}, "concluido"), tentativa(), FABRIQUINHA, c));
  regra(() => registrarTentativaEncerramento(emConflito("aberto"), tentativa(), FABRIQUINHA, c));
  const reservadoEmConflito = (r: string) => {
    const ag = emConflito(r);
    return {
      ...ag,
      tickets: ag.tickets.map((t) => (t.ticket_id === 2 ? { ...t, estado: "em_execucao" as const } : t)),
    };
  };
  regra(() => registrarTentativaEncerramento(reservadoEmConflito("aberto"), tentativa(), FABRIQUINHA, c));
  assert.equal(
    registrarTentativaEncerramento(reservadoEmConflito("concluido"), tentativa(), FABRIQUINHA, c).encerramento
      ?.conflito_pendente,
    undefined,
  );
});

test("podeTentarEncerramento: sem conflito, resolver aberto/falho/concluído, encerrar falhou, estado errado, sem ticket", () => {
  assert.equal(podeTentarEncerramento(montar()), true);
  assert.equal(podeTentarEncerramento(comProgresso()), true);
  assert.equal(podeTentarEncerramento(emConflito("concluido")), true);
  assert.equal(podeTentarEncerramento(emConflito("aberto")), false);
  assert.equal(podeTentarEncerramento(emConflito("falhou")), false);
  assert.equal(podeTentarEncerramento(montar({}, "falhou")), false);
  assert.equal(podeTentarEncerramento(montar({}, "em_execucao")), false);
  assert.equal(podeTentarEncerramento(montar({}, "aberto", "em_execucao")), false);
  assert.equal(podeTentarEncerramento(montar({ tickets: [tk(1, "entender_e_desenhar", "concluido")] })), false);
  const reaberto = reabrirTicket(emConflito("falhou"), { ticket_id: 3, instrucao: "refaça" }, AUDITOR, c);
  assert.equal(podeTentarEncerramento(reaberto), false);
});

test("CA-4: conflito cria resolver_conflito aberto, grava conflito_pendente e deixa encerrar_demanda aberto", () => {
  const ag = comProgresso({}, "em_execucao");
  const novo = registrarConflitoEncerramento(ag, { demanda_id: D }, FABRIQUINHA, c);
  assert.deepEqual(
    novo.tickets.map((t) => [t.ticket_id, t.etapa, t.estado]),
    [
      [1, "entender_e_desenhar", "concluido"],
      [2, "encerrar_demanda", "aberto"],
      [3, "resolver_conflito", "aberto"],
    ],
  );
  assert.deepEqual(novo.encerramento?.conflito_pendente, { ticket_id: 3 });
  assert.equal(novo.demanda.estado, "encerrar_demanda");
  assert.equal(novo.encerramento.integracao, undefined);
  assert.deepEqual(novo.decisoes, []);
  assert.deepEqual(novo.dependencias_ticket, []);
  assert.equal(ag.tickets.length, 2);
});

test("conflito: repetir não cria segundo ticket; recusa sem progresso, com integração, ticket inativo e estado errado", () => {
  const um = registrarConflitoEncerramento(comProgresso(), { demanda_id: D }, FABRIQUINHA, c);
  assert.deepEqual(registrarConflitoEncerramento(um, { demanda_id: D }, FABRIQUINHA, c), um);
  regra(() => registrarConflitoEncerramento(montar(), { demanda_id: D }, FABRIQUINHA, c));
  regra(() =>
    registrarConflitoEncerramento(comProgresso({ integracao: { sha: "i" } }), { demanda_id: D }, FABRIQUINHA, c),
  );
  regra(() => registrarConflitoEncerramento(comProgresso({}, "falhou"), { demanda_id: D }, FABRIQUINHA, c));
  regra(() => registrarConflitoEncerramento(montar({}, "aberto", "em_execucao"), { demanda_id: D }, FABRIQUINHA, c));
  regra(() => registrarConflitoEncerramento(montar({ tickets: [] }), { demanda_id: D }, FABRIQUINHA, c));
  assert.throws(() => registrarConflitoEncerramento(comProgresso(), { demanda_id: D }, AUDITOR, c), ErroDeEscopo);
});

test("conflito na espera do merge humano tira a espera, cria o resolver_conflito e devolve o ticket a aberto", () => {
  const esperando = comProgresso({ aguardando_merge_humano: true }, "em_execucao");
  const novo = registrarConflitoEncerramento(esperando, { demanda_id: D }, FABRIQUINHA, c);
  assert.equal(novo.encerramento?.aguardando_merge_humano, undefined);
  assert.deepEqual(novo.encerramento?.conflito_pendente, { ticket_id: 3 });
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "aberto");
});

test("base atualizada tira a espera do merge humano, grava o SHA no progresso e no PR final e devolve o ticket a aberto", () => {
  const deRodada = { ...prDoEspaco, numero: 8, rodada_id: 1 };
  const esperando = AgregadoDemanda.parse({
    ...comProgresso({ aguardando_merge_humano: true }, "em_execucao"),
    rodadas: [
      {
        demanda_id: D,
        rodada_id: 1,
        titulo: "r",
        estado: "concluida",
        estado_alterado_em: t0,
        e2e: false,
        branch: "fabriquinha/I-1-1",
      },
    ],
    pull_requests: [prDoEspaco, deRodada],
  });
  const antes = structuredClone(esperando);
  const novo = registrarBaseAtualizada(esperando, { demanda_id: D, sha: "s2" }, FABRIQUINHA, c);
  assert.deepEqual(novo.pull_requests, [{ ...prDoEspaco, head: "s2" }, deRodada]);
  assert.equal(novo.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(novo.encerramento?.sha_verificado, "s2");
  assert.equal(prDaDemanda(novo)?.head, "s2");
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "aberto");
  assert.deepEqual(esperando, antes);
});

test("base atualizada recusa sem espera do merge, com integração, sem progresso, ticket falho e outro ator", () => {
  const entrada = { demanda_id: D, sha: "s2" };
  regra(() => registrarBaseAtualizada(comProgresso({}, "em_execucao"), entrada, FABRIQUINHA, c));
  regra(() =>
    registrarBaseAtualizada(
      comProgresso({ aguardando_merge_humano: true, integracao: { sha: "i" } }),
      entrada,
      FABRIQUINHA,
      c,
    ),
  );
  regra(() => registrarBaseAtualizada(montar(), entrada, FABRIQUINHA, c));
  regra(() =>
    registrarBaseAtualizada(comProgresso({ aguardando_merge_humano: true }, "falhou"), entrada, FABRIQUINHA, c),
  );
  regra(() =>
    registrarBaseAtualizada(
      comProgresso({ aguardando_merge_humano: true }),
      { ...entrada, demanda_id: "I-2" },
      FABRIQUINHA,
      c,
    ),
  );
  assert.throws(
    () => registrarBaseAtualizada(comProgresso({ aguardando_merge_humano: true }), entrada, AUDITOR, c),
    ErroDeEscopo,
  );
});

test("CA-5: resolução verificada conclui o resolver, grava o SHA e libera a tentativa sem decisão", () => {
  const deRodada = { ...prDoEspaco, numero: 8, rodada_id: 1 };
  const ag = AgregadoDemanda.parse({
    ...emConflito("em_execucao"),
    rodadas: [
      {
        demanda_id: D,
        rodada_id: 1,
        titulo: "r",
        estado: "concluida",
        estado_alterado_em: t0,
        e2e: false,
        branch: "fabriquinha/I-1-1",
      },
    ],
    pull_requests: [prDoEspaco, deRodada],
  });
  const novo = concluirResolucaoConflito(ag, resolucao(), FABRIQUINHA, c);
  assert.deepEqual(novo.pull_requests, [{ ...prDoEspaco, head: "s2" }, deRodada]);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 3)?.estado, "concluido");
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "aberto");
  assert.equal(novo.encerramento?.sha_verificado, "s2");
  assert.deepEqual(prDaDemanda(novo), { ...prDoEspaco, head: "s2" });
  assert.deepEqual(novo.decisoes, []);
  assert.equal(novo.tickets.length, 3);
  assert.equal(podeTentarEncerramento(novo), true);
  assert.deepEqual(concluirResolucaoConflito(novo, resolucao(), FABRIQUINHA, c), novo);
});

test("resolução recusa verificação incompleta, sem conflito, resolver concluído com outro SHA ou falho", () => {
  for (const k of ["testes", "fitness", "sonar"]) {
    regra(() => concluirResolucaoConflito(emConflito(), resolucao({ [k]: false }), FABRIQUINHA, c));
  }
  regra(() => concluirResolucaoConflito(comProgresso(), resolucao(), FABRIQUINHA, c));
  regra(() => concluirResolucaoConflito(montar(), resolucao(), FABRIQUINHA, c));
  regra(() => concluirResolucaoConflito(emConflito("falhou"), resolucao(), FABRIQUINHA, c));
  regra(() => concluirResolucaoConflito(emConflito("concluido"), resolucao({ sha: "outro" }), FABRIQUINHA, c));
  regra(() => concluirResolucaoConflito(emConflito(), resolucao({ demanda_id: "I-2" }), FABRIQUINHA, c));
  assert.throws(() => concluirResolucaoConflito(emConflito(), resolucao(), AUDITOR, c), ErroDeEscopo);
});

test("falha de encerramento com causa registra infraestrutura na Tentativa", () => {
  const ag = comProgresso({}, "em_execucao");
  const novo = registrarFalhaEncerramento(
    ag,
    { demanda_id: D, etapa: "check_final", motivo: "sem resposta", causa: "tempo_limite" },
    FABRIQUINHA,
    c,
  );
  assert.deepEqual(novo.tentativas.at(-1)?.resultado, {
    tipo: "falha_infraestrutura",
    causa: "tempo_limite",
    motivo: "sem resposta",
  });
  assert.equal(novo.tickets.find((ticket) => ticket.ticket_id === 2)?.estado, "falhou");
});

const falhaEnt = (m: Record<string, unknown> = {}) => ({ demanda_id: D, etapa: "check_final", motivo: "x", ...m });
const integEnt = (m: Record<string, unknown> = {}) => ({
  demanda_id: D,
  confirmada: true,
  sha: "i1",
  limpeza_pendente: ["branch", "worktree"],
  ...m,
});
const integrada = (m: Record<string, unknown> = {}, status = "aberto") =>
  comProgresso({ integracao: { sha: "i1" }, limpeza_pendente: ["branch"], ...m }, status);

test("CA-6: falha do check final falha o ticket sem integrar, limpar nem abrir implementação; repetida é igual", () => {
  const ag = comProgresso({}, "em_execucao");
  const novo = registrarFalhaEncerramento(ag, falhaEnt(), FABRIQUINHA, c);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "falhou");
  assert.equal(novo.tickets.length, 2);
  assert.equal(novo.demanda.estado, "encerrar_demanda");
  assert.equal(novo.encerramento?.integracao, undefined);
  assert.deepEqual(novo.encerramento?.limpeza_pendente, []);
  assert.deepEqual(novo.encerramento.falha, { etapa: "check_final", motivo: "x" });
  assert.deepEqual(novo.tentativas.at(-1)?.resultado, { tipo: "interrompida", por: FABRIQUINHA, motivo: "x" });
  assert.deepEqual(registrarFalhaEncerramento(novo, falhaEnt(), FABRIQUINHA, c), novo);
  regra(() => registrarFalhaEncerramento(novo, falhaEnt({ motivo: "outro" }), FABRIQUINHA, c));
});

test("CA-9: falha da integração preserva PR e SHA e não marca a integração", () => {
  const novo = registrarFalhaEncerramento(comProgresso(), falhaEnt({ etapa: "integracao" }), FABRIQUINHA, c);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "falhou");
  assert.deepEqual(prDaDemanda(novo), prDoEspaco);
  assert.equal(novo.encerramento?.sha_verificado, "s1");
  assert.equal(novo.encerramento.integracao, undefined);
  regra(() => registrarFalhaEncerramento(montar(), falhaEnt({ etapa: "integracao" }), FABRIQUINHA, c));
});

test("CA-11: falha parcial da limpeza mantém a integração e grava as pendências; repetida é igual", () => {
  const ag = integrada({ limpeza_pendente: ["branch", "worktree"] });
  const novo = registrarFalhaEncerramento(
    ag,
    falhaEnt({ etapa: "limpeza", limpeza_pendente: ["worktree"] }),
    FABRIQUINHA,
    c,
  );
  assert.deepEqual(novo.encerramento?.integracao, { sha: "i1" });
  assert.deepEqual(novo.encerramento.limpeza_pendente, ["worktree"]);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "falhou");
  const rep = falhaEnt({ etapa: "limpeza", limpeza_pendente: ["worktree"] });
  assert.deepEqual(registrarFalhaEncerramento(novo, rep, FABRIQUINHA, c), novo);
  const outra = falhaEnt({ etapa: "limpeza", limpeza_pendente: ["branch"] });
  regra(() => registrarFalhaEncerramento(novo, outra, FABRIQUINHA, c));
  const nova = falhaEnt({ etapa: "limpeza", limpeza_pendente: ["x"] });
  regra(() => registrarFalhaEncerramento(ag, nova, FABRIQUINHA, c));
});

test("falha recusa etapa incompatível com o progresso, sem progresso, outro ator e estado errado", () => {
  regra(() => registrarFalhaEncerramento(integrada(), falhaEnt(), FABRIQUINHA, c));
  regra(() => registrarFalhaEncerramento(comProgresso(), falhaEnt({ etapa: "limpeza" }), FABRIQUINHA, c));
  regra(() => registrarFalhaEncerramento(integrada(), falhaEnt({ etapa: "limpeza" }), FABRIQUINHA, c));
  regra(() => registrarFalhaEncerramento(comProgresso(), falhaEnt({ limpeza_pendente: ["x"] }), FABRIQUINHA, c));
  regra(() => registrarFalhaEncerramento(montar(), falhaEnt(), FABRIQUINHA, c));
  regra(() => registrarFalhaEncerramento(montar({}, "aberto", "em_execucao"), falhaEnt(), FABRIQUINHA, c));
  regra(() =>
    registrarFalhaEncerramento(comProgresso({}, "aberto", []), falhaEnt({ etapa: "integracao" }), FABRIQUINHA, c),
  );
  assert.throws(() => registrarFalhaEncerramento(comProgresso(), falhaEnt(), AUDITOR, c), ErroDeEscopo);
});

test("CA-7: integração sem confirmação recusa e o progresso fica igual", () => {
  const ag = comProgresso();
  const antes = structuredClone(ag);
  regra(() => registrarIntegracao(ag, integEnt({ confirmada: false }), FABRIQUINHA, c));
  assert.deepEqual(ag, antes);
});

test("CA-8 e CA-13: integração confirmada grava SHA e limpeza e limpa a falha de integração; repetida é igual", () => {
  const ag = comProgresso({ falha: { etapa: "integracao", motivo: "x" } });
  const novo = registrarIntegracao(ag, integEnt(), FABRIQUINHA, c);
  assert.deepEqual(novo.encerramento?.integracao, { sha: "i1" });
  assert.equal(prDaDemanda(novo)?.estado, "integrado");
  assert.deepEqual(novo.encerramento.limpeza_pendente, ["branch", "worktree"]);
  assert.equal(novo.encerramento.falha, undefined);
  assert.deepEqual(registrarIntegracao(novo, integEnt(), FABRIQUINHA, c), novo);
  regra(() => registrarIntegracao(novo, integEnt({ sha: "i2" }), FABRIQUINHA, c));
});

test("integração mantém falha de outra etapa e recusa sem PR, sem progresso, ticket falho e outro ator", () => {
  const outra = comProgresso({ falha: { etapa: "limpeza", motivo: "x" } });
  assert.equal(registrarIntegracao(outra, integEnt(), FABRIQUINHA, c).encerramento?.falha?.etapa, "limpeza");
  regra(() => registrarIntegracao(comProgresso({}, "aberto", []), integEnt(), FABRIQUINHA, c));
  regra(() => registrarIntegracao(montar(), integEnt(), FABRIQUINHA, c));
  regra(() => registrarIntegracao(comProgresso({}, "falhou"), integEnt(), FABRIQUINHA, c));
  regra(() => registrarIntegracao(montar({}, "aberto", "em_execucao"), integEnt(), FABRIQUINHA, c));
  regra(() => registrarIntegracao(comProgresso(), integEnt({ demanda_id: "I-2" }), FABRIQUINHA, c));
  assert.throws(() => registrarIntegracao(comProgresso(), integEnt(), AUDITOR, c), ErroDeEscopo);
});

test("CA-10: solicitar integração marca a espera pelo merge humano e devolve o ticket; repetir é igual", () => {
  const ag = comProgresso({ falha: { etapa: "integracao", motivo: "PR fechado" } }, "em_execucao");
  const novo = solicitarIntegracao(ag, { demanda_id: D }, FABRIQUINHA, c);
  assert.equal(novo.encerramento?.aguardando_merge_humano, true);
  assert.equal(novo.encerramento.falha, undefined);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "aberto");
  assert.deepEqual(solicitarIntegracao(novo, { demanda_id: D }, FABRIQUINHA, c), novo);
  const integrado = registrarIntegracao(novo, integEnt(), FABRIQUINHA, c);
  assert.equal(integrado.encerramento?.aguardando_merge_humano, undefined);
  const outra = comProgresso({ falha: { etapa: "limpeza", motivo: "x" } });
  assert.equal(solicitarIntegracao(outra, { demanda_id: D }, FABRIQUINHA, c).encerramento?.falha?.etapa, "limpeza");
  assert.throws(
    () => solicitarIntegracao(integrada(), { demanda_id: D }, FABRIQUINHA, c),
    (e: unknown) => e instanceof ErroDeRegra && e.message.includes("falta só a limpeza: branch"),
  );
  regra(() => solicitarIntegracao(integrada({ limpeza_pendente: [] }), { demanda_id: D }, FABRIQUINHA, c));
  regra(() => solicitarIntegracao(comProgresso({}, "aberto", []), { demanda_id: D }, FABRIQUINHA, c));
  regra(() => solicitarIntegracao(montar(), { demanda_id: D }, FABRIQUINHA, c));
  assert.throws(() => solicitarIntegracao(ag, { demanda_id: D }, AUDITOR, c), ErroDeEscopo);
});

test("CA-12 e CA-13: concluir encerramento deixa a demanda concluida com o histórico; repetir é igual", () => {
  const ag = integrada({ falha: { etapa: "limpeza", motivo: "x" } }, "em_execucao");
  const novo = concluirEncerramento(ag, { demanda_id: D, limpeza_pendente: [] }, FABRIQUINHA, c);
  assert.equal(novo.demanda.estado, "concluida");
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "concluido");
  assert.equal(novo.tickets.length, 2);
  assert.deepEqual(novo.decisoes, []);
  assert.deepEqual(novo.encerramento?.limpeza_pendente, []);
  assert.equal(novo.encerramento.falha, undefined);
  assert.deepEqual(concluirEncerramento(novo, { demanda_id: D, limpeza_pendente: [] }, FABRIQUINHA, c), novo);
});

test("concluir encerramento recusa sem integração, com limpeza pendente, ticket falho e outro ator", () => {
  const fim = { demanda_id: D, limpeza_pendente: [] };
  regra(() => concluirEncerramento(comProgresso(), fim, FABRIQUINHA, c));
  regra(() => concluirEncerramento(integrada({}, "falhou"), fim, FABRIQUINHA, c));
  regra(() => concluirEncerramento(integrada(), { ...fim, limpeza_pendente: ["x"] }, FABRIQUINHA, c));
  assert.throws(() => concluirEncerramento(integrada(), fim, AUDITOR, c), ErroDeEscopo);
});

test("ponta a ponta: tentativa, conflito, resolução, falha, reabertura, integração, limpeza parcial e conclusão", () => {
  const fim = { demanda_id: D };
  let ag = registrarTentativaEncerramento(montar(), tentativa(), FABRIQUINHA, c);
  ag = registrarConflitoEncerramento(ag, fim, FABRIQUINHA, c);
  assert.equal(podeTentarEncerramento(ag), false);
  ag = concluirResolucaoConflito(ag, resolucao(), FABRIQUINHA, c);
  assert.equal(podeTentarEncerramento(ag), true);
  ag = registrarTentativaEncerramento(ag, tentativa({ sha: "s2" }), FABRIQUINHA, c);
  ag = registrarFalhaEncerramento(ag, { ...fim, etapa: "integracao", motivo: "x" }, FABRIQUINHA, c);
  ag = reabrirTicket(ag, { ticket_id: 2, instrucao: "tente de novo" }, AUDITOR, c);
  ag = registrarIntegracao(
    ag,
    { ...fim, confirmada: true, sha: "i1", limpeza_pendente: ["branch", "worktree"] },
    FABRIQUINHA,
    c,
  );
  ag = registrarTentativaEncerramento(ag, tentativa({ sha: "s2" }), FABRIQUINHA, c);
  ag = registrarFalhaEncerramento(
    ag,
    { ...fim, etapa: "limpeza", motivo: "y", limpeza_pendente: ["worktree"] },
    FABRIQUINHA,
    c,
  );
  ag = reabrirTicket(ag, { ticket_id: 2, instrucao: "limpe o que falta" }, AUDITOR, c);
  ag = concluirEncerramento(ag, { ...fim, limpeza_pendente: [] }, FABRIQUINHA, c);
  assert.equal(ag.demanda.estado, "concluida");
  assert.deepEqual(ag.encerramento?.integracao, { sha: "i1" });
  assert.equal(ag.encerramento.falha, undefined);
});

const problema = (m: Record<string, unknown> = {}) => ({
  demanda_id: D,
  passo: "manual",
  descricao: "o deploy do PR quebra",
  ...m,
});

test("CA-1: problema da Fabriquinha cancela o encerrar_demanda em execução e abre o revisar_demanda com a descrição", () => {
  const ag = comProgresso(
    { aguardando_merge_humano: true, falha: { etapa: "check_final", motivo: "x" } },
    "em_execucao",
  );
  const novo = registrarProblemaNoEncerramento(
    ag,
    problema({ passo: "check_final", descricao: "o check lint falhou" }),
    FABRIQUINHA,
    c,
  );
  assert.equal(novo.demanda.estado, "revisar_demanda");
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "cancelado");
  assert.deepEqual(novo.tickets.at(-1), {
    demanda_id: D,
    ticket_id: 3,
    etapa: "revisar_demanda",
    estado: "aberto",
    estado_alterado_em: t1,
    criado_por: FABRIQUINHA,
    titulo: "Revisar o problema do encerramento",
    descricao: "o check lint falhou",
  });
  assert.deepEqual(novo.problemas, [
    {
      demanda_id: D,
      numero: 1,
      origem: "fabriquinha",
      passo: "check_final",
      descricao: "o check lint falhou",
      registrado_em: t1,
      ticket_id: 3,
    },
  ]);
  assert.deepEqual(novo.encerramento, prog());
  assert.deepEqual(prDaDemanda(novo), prDoEspaco);
  assert.equal(novo.tentativas.at(-1)?.resultado?.tipo, "interrompida");
});

test("CA-8: a tentativa interrompida pelo problema externo grava um Ator que se relê sem perda", () => {
  const externo = { tipo: "externo" as const, ferramenta: "claude", sessao: "s1" };
  const emExecucao = comProgresso({}, "em_execucao");
  const encerrar = emExecucao.tickets.find((t) => t.ticket_id === 2);
  assert.ok(encerrar);
  const aberta = { ...emExecucao, tentativas: comTentativaAberta([], encerrar, "exec-1", t0) };
  const novo = registrarProblemaNoEncerramento(aberta, problema(), externo, c);
  assert.deepEqual(novo.tentativas.at(-1)?.resultado, {
    tipo: "interrompida",
    por: FABRIQUINHA,
    motivo: "problema registrado no encerramento",
  });
  assert.equal(novo.problemas[0]?.origem, "externo");
});

test("CA-6 e CA-8: o Auditor e a ferramenta externa registram com o ticket falho, aberto ou esperando o merge", () => {
  const externo = { tipo: "externo" as const, ferramenta: "claude", sessao: "s1" };
  const falho = comProgresso({ falha: { etapa: "integracao", motivo: "PR fechado" } }, "falhou");
  const doAuditor = registrarProblemaNoEncerramento(falho, problema(), AUDITOR, c);
  assert.equal(doAuditor.problemas[0]?.origem, "auditor");
  assert.equal(doAuditor.problemas[0].passo, "manual");
  assert.equal(doAuditor.tickets.find((t) => t.ticket_id === 2)?.estado, "cancelado");
  assert.equal(doAuditor.tentativas.length, 0);
  const esperando = comProgresso({ aguardando_merge_humano: true });
  const doExterno = registrarProblemaNoEncerramento(esperando, problema(), externo, c);
  assert.equal(doExterno.problemas[0]?.origem, "externo");
  assert.equal(doExterno.encerramento?.aguardando_merge_humano, undefined);
  const semProgresso = registrarProblemaNoEncerramento(montar(), problema(), AUDITOR, c);
  assert.equal(semProgresso.encerramento, undefined);
  assert.equal(semProgresso.demanda.estado, "revisar_demanda");
});

test("problema com conflito pendente cancela o resolver_conflito que não terminou e limpa o conflito", () => {
  const novo = registrarProblemaNoEncerramento(emConflito(), problema(), AUDITOR, c);
  assert.equal(novo.tickets.find((t) => t.ticket_id === 3)?.estado, "cancelado");
  assert.equal(novo.encerramento?.conflito_pendente, undefined);
  const resolvido = registrarProblemaNoEncerramento(emConflito("concluido"), problema(), AUDITOR, c);
  assert.equal(resolvido.tickets.find((t) => t.ticket_id === 3)?.estado, "concluido");
  assert.equal(resolvido.encerramento?.conflito_pendente, undefined);
});

test("CA-3: depois do problema, o encerramento seguinte reaproveita o mesmo PR final", () => {
  const devolvida = registrarProblemaNoEncerramento(comProgresso(), problema(), AUDITOR, c);
  const revisao = devolvida.tickets.find((t) => t.etapa === "revisar_demanda");
  const aprovada = AgregadoDemanda.parse({
    ...devolvida,
    demanda: { ...devolvida.demanda, estado: "encerrar_demanda" },
    tickets: [
      ...devolvida.tickets.map((t) => (t === revisao ? { ...t, estado: "concluido" } : t)),
      tk(4, "encerrar_demanda", "aberto"),
    ],
  });
  assert.equal(podeTentarEncerramento(aprovada), true);
  const novo = registrarTentativaEncerramento(aprovada, tentativa({ sha: "s2" }), FABRIQUINHA, c);
  assert.equal(prDaDemanda(novo)?.numero, pr.numero);
  assert.equal(novo.encerramento?.base, "develop");
});

test("CA-7, CA-9 e CA-10: recusa sem descrição, fora do encerramento, com o PR integrado, outro ator e outra demanda", () => {
  const antes = structuredClone(comProgresso());
  assert.throws(
    () => registrarProblemaNoEncerramento(comProgresso(), problema({ descricao: "  " }), AUDITOR, c),
    /descreva o problema/,
  );
  assert.throws(
    () => registrarProblemaNoEncerramento(comProgresso(), problema({ descricao: undefined }), AUDITOR, c),
    /descricao/,
  );
  assert.throws(
    () => registrarProblemaNoEncerramento(montar({}, "aberto", "em_execucao"), problema(), AUDITOR, c),
    (e: unknown) =>
      e instanceof ErroDeRegra &&
      e.message.includes("o problema só se registra com a demanda em encerramento ou concluída"),
  );
  assert.throws(
    () => registrarProblemaNoEncerramento(integrada(), problema(), AUDITOR, c),
    (e: unknown) => e instanceof ErroDeRegra && e.message.includes("o PR final já foi integrado"),
  );
  assert.throws(
    () => registrarProblemaNoEncerramento(comProgresso(), problema(), { tipo: "agente", trabalho_id: "e" }, c),
    ErroDeEscopo,
  );
  regra(() => registrarProblemaNoEncerramento(comProgresso(), problema({ demanda_id: "I-2" }), AUDITOR, c));
  assert.deepEqual(comProgresso(), antes);
});

test("CA-3: a espera do aval devolve o ticket sem problema, sem reabertura e sem ir ao merge humano", () => {
  const ag = comProgresso({}, "em_execucao");
  const esperar = (alvo: AgregadoDemanda) => aguardarAvalDoAuditor(alvo, { demanda_id: D }, FABRIQUINHA, c);
  const esperando = esperar(ag);

  assert.equal(esperando.tickets.find((t) => t.ticket_id === 2)?.estado, "aberto");
  assert.equal(esperando.tickets.length, ag.tickets.length);
  assert.deepEqual(esperando.problemas, ag.problemas);
  assert.equal(esperando.demanda.estado, "encerrar_demanda");
  assert.equal(esperando.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(reaberturasAutomaticasSeguidas(esperando, "check"), 0);
  assert.deepEqual(esperar(esperando), esperando);
  regra(() => esperar(integrada()));
  regra(() => esperar(comProgresso({}, "falhou")));
  regra(() => aguardarAvalDoAuditor(ag, { demanda_id: "I-2" }, FABRIQUINHA, c));
  assert.throws(() => aguardarAvalDoAuditor(ag, { demanda_id: D }, AUDITOR, c), ErroDeEscopo);

  const reprovada = registrarProblemaNoEncerramento(esperando, problema(), AUDITOR, c);
  assert.deepEqual([reprovada.demanda.estado, reprovada.problemas.at(-1)?.origem], ["revisar_demanda", "auditor"]);
});

const prIntegrado = { ...prDoEspaco, estado: "integrado" as const };
const concluida = (m: Record<string, unknown> = {}, estado = "concluida") =>
  montar(
    { encerramento: prog({ integracao: { sha: "i1" } }), pull_requests: [prIntegrado], ...m },
    "concluido",
    estado,
  );

test("CA-1: problema na demanda concluída guarda o encerramento anterior, zera o atual e abre o revisar_demanda", () => {
  const ag = concluida();
  const antes = structuredClone(ag);
  const novo = registrarProblemaNoEncerramento(ag, problema(), AUDITOR, c);
  assert.equal(novo.demanda.estado, "revisar_demanda");
  assert.equal(novo.demanda.estado_alterado_em, t1);
  assert.equal(novo.encerramento, undefined);
  assert.equal(prDaDemanda(novo), undefined);
  assert.deepEqual(novo.encerramentos_anteriores, [
    {
      demanda_id: D,
      numero: 1,
      base: "develop",
      integracao: { sha: "i1" },
      pr: { numero: 7, url: "https://h/pr/7", head: "s1", estado: "integrado", atualizado_em: t1 },
    },
  ]);
  assert.deepEqual(novo.tickets.at(-1), {
    demanda_id: D,
    ticket_id: 3,
    etapa: "revisar_demanda",
    estado: "aberto",
    estado_alterado_em: t1,
    criado_por: FABRIQUINHA,
    titulo: "Revisar o problema do encerramento",
    descricao: "o deploy do PR quebra",
  });
  assert.equal(novo.tickets.find((t) => t.ticket_id === 2)?.estado, "concluido");
  assert.deepEqual(novo.problemas, [
    {
      demanda_id: D,
      numero: 1,
      origem: "auditor",
      passo: "manual",
      descricao: "o deploy do PR quebra",
      registrado_em: t1,
      ticket_id: 3,
    },
  ]);
  assert.deepEqual(ag, antes);
});

test("a ferramenta externa também reabre a demanda concluída e os PRs das rodadas ficam", () => {
  const externo = { tipo: "externo" as const, ferramenta: "claude", sessao: "s1" };
  const rodada = {
    demanda_id: D,
    rodada_id: 1,
    titulo: "r",
    estado: "concluida",
    estado_alterado_em: t0,
    e2e: false,
    branch: "fabriquinha/I-1-1",
  };
  const prDaRodada = { ...prIntegrado, numero: 5, url: "https://h/pr/5", rodada_id: 1 };
  const ag = concluida({ rodadas: [rodada], pull_requests: [prDaRodada, prIntegrado] });
  const novo = registrarProblemaNoEncerramento(ag, problema(), externo, c);
  assert.equal(novo.problemas[0]?.origem, "externo");
  assert.deepEqual(novo.pull_requests, [prDaRodada]);
});

test("a demanda concluída reaberta parte da base: a partida da predecessora some", () => {
  const base = concluida();
  const partida = { branch: "fabriquinha/I-0", commit: "c1" };
  const ag = concluida({ demanda: { ...base.demanda, partida } });
  assert.deepEqual(ag.demanda.partida, partida);
  assert.equal(registrarProblemaNoEncerramento(ag, problema(), AUDITOR, c).demanda.partida, undefined);
});

test("CA-5: a demanda reaberta encerra de novo com um PR final novo e o anterior fica integrado, com o SHA do merge", () => {
  const devolvida = registrarProblemaNoEncerramento(concluida(), problema(), AUDITOR, c);
  const revisao = devolvida.tickets.find((t) => t.etapa === "revisar_demanda");
  const aprovada = AgregadoDemanda.parse({
    ...devolvida,
    demanda: { ...devolvida.demanda, estado: "encerrar_demanda" },
    tickets: [
      ...devolvida.tickets.map((t) => (t === revisao ? { ...t, estado: "concluido" } : t)),
      tk(4, "encerrar_demanda", "aberto"),
    ],
  });
  assert.equal(podeTentarEncerramento(aprovada), true);
  const novoPr = { numero: 8, url: "https://h/pr/8" };
  const segundo = registrarTentativaEncerramento(
    aprovada,
    tentativa({ pr: novoPr, base: "main", sha: "s9" }),
    FABRIQUINHA,
    c,
  );
  assert.equal(prDaDemanda(segundo)?.numero, 8);
  assert.equal(prDaDemanda(segundo)?.estado, "aberto");
  assert.equal(segundo.encerramento?.base, "main");
  assert.equal(segundo.encerramento.integracao, undefined);
  assert.equal(segundo.pull_requests.length, 1);
  assert.equal(segundo.encerramentos_anteriores[0]?.pr.numero, 7);
  assert.equal(segundo.encerramentos_anteriores[0].pr.estado, "integrado");
  assert.equal(segundo.encerramentos_anteriores[0].integracao.sha, "i1");

  const integrado = registrarIntegracao(
    segundo,
    { demanda_id: D, confirmada: true, sha: "i2", limpeza_pendente: [] },
    FABRIQUINHA,
    c,
  );
  const concluido = concluirEncerramento(integrado, { demanda_id: D, limpeza_pendente: [] }, FABRIQUINHA, c);
  const reaberta = registrarProblemaNoEncerramento(concluido, problema(), AUDITOR, c);
  assert.deepEqual(
    reaberta.encerramentos_anteriores.map((anterior) => [anterior.numero, anterior.pr.numero, anterior.integracao.sha]),
    [
      [1, 7, "i1"],
      [2, 8, "i2"],
    ],
  );
  assert.equal(reaberta.problemas.length, 2);
});

test("I-435 D-1: a demanda reaberta sem PR novo retoma o encerramento anterior, já integrado, para limpar", () => {
  const devolvida = registrarProblemaNoEncerramento(concluida(), problema(), AUDITOR, c);
  const aprovada = AgregadoDemanda.parse({
    ...devolvida,
    demanda: { ...devolvida.demanda, estado: "encerrar_demanda" },
    tickets: [
      ...devolvida.tickets.map((t) => (t.etapa === "revisar_demanda" ? { ...t, estado: "concluido" } : t)),
      tk(4, "encerrar_demanda", "em_execucao"),
    ],
  });
  const entrada = { demanda_id: D, limpeza_pendente: ["branch_local:fabriquinha/I-1"] };
  const retomada = retomarEncerramentoAnterior(aprovada, entrada, FABRIQUINHA);
  assert.deepEqual(retomada.encerramento, {
    demanda_id: D,
    branch: "fabriquinha/I-1",
    base: "develop",
    integracao: { sha: "i1" },
    limpeza_pendente: ["branch_local:fabriquinha/I-1"],
  });
  assert.deepEqual(retomada.pull_requests, [prIntegrado]);
  assert.deepEqual(retomada.encerramentos_anteriores, []);

  regra(() => retomarEncerramentoAnterior(retomada, entrada, FABRIQUINHA));
  regra(() => retomarEncerramentoAnterior({ ...aprovada, encerramentos_anteriores: [] }, entrada, FABRIQUINHA));
  const semReserva = { ...aprovada, tickets: aprovada.tickets.map((t) => ({ ...t, estado: "concluido" as const })) };
  regra(() => retomarEncerramentoAnterior(semReserva, entrada, FABRIQUINHA));
  assert.throws(() => retomarEncerramentoAnterior(aprovada, entrada, AUDITOR), ErroDeEscopo);
});

test("CA-7: arquivada e cancelada recusam o problema com a mensagem nova e nada muda", () => {
  for (const estado of ["arquivada", "cancelada"]) {
    const ag = concluida({}, estado);
    const antes = structuredClone(ag);
    assert.throws(
      () => registrarProblemaNoEncerramento(ag, problema(), AUDITOR, c),
      (e: unknown) =>
        e instanceof ErroDeRegra &&
        e.message.startsWith("o problema só se registra com a demanda em encerramento ou concluída"),
    );
    assert.deepEqual(ag, antes);
  }
});

test("a demanda concluída só reabre pelo Auditor ou pela ferramenta externa e só com o encerramento integrado", () => {
  assert.throws(() => registrarProblemaNoEncerramento(concluida(), problema(), FABRIQUINHA, c), ErroDeEscopo);
  assert.throws(
    () => registrarProblemaNoEncerramento(concluida(), problema(), { tipo: "agente", trabalho_id: "e" }, c),
    ErroDeEscopo,
  );
  regra(() => registrarProblemaNoEncerramento(concluida({ encerramento: undefined }), problema(), AUDITOR, c));
  regra(() => registrarProblemaNoEncerramento(concluida(), problema({ demanda_id: "I-2" }), AUDITOR, c));
  assert.throws(() => registrarProblemaNoEncerramento(concluida(), problema({ descricao: " " }), AUDITOR, c));
});

const problemaGravado = (numero: number, campos: Record<string, unknown> = {}) => ({
  demanda_id: D,
  numero,
  origem: "fabriquinha",
  passo: "check_final",
  descricao: "d",
  registrado_em: t0,
  ticket_id: 1,
  ...campos,
});

test("CA-5: as reaberturas automáticas seguidas contam só as da Fabriquinha depois da última à mão", () => {
  const deOrigem = (...origens: string[]) =>
    montar({ problemas: origens.map((origem, i) => problemaGravado(i + 1, { origem })) });
  for (const tipo of ["check", "comentario"] as const) {
    assert.equal(reaberturasAutomaticasSeguidas(deOrigem(), tipo), 0);
    assert.equal(
      reaberturasAutomaticasSeguidas(deOrigem("fabriquinha", "fabriquinha"), tipo),
      LIMITE_DE_REABERTURAS_AUTOMATICAS,
    );
    assert.equal(reaberturasAutomaticasSeguidas(deOrigem("fabriquinha", "auditor", "fabriquinha"), tipo), 1);
    assert.equal(reaberturasAutomaticasSeguidas(deOrigem("fabriquinha", "externo"), tipo), 0);
  }
});

test("CA-12: a conta das reaberturas é por tipo, um tipo não interrompe o outro e o problema com os dois conta nos dois", () => {
  const porCheck = { checks_falhos: ["u"], comentarios_abertos: 0 };
  const porComentario = { checks_falhos: [], comentarios_abertos: 2 };
  const porOsDois = { checks_falhos: ["u"], comentarios_abertos: 1 };
  const ag = montar({
    problemas: [porCheck, porComentario, porCheck, porOsDois].map((campos, i) => problemaGravado(i + 1, campos)),
  });
  assert.equal(reaberturasAutomaticasSeguidas(ag, "check"), 3);
  assert.equal(reaberturasAutomaticasSeguidas(ag, "comentario"), 2);
});

test("CA-12: o problema com só um dos dois campos conta apenas no tipo dele", () => {
  const ag = montar({
    problemas: [problemaGravado(1, { checks_falhos: ["u"] }), problemaGravado(2, { comentarios_abertos: 1 })],
  });
  assert.equal(reaberturasAutomaticasSeguidas(ag, "check"), 1);
  assert.equal(reaberturasAutomaticasSeguidas(ag, "comentario"), 1);
});
