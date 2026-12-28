/**
 * Seção 12 de comparacao-sdlc-implementacao.md, CA-SDLC-14 a 17 (o encerramento): revisão integral reprovada, encerramento
 * final com o merge humano, queda entre o efeito externo e a gravação e limpeza que falha. O cenário é montado pelos serviços e
 * pelo agendador, com banco e git reais numa raiz temporária, o pi e o `gh` falsos; só o agente da revisão integral é o
 * teste, que age pelo domínio enquanto o pi falso espera.
 */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { test } from "node:test";
import {
  AUDITOR,
  concordarComAResposta,
  devolverRodadaPelaRespostaReprovada,
  FABRIQUINHA,
  formatarTicketRef,
  lerComentariosDoPR,
  marcaDoPRFinal,
  marcaDoPRRodada,
  reabrirTicket,
  retomarFalhasDeInfraestrutura,
} from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { relogioFixo } from "../../src/shared/nucleo/relogio.ts";
import {
  registrarFalhaEncerramento,
  registrarTentativaEncerramento,
} from "../../src/modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_encerramento.ts";
import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import {
  integrarPR,
  caminhoDaWorktreeDemanda,
  caminhoDaWorktreeRodada,
} from "../../apoio-testes/repositorio_de_teste.ts";
import {
  agente,
  agenteMudo,
  agora,
  aprovarRodada,
  atual,
  comoAgente,
  despacharComAgente,
  despacho,
  despachoComEsperaCurta as deps,
  encerrar,
  execucoesDe,
  MENSAGEM_PR,
  pi,
  revisaoIntegral,
  revisaoIntegralComFitnessQuebrada,
  revisar,
  rodadaDe,
  rodadaEmEncerramento,
} from "../apoio-execucao.ts";
import { base, type Cenario, ciclo, criarCenario, demanda, git } from "../apoio.ts";
import type { PRFalso } from "../../apoio-testes/falsos/hospedagem_falsa.ts";
import { ghFalso } from "../falsos.ts";
import { cicloDeVidaDeTeste, modulosDoCicloDeTeste } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { buscarProjeto, gravarProjeto } from "../../apoio-testes/demandas_de_teste.ts";

const gh = ghFalso(base);

const tickets = (c: Cenario, id: string, etapa: string) => demanda(c, id).tickets.filter((t) => t.etapa === etapa);
const ultimo = (c: Cenario, id: string, etapa: string) => tickets(c, id, etapa).at(-1);
const pontaDe = (c: Cenario, id: string) => demanda(c, id).demanda.branch;
/** Os merges que a hospedagem fez na base do projeto (o do PR final); os das rodadas ficam na branch da demanda. */
const mergesNaBase = (c: Cenario) =>
  git(c.bare, "log", "--first-parent", "--merges", "--format=%H", "main").split("\n").filter(Boolean);
const mergesPedidos = () => gh.chamadas().filter((x) => x.args.slice(0, 2).join(" ") === "pr merge").length;

function abrirPRDaRodada(c: Cenario, id: string, extra: Partial<Omit<PRFalso, "id">>): void {
  gh.abrirPr({
    head: rodadaDe(c, id, 1)?.branch ?? "",
    base: pontaDe(c, id),
    titulo: "velho",
    corpo: marcaDoPRRodada(id, atual(c, id, "encerrar_rodada").ticket_id),
    estado: "aberto",
    ...extra,
  });
}

const encerrarPropondoResposta = (c: Cenario, id: string, saidaDoModelo: () => string) =>
  despacharComAgente(c, despacho(), () => {
    comoAgente(c, id, atual(c, id, "encerrar_rodada").ticket_id, [
      ["mensagem_pr", MENSAGEM_PR],
      ["aula_codigo", { resumo: "aula" }],
    ]);
    pi.roteirizar([{ chamadaUnica: { saida: saidaDoModelo() } }]);
  });

/** Demanda em `encerramento` pelo percurso real: rodada 1 integrada e revisão integral aprovada pelo agente. */
async function demandaEmEncerramento(c: Cenario): Promise<string> {
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  await encerrar(c, id);
  await aprovarRodada(c, id, 1);
  await revisaoIntegral(c, id, "aprovada");
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "aberto");
  return id;
}

/** O humano aprova e integra o PR final na plataforma: a Fabriquinha não faz esse merge. */
const integrarComoHumano = (c: Cenario, pr: number) =>
  integrarPR({ raiz_git: c.repo, hospedagem: "github" }, String(pr));

/** O PR final já aberto na hospedagem, com a marca que o encerramento adota. */
function abrirPRFinal(c: Cenario, id: string, extra: Partial<Omit<PRFalso, "id">>): number {
  gh.abrirPr({
    head: pontaDe(c, id),
    base: "main",
    titulo: "velho",
    corpo: marcaDoPRFinal(id),
    estado: "aberto",
    ...extra,
  });
  return gh.prs().length;
}

test("CA-SDLC-14: revisão integral reprovada abre rodada corretiva que percorre o ciclo completo e repete a revisão sobre o agregado", async (t) => {
  const c = criarCenario(t);
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  await encerrar(c, id);
  await aprovarRodada(c, id, 1);

  const primeira = await revisaoIntegral(c, id, { motivo: "falta tratar a integração entre as partes" });
  let ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "em_execucao");
  assert.deepEqual(
    ag.rodadas.map((r) => r.estado),
    ["concluida", "implementar"],
  );
  assert.deepEqual(
    ag.decisoes.filter((d) => d.ticket_id === primeira).map((d) => [d.resultado, d.motivo, d.por]),
    [
      [
        "reprovado",
        "falta tratar a integração entre as partes",
        { tipo: "agente", trabalho_id: execucoesDe(c, { demanda_id: id, ticket_id: primeira }).at(-1)?.id },
      ],
    ],
  );

  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  assert.equal(rodadaDe(c, id, 2)?.estado, "revisar_rodada");
  await revisar(c, id, { resultado: "aprovado" }, 2);
  assert.equal(rodadaDe(c, id, 2)?.estado, "encerrar_rodada");
  await encerrar(c, id, 2);
  assert.equal(rodadaDe(c, id, 2)?.estado, "gate_pr");
  await aprovarRodada(c, id, 2);
  for (const etapa of ["implementar", "revisar_rodada", "encerrar_rodada"]) {
    assert.equal(atual(c, id, etapa, 2).estado, "concluido", etapa);
  }
  assert.deepEqual(
    gh.prs().map((p) => [p.base, p.estado]),
    [
      [pontaDe(c, id), "mergeado"],
      [pontaDe(c, id), "mergeado"],
    ],
  );

  const segunda = await revisaoIntegral(c, id, "aprovada");
  assert.ok(segunda > primeira);
  assert.equal(pi.prompts().at(-1)?.cwd, caminhoDaWorktreeDemanda(c.raiz, c.projeto, id));
  const implementacoes = git(
    caminhoDaWorktreeDemanda(c.raiz, c.projeto, id),
    "log",
    "--format=%s",
    "--grep",
    `\\[${id}\\.T`,
  );
  assert.equal(implementacoes.split("\n").length, 2, "uma implementação por rodada no agregado");
  ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.deepEqual(
    ag.decisoes
      .filter((d) => tickets(c, id, "revisar_demanda").some((t) => t.ticket_id === d.ticket_id))
      .map((d) => d.resultado),
    ["reprovado", "aprovado"],
  );
});

test("I-322 CA-3, CA-4: fitness que quebra só no branch da demanda recusa a aprovação, sem encerrar_demanda nem PR final, até a rodada corretiva", async (t) => {
  const c = criarCenario(t);
  const projeto = buscarProjeto(c.banco, c.projeto);
  assert.ok(projeto);
  const fitnessComComando = (comando: string) => ({
    ...projeto,
    verificacoes: { ...projeto.verificacoes, fitness: [{ nome: "integracao", comando, descricao: "d" }] },
  });
  gravarProjeto(c.banco, fitnessComComando("true"));
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  await encerrar(c, id);
  await aprovarRodada(c, id, 1);
  const prsDasRodadas = gh.prs().length;

  gravarProjeto(c.banco, fitnessComComando("exit 1"));
  const { revisor, recusa } = await revisaoIntegralComFitnessQuebrada(c, id);
  assert.match(recusa, /fitness que falhou: integracao/);
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "em_execucao");
  assert.deepEqual(
    ag.decisoes.filter((d) => d.ticket_id === revisor).map((d) => d.resultado),
    ["reprovado"],
  );
  assert.equal(tickets(c, id, "encerrar_demanda").length, 0);
  assert.equal(gh.prs().length, prsDasRodadas, "nenhum PR final foi aberto");
  const matrizQuebrada = demanda(c, id).evidencias.find((e) => e.ticket_id === revisor && e.tipo === "matriz_fitness");
  assert.deepEqual(
    (matrizQuebrada?.dados as { linhas: { nome: string; codigoSaida: number }[] }).linhas.map((l) => [
      l.nome,
      l.codigoSaida,
    ]),
    [["integracao", 1]],
  );

  gravarProjeto(c.banco, fitnessComComando("true"));
  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  await revisar(c, id, { resultado: "aprovado" }, 2);
  await encerrar(c, id, 2);
  await aprovarRodada(c, id, 2);
  const segundo = await revisaoIntegral(c, id, "aprovada");
  assert.ok(segundo > revisor);
  assert.equal(pi.prompts().at(-1)?.cwd, caminhoDaWorktreeDemanda(c.raiz, c.projeto, id));
  const matriz = demanda(c, id).evidencias.find((e) => e.ticket_id === segundo && e.tipo === "matriz_fitness");
  assert.deepEqual(
    (matriz?.dados as { linhas: { nome: string; codigoSaida: number }[] }).linhas.map((l) => [l.nome, l.codigoSaida]),
    [["integracao", 0]],
  );
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");
});

test("CA-SDLC-15: revisão integral aprovada encerra com o merge humano; conflito abre agente e check falho bloqueia sem integrar nem limpar", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);
  const pr = abrirPRFinal(c, id, { conflito: true });
  await ciclo(c, deps());
  assert.equal(ultimo(c, id, "resolver_conflito")?.estado, "aberto");
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");
  assert.equal(mergesNaBase(c).length, 0);

  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  assert.equal(ultimo(c, id, "resolver_conflito")?.estado, "concluido");
  assert.equal(pi.prompts().at(-1)?.cwd, caminhoDaWorktreeDemanda(c.raiz, c.projeto, id));
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");

  gh.mudar(pr, { conflito: false });
  const pedidosAntes = mergesPedidos();
  await ciclo(c, deps());
  await ciclo(c, deps());
  assert.equal(demanda(c, id).encerramento?.aguardando_merge_humano, true);
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "aberto");
  assert.equal(mergesNaBase(c).length, 0, "a Fabriquinha não integra o PR final");
  assert.equal(mergesPedidos(), pedidosAntes);

  await integrarComoHumano(c, pr);
  await ciclo(c, deps());
  const concluida = demanda(c, id);
  assert.equal(concluida.demanda.estado, "concluida");
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "concluido");
  const encerramentos = tickets(c, id, "encerrar_demanda").map((t) => t.ticket_id);
  assert.deepEqual(
    concluida.decisoes.filter((d) => encerramentos.includes(d.ticket_id)),
    [],
    "nenhuma decisão humana no encerramento final",
  );
  assert.equal(gh.prs().length, 2, "o PR da rodada e o final");
  assert.equal(mergesNaBase(c).length, 1);

  const falho = criarCenario(t);
  const idFalho = await demandaEmEncerramento(falho);
  const pedidos = mergesPedidos();
  abrirPRFinal(falho, idFalho, { checks: [{ nome: "ci", estado: "falho" }] });
  await ciclo(falho, deps());
  const bloqueada = demanda(falho, idFalho);
  assert.equal(bloqueada.demanda.estado, "revisar_demanda");
  assert.equal(ultimo(falho, idFalho, "encerrar_demanda")?.estado, "cancelado");
  const revisao = ultimo(falho, idFalho, "revisar_demanda");
  assert.equal(revisao?.estado, "aberto");
  assert.match(revisao.descricao ?? "", /^Checks que falharam no PR .*\/pull\/\d+:\n\n- ci \(.+\)$/);
  assert.deepEqual(
    bloqueada.problemas.map((p) => [p.origem, p.passo, p.ticket_id]),
    [["fabriquinha", "check_final", revisao.ticket_id]],
  );
  assert.equal(bloqueada.encerramento?.falha, undefined);
  assert.equal(bloqueada.encerramento?.integracao, undefined);
  assert.deepEqual(bloqueada.encerramento?.limpeza_pendente, []);
  assert.equal(gh.prs().at(-1)?.estado, "aberto");
  assert.equal(mergesNaBase(falho).length, 0);
  assert.equal(mergesPedidos(), pedidos, "nenhum pedido de merge do PR final");
  assert.ok(existsSync(caminhoDaWorktreeDemanda(falho.raiz, falho.projeto, idFalho)), "a worktree da demanda fica");
  assert.ok(existsSync(caminhoDaWorktreeRodada(falho.raiz, falho.projeto, { demanda_id: idFalho, rodada_id: 1 })));
  assert.notEqual(git(falho.repo, "branch", "--list", pontaDe(falho, idFalho)), "");
});

test("I-441 CA-1, CA-2, CA-3: PR final com review thread aberta volta a revisar_demanda; sem thread vai ao merge humano", async (t) => {
  const comThread = criarCenario(t);
  const idComThread = await demandaEmEncerramento(comThread);
  const pedidos = mergesPedidos();
  abrirPRFinal(comThread, idComThread, {
    comentarios: [{ autor: "ana", texto: "troque isto", arquivo: "src/app.py", linha: 12 }],
  });
  await ciclo(comThread, deps());
  const devolvida = demanda(comThread, idComThread);
  assert.equal(devolvida.demanda.estado, "revisar_demanda");
  assert.equal(ultimo(comThread, idComThread, "encerrar_demanda")?.estado, "cancelado");
  const revisao = ultimo(comThread, idComThread, "revisar_demanda");
  assert.equal(revisao?.estado, "aberto");
  assert.match(
    revisao.descricao ?? "",
    /^Comentários abertos no PR .*\/pull\/\d+:\n\n- ana em src\/app\.py:12 \(.+#discussion_r1\)\n {2}> troque isto$/,
  );
  assert.deepEqual(
    devolvida.problemas.map((p) => [p.origem, p.passo, p.ticket_id]),
    [["fabriquinha", "check_final", revisao.ticket_id]],
  );
  assert.equal(devolvida.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(mergesPedidos(), pedidos);

  const limpo = criarCenario(t);
  const idLimpo = await demandaEmEncerramento(limpo);
  abrirPRFinal(limpo, idLimpo, { comentarios: [] });
  await ciclo(limpo, deps());
  await ciclo(limpo, deps());
  assert.equal(demanda(limpo, idLimpo).encerramento?.aguardando_merge_humano, true);
  assert.deepEqual(demanda(limpo, idLimpo).problemas, []);
});

test("I-442 CA-1, CA-2, CA-3, CA-5: a thread tratada pela revisão ganha proposta e só com o aval é postada, resolvida e vai ao merge humano", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);
  const pr = abrirPRFinal(c, id, {
    comentarios: [
      { autor: "ana", texto: "troque isto", arquivo: "feature.txt", linha: 1 },
      { autor: "bia", texto: "renomeie", arquivo: "src/app.py", linha: 12 },
    ],
  });
  const threads = () => gh.prs()[pr - 1]?.comentarios?.map(({ resposta, status }) => ({ resposta, status }));
  const gravados = () => lerComentariosDoPR(c.banco, id, pr);
  await ciclo(c, deps());
  await revisaoIntegral(c, id, { motivo: "corrigir o que ana apontou" });
  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  await revisar(c, id, { resultado: "aprovado" }, 2);
  await encerrar(c, id, 2);
  await aprovarRodada(c, id, 2);
  await revisaoIntegral(c, id, "aprovada");

  const commitDaCorrecao = modulosDoCicloDeTeste(c.banco).repositorio.commitsDaDemanda(id).at(-1)?.sha.slice(0, 7);
  pi.roteirizar([
    { chamadaUnica: { saida: `CORRIGIDO ${String(commitDaCorrecao)}\nexplicação` } },
    { chamadaUnica: { saida: "NAO_CORRIGIDO\nexplicação" } },
  ]);
  await ciclo(c, deps());
  await ciclo(c, deps());
  const [corrigida, justificada] = gravados();
  assert.match(corrigida?.resposta ?? "", /^Corrigido no commit [0-9a-f]{7}\. explicação$/);
  assert.deepEqual(
    gravados().map((g) => [g.estado, g.desfecho]),
    [
      ["proposta", "corrigido"],
      ["proposta", "nao_corrigido"],
    ],
  );
  assert.equal(demanda(c, id).encerramento?.aguardando_merge_humano, undefined);
  assert.deepEqual(threads(), [
    { resposta: undefined, status: undefined },
    { resposta: undefined, status: undefined },
  ]);

  concordarComAResposta(c.banco, id, pr, "T1", String(corrigida?.resposta));
  concordarComAResposta(c.banco, id, pr, "T2", String(justificada?.resposta));
  await ciclo(c, deps());
  assert.deepEqual(threads(), [
    { resposta: corrigida?.resposta, status: "resolvida" },
    { resposta: "explicação", status: "resolvida" },
  ]);
  assert.equal(demanda(c, id).encerramento?.aguardando_merge_humano, true);
  assert.equal(demanda(c, id).problemas.length, 1);

  await integrarComoHumano(c, pr);
  await ciclo(c, deps());
  assert.equal(demanda(c, id).demanda.estado, "concluida");
});

test("I-443 CA-1, CA-4, CA-5: o comentário no PR da rodada vira correção, a resposta reprovada volta a implementar e a aceita leva ao gate", async (t) => {
  const c = criarCenario(t);
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  abrirPRDaRodada(c, id, { comentarios: [{ autor: "ana", texto: "troque isto", arquivo: "src/app.py", linha: 12 }] });
  const thread = () => gh.prs()[0]?.comentarios?.[0];
  const gravado = () => lerComentariosDoPR(c.banco, id, 1)[0];
  const corrigirERevisar = async () => {
    pi.roteirizar([{ agente }]);
    await ciclo(c, deps());
    await revisar(c, id, { resultado: "aprovado" });
  };
  const corrigido = () => {
    const correcao = modulosDoCicloDeTeste(c.banco).repositorio.commitsDaDemanda(id).at(-1)?.sha.slice(0, 7);
    return `CORRIGIDO ${String(correcao)}\nexplicação`;
  };

  await encerrar(c, id);
  assert.equal(rodadaDe(c, id, 1)?.estado, "implementar");
  const primeiraCorrecao = ultimo(c, id, "implementar")?.descricao ?? "";
  for (const trecho of ["ana", "troque isto", "src/app.py:12", "/pull/1#discussion_r1"]) {
    assert.ok(primeiraCorrecao.includes(trecho), trecho);
  }

  await corrigirERevisar();
  await encerrarPropondoResposta(c, id, corrigido);
  assert.equal(gravado()?.estado, "proposta");
  assert.equal(rodadaDe(c, id, 1)?.estado, "encerrar_rodada");

  const reprovado = gravado();
  assert.ok(reprovado);
  devolverRodadaPelaRespostaReprovada(c.banco, reprovado, "falta o teste do caso vazio");
  assert.equal(rodadaDe(c, id, 1)?.estado, "implementar");
  assert.equal(demanda(c, id).demanda.estado, "em_execucao");
  assert.match(ultimo(c, id, "implementar")?.descricao ?? "", /^falta o teste do caso vazio\n/);

  await corrigirERevisar();
  await encerrarPropondoResposta(c, id, corrigido);
  assert.deepEqual([thread()?.resposta, thread()?.status], [undefined, undefined]);
  concordarComAResposta(c.banco, id, 1, "T1", String(gravado()?.resposta));
  await ciclo(c, deps());
  assert.deepEqual([thread()?.resposta, thread()?.status], [gravado()?.resposta, "resolvida"]);
  assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");
});

test("I-443 D-1: o comentário que não pede mudança conclui o implementar sem código, também depois de o Auditor reprovar a resposta", async (t) => {
  const c = criarCenario(t);
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  abrirPRDaRodada(c, id, { comentarios: [{ autor: "ana", texto: "por que assim?", arquivo: "src/app.py" }] });
  const gravado = () => lerComentariosDoPR(c.banco, id, 1)[0];
  const responderSemMudarCodigo = async () => {
    assert.match(ultimo(c, id, "implementar")?.descricao ?? "", /não pede mudança.*não altere arquivo/s);
    pi.roteirizar([{ agente: agenteMudo }]);
    await ciclo(c, deps());
    assert.equal(ultimo(c, id, "implementar")?.estado, "concluido");
    await revisar(c, id, { resultado: "aprovado" });
    await encerrarPropondoResposta(c, id, () => "NAO_CORRIGIDO\njá é o esperado");
    assert.deepEqual([gravado()?.desfecho, gravado()?.estado], ["nao_corrigido", "proposta"]);
  };

  await encerrar(c, id);
  await responderSemMudarCodigo();
  const reprovado = gravado();
  assert.ok(reprovado);
  devolverRodadaPelaRespostaReprovada(c.banco, reprovado, "explique melhor");
  await responderSemMudarCodigo();
  concordarComAResposta(c.banco, id, 1, "T1", "já é o esperado");
  await ciclo(c, deps());
  const thread = gh.prs()[0]?.comentarios?.[0];
  assert.deepEqual([thread?.resposta, thread?.status], ["já é o esperado", "resolvida"]);
  assert.equal(rodadaDe(c, id, 1)?.estado, "gate_pr");
});

test("I-443 D-1: o implementar do check falho sem alteração continua recusado, mesmo com comentário no mesmo PR", async (t) => {
  const c = criarCenario(t);
  gh.zerar();
  const id = await rodadaEmEncerramento(c);
  abrirPRDaRodada(c, id, {
    checks: [{ nome: "ci", estado: "falho" }],
    comentarios: [{ autor: "ana", texto: "por que assim?" }],
  });
  await encerrar(c, id);
  const doCheck = () => tickets(c, id, "implementar").find((x) => x.titulo?.startsWith("Corrigir o check ci"));

  pi.roteirizar([{ agente: agenteMudo }]);
  await ciclo(c, deps());
  assert.notEqual(doCheck()?.estado, "concluido");
  assert.match(doCheck()?.instrucao ?? "", /sem alteração na worktree/);
});

for (const { hospedagem, resolucaoRecusada, respostaNaThread, status } of [
  {
    hospedagem: "github",
    resolucaoRecusada: "api graphql resolveReviewThread",
    respostaNaThread: "addPullRequestReviewThreadReply",
    status: "resolvida",
  },
  {
    hospedagem: "azure-devops",
    resolucaoRecusada: "devops invoke pullRequestThreads PATCH",
    respostaNaThread: "pullRequestThreadComments",
    status: "wontFix",
  },
] as const) {
  test(`I-442 D-2: no ${hospedagem}, com a resolução recusada, o ticket reaberto só resolve e a thread fica com uma única resposta`, async (t) => {
    const c = criarCenario(t);
    const id = await demandaEmEncerramento(c);
    const projeto = buscarProjeto(c.banco, c.projeto);
    assert.ok(projeto);
    gravarProjeto(c.banco, { ...projeto, hospedagem });
    const pr = abrirPRFinal(c, id, { comentarios: [{ autor: "ana", texto: "renomeie" }] });
    const thread = () => gh.prs()[pr - 1]?.comentarios?.[0];
    const gravado = () => lerComentariosDoPR(c.banco, id, pr)[0];
    const respostasPostadas = () =>
      gh.chamadas().filter((x) => x.args.some((a) => a.includes(respostaNaThread))).length;
    await ciclo(c, deps());
    await revisaoIntegral(c, id, "aprovada");
    pi.roteirizar([{ chamadaUnica: { saida: "NAO_CORRIGIDO\nfica como está" } }]);
    await ciclo(c, deps());
    concordarComAResposta(c.banco, id, pr, gravado()?.thread ?? "", "fica como está");

    gh.falhar(resolucaoRecusada, "HTTP 500");
    await ciclo(c, deps());
    assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "falhou");
    assert.equal(gravado()?.estado, "respondida");

    gh.voltarAAceitarTudo();
    const ticket_id = ultimo(c, id, "encerrar_demanda")?.ticket_id;
    comDemanda(c.banco, id, (ag) =>
      reabrirTicket(ag, { ticket_id, instrucao: "a plataforma voltou" }, AUDITOR, { agora: agora() }),
    );
    await ciclo(c, deps());

    assert.equal(respostasPostadas(), 1);
    assert.deepEqual([thread()?.resposta, thread()?.status], ["fica como está", status]);
    assert.equal(gravado()?.estado, "postada");
    assert.equal(demanda(c, id).encerramento?.aguardando_merge_humano, true);
  });
}

test("CA-SDLC-16: queda depois do merge e antes da gravação não duplica PR, integração nem decisão", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);

  const branch = pontaDe(c, id);
  git(c.repo, "push", "origin", `refs/heads/${branch}:refs/heads/${branch}`);
  const pr = abrirPRFinal(c, id, {});
  comDemanda(c.banco, id, (ag) =>
    registrarTentativaEncerramento(
      ag,
      {
        demanda_id: id,
        base: "main",
        pr: { numero: pr, url: `https://github.com/org/loja/pull/${String(pr)}` },
        sha: git(c.repo, "rev-parse", branch),
      },
      FABRIQUINHA,
      { agora: agora() },
    ),
  );
  const mergeSha = await integrarComoHumano(c, pr);
  const antes = demanda(c, id);
  assert.equal(antes.encerramento?.integracao, undefined);
  assert.equal(mergesNaBase(c).length, 1);
  const pedidos = mergesPedidos();

  await ciclo(c, deps());
  await ciclo(c, deps());
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(ag.encerramento?.integracao?.sha, mergeSha);
  assert.deepEqual(ag.decisoes, antes.decisoes, "nenhuma decisão nova");
  assert.equal(gh.prs().length, pr, "nenhum PR novo");
  assert.equal(mergesNaBase(c).length, 1);
  assert.equal(mergesPedidos(), pedidos, "a hospedagem não recebeu outro pedido de merge");
  assert.equal(tickets(c, id, "encerrar_demanda").length, 1);
});

test("I-434 CA-10: o PR final integrado depois do registro do problema e antes do encerramento seguinte não conclui nem apaga a correção", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);
  await ciclo(c, deps());
  const prFinal = gh.prs().length;
  assert.equal(demanda(c, id).encerramento?.aguardando_merge_humano, true);

  await cicloDeVidaDeTeste(c.banco).registrarProblema(id, "o login quebrou", AUDITOR);
  assert.equal(demanda(c, id).demanda.estado, "revisar_demanda");
  await integrarComoHumano(c, prFinal);

  await revisaoIntegral(c, id, { motivo: "o login quebrou" });
  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  await revisar(c, id, { resultado: "aprovado" }, 2);
  await encerrar(c, id, 2);
  await aprovarRodada(c, id, 2);
  await revisaoIntegral(c, id, "aprovada");
  assert.equal(demanda(c, id).demanda.estado, "encerrar_demanda");
  const correcao = git(c.repo, "rev-parse", pontaDe(c, id));

  await ciclo(c, deps());
  await ciclo(c, deps());
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "falhou");
  assert.equal(ag.encerramento?.integracao, undefined);
  assert.equal(git(c.bare, "rev-parse", pontaDe(c, id)), correcao, "a referência da correção fica no remoto");
  assert.equal(git(c.repo, "rev-parse", pontaDe(c, id)), correcao, "e no clone");
  assert.equal(git(c.bare, "branch", "--list", "main", "--contains", correcao), "", "a base não tem a correção");
  assert.ok(existsSync(caminhoDaWorktreeDemanda(c.raiz, c.projeto, id)));
});

const situacaoDoPedido = (c: Cenario, id: string) =>
  c.banco.prepare("SELECT situacao FROM demanda WHERE id = ?").get(id)?.situacao;

/** Demanda concluída pelo percurso real, com o PR final integrado pelo humano, e reaberta por um problema. */
async function demandaReaberta(c: Cenario, antesDeReabrir?: (c: Cenario) => void) {
  const id = await demandaEmEncerramento(c);
  await ciclo(c, deps());
  await integrarComoHumano(c, gh.prs().length);
  await ciclo(c, deps());
  const concluida = demanda(c, id);
  assert.equal(concluida.demanda.estado, "concluida");
  antesDeReabrir?.(c);
  await cicloDeVidaDeTeste(c.banco).registrarProblema(id, "o login quebrou", AUDITOR);
  assert.equal(demanda(c, id).demanda.estado, "revisar_demanda");
  assert.equal(situacaoDoPedido(c, id), "enviado");
  return { id, concluida };
}

test("I-435 D-1: a demanda reaberta aprovada sem mudança de código conclui de novo sem PR novo", async (t) => {
  const c = criarCenario(t);
  const { id, concluida } = await demandaReaberta(c);
  const prs = gh.prs().length;

  await revisaoIntegral(c, id, "aprovada");
  await ciclo(c, deps());

  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(situacaoDoPedido(c, id), "concluido");
  assert.equal(gh.prs().length, prs, "nenhum PR criado");
  assert.equal(ag.encerramento?.base, concluida.encerramento?.base);
  assert.deepEqual(ag.encerramento?.integracao, concluida.encerramento?.integracao);
  assert.deepEqual(ag.pull_requests, concluida.pull_requests);
  assert.deepEqual(ag.encerramentos_anteriores, []);
  assert.equal(git(c.repo, "branch", "--list", pontaDe(c, id)), "");
  assert.equal(git(c.bare, "branch", "--list", pontaDe(c, id)), "");
  assert.equal(existsSync(caminhoDaWorktreeDemanda(c.raiz, c.projeto, id)), false);
});

const avancarBase = (c: Cenario) =>
  git(c.bare, "update-ref", "refs/heads/main", git(c.bare, "commit-tree", "main^{tree}", "-p", "main", "-m", "outra"));

const reprocessamentosDaMemoria = (c: Cenario) =>
  c.banco.prepare("SELECT * FROM reprocessamento_memoria ORDER BY id").all();

test("I-435 D-1: com a base avançada, a demanda reaberta sem mudança de código retoma o encerramento sem integrar de novo", async (t) => {
  const c = criarCenario(t);
  const { id, concluida } = await demandaReaberta(c, avancarBase);
  const prs = gh.prs().length;
  const reprocessamentos = reprocessamentosDaMemoria(c);
  assert.notEqual(reprocessamentos.length, 0);

  await revisaoIntegral(c, id, "aprovada");
  await ciclo(c, deps());

  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(situacaoDoPedido(c, id), "concluido");
  assert.equal(gh.prs().length, prs, "nenhum PR criado");
  assert.deepEqual(ag.encerramento?.integracao, concluida.encerramento?.integracao);
  assert.deepEqual(reprocessamentosDaMemoria(c), reprocessamentos);
  assert.equal(git(c.repo, "branch", "--list", pontaDe(c, id)), "");
  assert.equal(git(c.bare, "branch", "--list", pontaDe(c, id)), "");
  assert.equal(existsSync(caminhoDaWorktreeDemanda(c.raiz, c.projeto, id)), false);
});

test("I-435 CA-5: a demanda reaberta com rodada corretiva parte da ponta da base e encerra com um PR final novo", async (t) => {
  const c = criarCenario(t);
  const { id, concluida } = await demandaReaberta(c);
  const pontaDaBase = git(c.bare, "rev-parse", "main");
  const prAnterior = concluida.pull_requests.at(-1)?.numero;

  await revisaoIntegral(c, id, { motivo: "o login quebrou" });
  assert.equal(git(c.repo, "merge-base", pontaDe(c, id), pontaDaBase), pontaDaBase, "parte da ponta da base");
  pi.roteirizar([{ agente }]);
  await ciclo(c, deps());
  await revisar(c, id, { resultado: "aprovado" }, 2);
  await encerrar(c, id, 2);
  await aprovarRodada(c, id, 2);
  await revisaoIntegral(c, id, "aprovada");
  await ciclo(c, deps());

  const prNovo = gh.prs().length;
  assert.notEqual(prNovo, prAnterior);
  assert.equal(demanda(c, id).pull_requests.at(-1)?.numero, prNovo);
  await integrarComoHumano(c, prNovo);
  await ciclo(c, deps());
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(situacaoDoPedido(c, id), "concluido");
  assert.equal(ag.encerramentos_anteriores[0]?.pr.numero, prAnterior);
});

test("CA-SDLC-17: limpeza que falha mantém a demanda não concluída e a reabertura repete só a limpeza", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);
  const rodada = caminhoDaWorktreeRodada(c.raiz, c.projeto, { demanda_id: id, rodada_id: 1 });
  git(c.repo, "worktree", "lock", rodada);

  await ciclo(c, deps());
  await integrarComoHumano(c, gh.prs().length);
  await ciclo(c, deps());
  const parcial = demanda(c, id);
  const sha = parcial.encerramento?.integracao?.sha;
  assert.ok(sha, "a integração está confirmada");
  assert.equal(parcial.demanda.estado, "encerrar_demanda");
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "falhou");
  assert.equal(parcial.encerramento?.falha?.etapa, "limpeza");
  assert.ok(parcial.encerramento.limpeza_pendente.includes(`worktree:${rodada}`));
  assert.equal(mergesNaBase(c).length, 1);
  const pedidos = mergesPedidos();

  git(c.repo, "worktree", "unlock", rodada);
  const ticket_id = ultimo(c, id, "encerrar_demanda")?.ticket_id;
  comDemanda(c.banco, id, (ag) =>
    reabrirTicket(ag, { ticket_id, instrucao: "a worktree foi destravada" }, AUDITOR, { agora: agora() }),
  );
  await ciclo(c, deps());
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(ag.encerramento?.integracao?.sha, sha);
  assert.deepEqual(ag.encerramento.limpeza_pendente, []);
  assert.equal(existsSync(rodada), false);
  assert.equal(mergesNaBase(c).length, 1, "nenhum merge novo");
  assert.equal(mergesPedidos(), pedidos);
  assert.equal(gh.prs().length, 2, "o PR da rodada e o final");
});

test("falha de infraestrutura no passo integracao é retomada sozinha e a nova Tentativa só repete a integracao", async (t) => {
  const c = criarCenario(t);
  const id = await demandaEmEncerramento(c);
  await ciclo(c, deps());
  const pr = gh.prs().length;
  const esperando = demanda(c, id);
  assert.equal(esperando.encerramento?.aguardando_merge_humano, true);

  const ticket = ultimo(c, id, "encerrar_demanda");
  assert.ok(ticket);
  comDemanda(c.banco, id, (ag) =>
    registrarFalhaEncerramento(
      ag,
      { demanda_id: id, etapa: "integracao", causa: "tempo_limite", motivo: "tempo limite ao ler o PR final" },
      FABRIQUINHA,
      { agora: agora() },
    ),
  );
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "falhou");

  const passadaAEspera = relogioFixo(new Date(Date.now() + 3 * 60_000).toISOString());
  assert.deepEqual(
    retomarFalhasDeInfraestrutura(c.banco, () => true, passadaAEspera),
    [formatarTicketRef(ticket)],
  );
  assert.equal(ultimo(c, id, "encerrar_demanda")?.estado, "aberto");
  assert.deepEqual(demanda(c, id).pull_requests, esperando.pull_requests);

  await integrarComoHumano(c, pr);
  await ciclo(c, deps());
  const ag = demanda(c, id);
  assert.equal(ag.demanda.estado, "concluida");
  assert.equal(ag.encerramento?.sha_verificado, esperando.encerramento.sha_verificado);
  assert.equal(gh.prs().length, pr, "nenhum PR novo");
  assert.equal(tickets(c, id, "encerrar_demanda").length, 1);
});
