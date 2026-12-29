/**
 * I-364 (CA-1, 3, 6, 7, 9): a demanda dependente começa quando a revisão integral da predecessora é aprovada, parte da ponta
 * da branch dela, só encerra depois do merge do PR final da predecessora e é cancelada com ela. Banco e git reais numa raiz
 * temporária, o pi e o `gh` falsos; só os agentes (planejar e revisão integral) são o teste.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUDITOR,
  Endereco,
  cicloDoDespacho,
  decidirGate,
  esperarPreparacoesDaAprovacao,
  ultimasRecusas,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import {
  CATALOGO_DO_CICLO_DE_VIDA,
  cicloDeVidaNoContexto,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { integrarPR } from "../../apoio-testes/repositorio_de_teste.ts";
import { liberacaoDasDemandas } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import {
  bloqueiosDaDemanda,
  predecessorasDasDemandas,
  predecessorasDe,
} from "../../src/server/system/api/demandas/leituras/predecessoras.ts";
import { textoDoMotivoDeRecusa } from "../../src/server/web/telas/inicio/inicio.ts";
import { cancelarDemandaEmCascata } from "../../src/server/system/api/demandas/cancelamento_em_cascata.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../src/server/system/banco_da_fabriquinha.ts";
import {
  abrirPortao,
  agente,
  agenteDaExecucaoAberta,
  agenteMudo,
  aprovarRodada,
  atual,
  comoAgente,
  decidirComoRevisor,
  fecharPortao,
  MENSAGEM_PR,
  despachoComEsperaCurta as deps,
  encerrar,
  pi,
  revisaoIntegral,
  rodadaDe,
  rodadaEmEncerramento,
} from "../apoio-execucao.ts";
import {
  base,
  type Cenario,
  ciclo,
  criarCenario,
  CTX,
  demanda,
  demandaAprovada,
  esperar,
  git,
  gravarLimiteParalelismo,
  proporPlanoDoAgente,
} from "../apoio.ts";
import { ghFalso } from "../falsos.ts";

const gh = ghFalso(base);

const ultimo = (c: Cenario, id: string, etapa: string) =>
  demanda(c, id)
    .tickets.filter((t) => t.etapa === etapa)
    .at(-1);
const branchDa = (c: Cenario, id: string) => demanda(c, id).demanda.branch;
const prFinalDa = (c: Cenario, id: string) =>
  gh.prs().find((p) => p.head === branchDa(c, id) && p.base === "main" && p.estado !== "fechado");

/**
 * Despacha como `despacharComAgente`, mas espera só o pi da dependente: o encerrar_demanda da predecessora, que espera o
 * merge, é despachado a cada ciclo e não abre pi.
 */
async function despacharEsperandoOAgenteDaDependente(c: Cenario, agirComoAgente: () => Promise<void> | void) {
  fecharPortao();
  pi.roteirizar([{ agente: agenteMudo, uso: null }]);
  const fins = cicloDoDespacho(modulosDoCicloDeTeste(c.banco), c.config, deps(), liberacaoDasDemandas(c.banco));
  await esperar(() => pi.prompts().length >= 1, "o pi da dependente receber o prompt");
  await agirComoAgente();
  abrirPortao();
  await Promise.all(fins);
}

const revisarRodadaDaDependente = (c: Cenario, id: string) =>
  despacharEsperandoOAgenteDaDependente(c, async () => {
    await decidirComoRevisor(c, id, { resultado: "aprovado" });
  });

const encerrarRodadaDaDependente = (c: Cenario, id: string) =>
  despacharEsperandoOAgenteDaDependente(c, () => {
    comoAgente(c, id, atual(c, id, "encerrar_rodada").ticket_id, [
      ["mensagem_pr", MENSAGEM_PR],
      ["aula_codigo", { resumo: "aula" }],
    ]);
  });

const aprovarRevisaoIntegralDaDependente = (c: Cenario, id: string) =>
  despacharEsperandoOAgenteDaDependente(c, async () => {
    const ticket = ultimo(c, id, "revisar_demanda");
    assert.equal(ticket?.estado, "em_execucao", "a revisão integral espera a decisão do agente");
    comoAgente(c, id, ticket.ticket_id, [
      ["comprovacao_criterios", { criterios: [{ id: "CA-1", atendido: true, arquivos: [] }] }],
      ["testes_estresse", { aplicavel: false, cenarios: [], justificativa: "sem carga" }],
      ["analise_seguranca", { aplicavel: false, ameacas: [], achados: [], justificativa: "sem superfície" }],
    ]);
    await decidirGate(
      modulosDoCicloDeTeste(c.banco),
      "gate_revisao_demanda",
      Endereco.daDemanda(id),
      { resultado: "aprovado" },
      agenteDaExecucaoAberta(c, { demanda_id: id, ticket_id: ticket.ticket_id }),
    );
  });

const bloqueiosDoCartao = (c: Cenario, id: string) =>
  bloqueiosDaDemanda(
    CATALOGO_DO_CICLO_DE_VIDA,
    predecessorasDe(
      predecessorasDasDemandas(montarCicloDeVidaDoBanco(c.banco), montarDemandasDoBanco(c.banco), [id]),
      id,
    ),
  ).map((p) => p.demanda_id);

/** A predecessora com a revisão integral aprovada e o PR final publicado, esperando o merge humano. */
async function predecessoraEsperandoOMerge(c: Cenario): Promise<string> {
  const predecessora = await rodadaEmEncerramento(c);
  await encerrar(c, predecessora);
  await aprovarRodada(c, predecessora, 1);
  await revisaoIntegral(c, predecessora, "aprovada");
  await ciclo(c, deps());
  await ciclo(c, deps());
  assert.equal(demanda(c, predecessora).encerramento?.aguardando_merge_humano, true);
  assert.equal(prFinalDa(c, predecessora)?.estado, "aberto");
  return predecessora;
}

/**
 * A dependente liberada pela revisão integral da predecessora, que o agendador despacha no `planejar`: a worktree dela nasce
 * na ponta da branch da predecessora e o plano aguarda o Auditor.
 */
async function dependenteQueComecouNaPredecessora(
  c: Cenario,
): Promise<{ predecessora: string; dependente: string; pontaDaPredecessora: string }> {
  gh.zerar();
  gravarLimiteParalelismo(c.banco, 4);
  const predecessora = await predecessoraEsperandoOMerge(c);
  const pontaDaPredecessora = git(c.repo, "rev-parse", branchDa(c, predecessora));
  const dependente = await demandaAprovada(c, [predecessora]);
  assert.deepEqual(bloqueiosDoCartao(c, dependente), [], "o cartão deixa de mostrar a predecessora como bloqueio");

  pi.roteirizar([{ uso: null, eventos: [{ pausaMs: 500 }] }]);
  const planejamento = ciclo(c, deps());
  await esperar(() => pi.prompts().length >= 1, "o pi receber o prompt do planejamento da dependente");
  assert.equal(ultimo(c, dependente, "planejar")?.estado, "em_execucao");
  proporPlanoDoAgente(
    c.banco,
    dependente,
    {
      demanda_id: dependente,
      criterios: ["CA-1"],
      decisoes: [],
      rodadas: [
        { demanda_id: dependente, rodada_id: 1, titulo: "Rodada 1", e2e: false, criterios: ["CA-1"], depende: [] },
      ],
      tickets: [{ demanda_id: dependente, ticket_id: 1, rodada_id: 1, titulo: "Ticket 1.1", descricao: "d" }],
    },
    { tipo: "agente", trabalho_id: "execucao-1" },
  );
  await planejamento;
  assert.equal(demanda(c, dependente).demanda.estado, "gate_planejamento");

  assert.deepEqual(demanda(c, dependente).demanda.partida, {
    branch: branchDa(c, predecessora),
    commit: pontaDaPredecessora,
  });
  assert.equal(git(c.repo, "merge-base", branchDa(c, predecessora), branchDa(c, dependente)), pontaDaPredecessora);
  return { predecessora, dependente, pontaDaPredecessora };
}

test("I-364 CA-1, CA-3, CA-6, CA-7: a dependente parte da ponta da predecessora, espera o merge dela para encerrar e publica só os commits dela", async (t) => {
  const c = criarCenario(t);
  const { predecessora, dependente } = await dependenteQueComecouNaPredecessora(c);

  await decidirGate(
    modulosDoCicloDeTeste(c.banco),
    "gate_planejamento",
    Endereco.daDemanda(dependente),
    { resultado: "aprovado" },
    AUDITOR,
  );
  await esperarPreparacoesDaAprovacao();
  abrirPortao();
  pi.roteirizar([{ agente, uso: null }]);
  await ciclo(c, deps());
  assert.equal(rodadaDe(c, dependente, 1)?.estado, "revisar_rodada");
  await revisarRodadaDaDependente(c, dependente);
  await encerrarRodadaDaDependente(c, dependente);
  await aprovarRodada(c, dependente, 1);
  await aprovarRevisaoIntegralDaDependente(c, dependente);

  const prsAntes = gh.prs().length;
  await ciclo(c, deps());
  assert.equal(demanda(c, dependente).demanda.estado, "encerrar_demanda");
  assert.equal(ultimo(c, dependente, "encerrar_demanda")?.estado, "aberto");
  assert.equal(gh.prs().length, prsAntes, "nenhum PR final da dependente foi publicado");
  assert.equal(prFinalDa(c, dependente), undefined);
  const [, recusa] = [...ultimasRecusas()].find(([e]) => e.demanda_id === dependente) ?? [];
  assert.deepEqual(recusa, { tipo: "aguarda_merge_da_predecessora", aguarda: [Endereco.daDemanda(predecessora)] });
  assert.equal(
    textoDoMotivoDeRecusa({ tipo: "aguarda_merge_da_predecessora", aguarda: [predecessora] }),
    `Aguarda o merge do PR final da ${predecessora}`,
  );

  const prDaPredecessora = prFinalDa(c, predecessora);
  assert.ok(prDaPredecessora);
  await integrarPR({ raiz_git: c.repo, hospedagem: "github" }, String(prDaPredecessora.id));
  await ciclo(c, deps());
  assert.equal(demanda(c, predecessora).demanda.estado, "concluida");
  await ciclo(c, deps());
  await ciclo(c, deps());

  const prFinal = prFinalDa(c, dependente);
  assert.equal(prFinal?.estado, "aberto");
  assert.equal(demanda(c, dependente).encerramento?.aguardando_merge_humano, true);
  const commitsDaDependente = git(c.bare, "log", "--no-merges", "--format=%s", `main..${branchDa(c, dependente)}`)
    .split("\n")
    .filter(Boolean);
  assert.ok(commitsDaDependente.length > 0);
  for (const assunto of commitsDaDependente) {
    assert.match(
      assunto,
      new RegExp(`\\[${dependente}\\.T\\d+\\]`),
      "só commits registrados pelos tickets da dependente",
    );
  }
  assert.equal(
    git(c.bare, "log", "--format=%s", `main..${branchDa(c, dependente)}`, "--grep", `\\[${predecessora}\\.T`),
    "",
  );
});

test("I-364 CA-9: cancelar a predecessora cancela a dependente que já começou a partir dela", async (t) => {
  const c = criarCenario(t);
  const { predecessora, dependente } = await dependenteQueComecouNaPredecessora(c);

  const { canceladas } = cancelarDemandaEmCascata(
    cicloDeVidaNoContexto(c.banco, CTX),
    montarDemandasDoBanco(c.banco),
    predecessora,
    AUDITOR,
  );
  assert.deepEqual([...canceladas].sort(), [predecessora, dependente].sort());
  assert.equal(demanda(c, predecessora).demanda.estado, "cancelada");
  assert.equal(demanda(c, dependente).demanda.estado, "cancelada");
});
