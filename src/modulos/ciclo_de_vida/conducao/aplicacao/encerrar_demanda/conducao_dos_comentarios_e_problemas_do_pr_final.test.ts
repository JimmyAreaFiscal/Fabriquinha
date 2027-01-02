import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  descartarRespostaReprovada,
  gravarComentarioDoPR,
  lerComentariosDoPR,
} from "../../../processo/publico.ts";
import { leiturasDoCicloDeVida } from "../../../coordenacao/aplicacao/leituras_do_ciclo_de_vida.ts";
import { Configuracao, salvarConfiguracao } from "../../../despacho/publico.ts";
import { AUDITOR } from "../../../etapas/publico.ts";
import {
  abrirPRFinalComChecks,
  BRANCH_DEMANDA,
  cenario,
  conduzir,
  D,
  em,
  hospedagem,
  merges,
  problemaAutomatico,
  reabrirAprovadaNaRevisao,
  temporario,
  URL_DO_CHECK_SEM_LOG,
  URL_PR,
  URL_PR_AZURE,
} from "../../../../../../apoio-testes/cenarios/cenario_de_encerramento_demanda.ts";
import { rodarGit } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { montarDemandasDoBanco } from "../../../../../server/system/banco_da_fabriquinha.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { registrarProblemaManualDoEncerramento } from "./conducao_de_encerrar_demanda.ts";

const leiturasDasThreads = () =>
  hospedagem.chamadas().filter(({ args }) => args.includes("graphql") || args.includes("pullRequestThreads"));

const COMENTARIO_ABERTO = { autor: "ana", texto: "troque isto", arquivo: "src/app.py", linha: 12 };

test("CA-1: no Azure DevOps, a thread ativa devolve a demanda a revisar_demanda com o autor, o texto, o local e o link", async () => {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  abrirPRFinalComChecks(undefined, [{ ...COMENTARIO_ABERTO, autor: "SonarCloud" }]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const revisao = ag.tickets.find((t) => t.etapa === "revisar_demanda");
  assert.equal(
    revisao?.descricao,
    `Comentários abertos no PR ${URL_PR_AZURE}:\n\n- SonarCloud em src/app.py:12 (${URL_PR_AZURE}?discussionId=1)\n  > troque isto`,
  );
  assert.deepEqual(
    ag.problemas.map((p) => [p.passo, p.descricao]),
    [["check_final", revisao.descricao]],
  );
  assert.equal(ag.encerramento?.falha, undefined);
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
  assert.deepEqual(merges(), []);
});

test("CA-2: no GitHub, a review thread não resolvida devolve a demanda a revisar_demanda com o autor, o texto, o local e o link", async () => {
  const c = await cenario();
  abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Comentários abertos no PR ${URL_PR}:\n\n- ana em src/app.py:12 (${URL_PR}#discussion_r1)\n  > troque isto`,
  );
  assert.equal(ag.problemas.length, 1);
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
});

test("github: thread aberta na segunda página devolve a demanda a revisar_demanda", async () => {
  const c = await cenario();
  abrirPRFinalComChecks(undefined, [
    ...Array.from({ length: 100 }, () => ({ ...COMENTARIO_ABERTO, autor: "bia", resolvido: true })),
    COMENTARIO_ABERTO,
  ]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(
    ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao,
    `Comentários abertos no PR ${URL_PR}:\n\n- ana em src/app.py:12 (${URL_PR}#discussion_r101)\n  > troque isto`,
  );
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
});

test("CA-5: check falho e comentário aberto juntos abrem um único problema com os dois, dentro de 1000 palavras", async () => {
  const c = await cenario();
  const textoLongo = Array.from({ length: 3000 }, (_, i) => `palavra${String(i)}`).join(" ");
  abrirPRFinalComChecks(
    [{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }],
    [COMENTARIO_ABERTO, { ...COMENTARIO_ABERTO, autor: "bia", texto: textoLongo }],
  );

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(ag.problemas.length, 1);
  const descricao = String(ag.tickets.find((t) => t.etapa === "revisar_demanda")?.descricao);
  assert.ok(descricao.startsWith(`Checks que falharam no PR ${URL_PR}:`));
  assert.ok(descricao.includes(`- ci/lint (${URL_DO_CHECK_SEM_LOG})`));
  assert.ok(descricao.includes(`Comentários abertos no PR ${URL_PR}:`));
  assert.ok(descricao.includes("- ana em src/app.py:12"));
  assert.ok(descricao.includes("- bia em src/app.py:12"));
  assert.ok(palavras(descricao) <= 1000);
});

test("CA-6: na 3ª devolução seguida por comentário aberto o ticket falha com o limite e o comentário, sem voltar à revisão", async () => {
  const c = await cenario({ problemas: [problemaAutomatico(1), problemaAutomatico(2)] });
  abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.equal(
    ag.encerramento.falha.motivo,
    `limite de 2 reaberturas automáticas atingido: comentário aberto de ana em src/app.py:12: troque isto (${URL_PR}#discussion_r1)`,
  );
  assert.equal(ag.problemas.length, 2);
  assert.equal(
    ag.tickets.some((t) => t.etapa === "revisar_demanda"),
    false,
  );
});

test("CA-6: o limite com check falho e comentário aberto cita os dois no motivo", async () => {
  const c = await cenario({ problemas: [problemaAutomatico(1), problemaAutomatico(2)] });
  abrirPRFinalComChecks([{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }], [COMENTARIO_ABERTO]);

  const ag = await conduzir(c.banco);

  assert.equal(
    ag.encerramento?.falha?.motivo,
    `limite de 2 reaberturas automáticas atingido: check final falho no PR ${URL_PR}: ci/lint ${URL_DO_CHECK_SEM_LOG}; comentário aberto de ana em src/app.py:12: troque isto (${URL_PR}#discussion_r1)`,
  );
});

const problemaDeCheck = (numero: number, url: string) => ({
  ...problemaAutomatico(numero),
  checks_falhos: [url],
  comentarios_abertos: 0,
});

test("CA-12: um problema por comentário e um por check falho não atingem o limite, e a build nova volta à revisão", async () => {
  const porComentario = { ...problemaAutomatico(1), checks_falhos: [], comentarios_abertos: 1 };
  const c = await cenario({ problemas: [porComentario, problemaDeCheck(2, "https://build/1")] });
  abrirPRFinalComChecks([{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }]);

  const ag = await conduzir(c.banco);

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.equal(ag.encerramento?.falha, undefined);
  assert.deepEqual(
    ag.problemas.map((p) => [p.checks_falhos, p.comentarios_abertos]),
    [
      [[], 1],
      [["https://build/1"], 0],
      [[URL_DO_CHECK_SEM_LOG], 0],
    ],
  );
});

test("o check falho sem link é gravado no problema pelo nome", async () => {
  const c = await cenario({ hospedagemDoProjeto: "azure-devops" });
  abrirPRFinalComChecks([{ nome: "politica-sem-build", estado: "falho" }]);

  const ag = await conduzir(c.banco);

  assert.deepEqual(
    ag.problemas.map((p) => p.checks_falhos),
    [["politica-sem-build"]],
  );
});

test("CA-13: depois de dois problemas seguidos por check falho, a terceira build falha o ticket com o limite", async () => {
  const c = await cenario({
    problemas: [problemaDeCheck(1, "https://build/1"), problemaDeCheck(2, "https://build/2")],
  });
  abrirPRFinalComChecks([{ nome: "ci/lint", estado: "falho", url: URL_DO_CHECK_SEM_LOG }]);

  const ag = await conduzir(c.banco);

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(
    ag.encerramento?.falha?.motivo,
    `limite de 2 reaberturas automáticas atingido: check final falho no PR ${URL_PR}: ci/lint ${URL_DO_CHECK_SEM_LOG}`,
  );
  assert.equal(ag.problemas.length, 2);
});

for (const [hospedagemDoProjeto, comando] of [
  ["github", "api graphql"],
  ["azure-devops", "devops invoke pullRequestThreads"],
] as const) {
  test(`CA-7: ${hospedagemDoProjeto} que recusa a leitura das threads falha o ticket com o erro dela, sem merge humano`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    abrirPRFinalComChecks(undefined, [COMENTARIO_ABERTO]);
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco);

    assert.equal(c.ticket()?.estado, "falhou");
    assert.equal(ag.demanda.estado, "encerrar_demanda");
    assert.equal(ag.encerramento?.falha?.etapa, "check_final");
    assert.match(ag.encerramento.falha.motivo, /Please run 'az login'/);
    assert.equal(ag.encerramento.aguardando_merge_humano, undefined);
    assert.equal(ag.problemas.length, 0);
  });

  test(`${hospedagemDoProjeto}: o PR final em conflito registra o conflito mesmo com a leitura das threads recusada`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    hospedagem.abrirPr({
      head: BRANCH_DEMANDA,
      base: "develop",
      titulo: "x",
      corpo: "<!-- fabriquinha I-206 -->",
      estado: "aberto",
      conflito: true,
    });
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco);

    assert.equal(ag.encerramento?.falha, undefined);
    assert.equal(
      ag.encerramento?.conflito_pendente?.ticket_id,
      ag.tickets.find((t) => t.etapa === "resolver_conflito")?.ticket_id,
    );
    assert.equal(c.ticket()?.estado, "aberto");
  });

  test(`${hospedagemDoProjeto}: o PR final com check em andamento continua esperando, sem ler as threads`, async () => {
    const c = await cenario({ hospedagemDoProjeto });
    abrirPRFinalComChecks([{ nome: "build", estado: "andamento" }]);
    hospedagem.falhar(comando, "Please run 'az login'");

    const ag = await conduzir(c.banco, { verificacao: { limiteMs: 0 } });

    assert.match(ag.encerramento?.falha?.motivo ?? "", /ainda espera os checks em andamento: build/);
    assert.equal(leiturasDasThreads().length, 0);
  });
}

const registrarComoAuditor = (c: Awaited<ReturnType<typeof cenario>>) =>
  registrarProblemaManualDoEncerramento(
    modulosDoCicloDeTeste(c.banco),
    D,
    "o login quebrou",
    AUDITOR,
    relogioFixo("2026-01-01T00:00:00.000Z"),
  );

test("CA-1 e CA-3: o problema manual da demanda concluída a reabre e devolve o pedido a enviado; o inválido nada muda", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  await conduzir(c.banco);
  const concluida = c.ag();
  assert.equal(concluida.demanda.estado, "concluida");
  const registrar = (descricao: string) =>
    registrarProblemaManualDoEncerramento(
      modulosDoCicloDeTeste(c.banco),
      D,
      descricao,
      AUDITOR,
      relogioFixo("2026-01-01T00:00:00.000Z"),
    );

  await assert.rejects(registrar(" "), /descricao/);
  assert.deepEqual(c.ag(), concluida);
  assert.equal(montarDemandasDoBanco(c.banco).pedido(D).situacao, "concluido");

  const problema = await registrar("o login quebrou depois do merge");

  assert.equal(problema.descricao, "o login quebrou depois do merge");
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
  assert.equal(montarDemandasDoBanco(c.banco).pedido(D).situacao, "enviado");
});

test("CA-10: o problema manual com o PR final mergeado na plataforma, antes da integração gravada, é recusado e nada muda", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  const antes = c.ag();

  await assert.rejects(registrarComoAuditor(c), /o PR final já foi integrado/);

  assert.deepEqual(c.ag(), antes);
});

test("CA-6: o problema manual com o PR final aberto na plataforma é registrado e devolve a demanda à revisão", async () => {
  const c = await cenario();
  await conduzir(c.banco);

  const problema = await registrarComoAuditor(c);

  assert.deepEqual([problema.origem, problema.passo, problema.descricao], ["auditor", "manual", "o login quebrou"]);
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
});

test("CA-6: o problema manual de projeto sem configuração do SDLC, com o PR final aberto, é registrado", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  c.banco.exec("DELETE FROM linguagem_projeto");

  const problema = await registrarComoAuditor(c);

  assert.equal(problema.descricao, "o login quebrou");
  assert.equal(c.ag().demanda.estado, "revisar_demanda");
});

test("CA-6: o problema manual de projeto sem configuração do SDLC, com o PR final mergeado, é recusado", async () => {
  const c = await cenario();
  await conduzir(c.banco);
  execFileSync(process.execPath, [join(temporario, "bin", "gh"), "pr", "merge", "1", "--merge"], {
    cwd: c.repo,
    stdio: "pipe",
  });
  c.banco.exec("DELETE FROM linguagem_projeto");

  await assert.rejects(registrarComoAuditor(c), /o PR final já foi integrado/);
});

test("CA-6: o problema manual antes de existir o PR final não consulta a plataforma", async () => {
  const c = await cenario();
  const chamadas = hospedagem.chamadas().length;

  const problema = await registrarComoAuditor(c);

  assert.equal(problema.passo, "manual");
  assert.equal(hospedagem.chamadas().length, chamadas);
});

/** Threads já levadas ao problema 1, com um commit posterior em `app.py`, e o modelo falso que conta as consultas. */
async function cenarioComThreadsTratadas(
  comentarios: { arquivo: string }[],
  hospedagemDoProjeto: "github" | "azure-devops" = "github",
) {
  const c = await cenario({ hospedagemDoProjeto, problemas: [problemaAutomatico(1)] });
  abrirPRFinalComChecks(
    undefined,
    comentarios.map((comentario) => ({ ...COMENTARIO_ABERTO, ...comentario })),
  );
  comentarios.forEach(({ arquivo }, i) => {
    gravarComentarioDoPR(c.banco, {
      demanda_id: D,
      pr: 1,
      thread: hospedagemDoProjeto === "github" ? `T${String(i + 1)}` : String(i + 1),
      autor: "ana",
      texto: "troque isto",
      arquivo,
      linha: 12,
      url: URL_PR,
      problema: 1,
      estado: "aberto",
    });
  });
  const sha = c.commitar("app.py", 8);
  const prompts: string[] = [];
  let shaCitadoPeloModelo = sha;
  const sessoes = {
    ...modulosDoCicloDeTeste(c.banco).sessoes,
    consultar: ({ prompt }: { prompt: string }) => {
      prompts.push(prompt);
      const decisao = prompt.includes("em app.py") ? `CORRIGIDO ${shaCitadoPeloModelo.slice(0, 7)}` : "NAO_CORRIGIDO";
      return Promise.resolve(`${decisao}\nexplicação`);
    },
  };
  const gravados = () => lerComentariosDoPR(c.banco, D, 1);
  return {
    ...c,
    sha,
    prompts,
    gravados,
    conduzirComModelo: (ticketId?: number) => conduzir(c.banco, {}, { sessoes }, ticketId),
    citarNoModelo: (outroSha: string) => {
      shaCitadoPeloModelo = outroSha;
    },
    aceitarTodas: () => {
      for (const g of gravados()) concordarComAResposta(c.banco, D, g.pr, g.thread, String(g.resposta));
    },
    naPlataforma: () => hospedagem.prs()[0]?.comentarios?.map(({ resposta, status }) => ({ resposta, status })),
  };
}

test("CA-1 e CA-3: a thread tratada ganha a proposta e espera o Auditor, sem postar, sem problema novo e sem merge humano", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);

  await c.conduzirComModelo();
  const ag = await c.conduzirComModelo();

  assert.equal(c.gravados()[0]?.resposta, `Corrigido no commit ${c.sha.slice(0, 7)}. explicação`);
  assert.equal(c.gravados()[0]?.estado, "proposta");
  assert.equal(c.prompts.length, 1);
  assert.equal(c.ticket()?.estado, "aberto");
  assert.equal(ag.demanda.estado, "encerrar_demanda");
  assert.equal(ag.encerramento?.aguardando_merge_humano, undefined);
  assert.equal(ag.problemas.length, 1);
  assert.deepEqual(c.naPlataforma(), [{ resposta: undefined, status: undefined }]);
});

test("CA-4: aceitas no Azure DevOps, a corrigida fica fixed, a outra wontFix e a demanda espera o merge humano", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }], "azure-devops");
  await c.conduzirComModelo();
  const [corrigida, justificada] = c.gravados();
  concordarComAResposta(c.banco, D, 1, "1", String(corrigida?.resposta));
  await c.conduzirComModelo();
  assert.deepEqual(
    c.naPlataforma()?.map((t) => t.resposta),
    [undefined, undefined],
  );

  concordarComAResposta(c.banco, D, 1, "2", String(justificada?.resposta));
  const ag = await c.conduzirComModelo();

  assert.deepEqual(c.naPlataforma(), [
    { resposta: corrigida?.resposta, status: "fixed" },
    { resposta: "explicação", status: "wontFix" },
  ]);
  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["postada", "postada"],
  );
  assert.equal(ag.problemas.length, 1);
});

test("CA-9: a plataforma recusa a postagem, o ticket falha com o erro dela e a resposta aceita continua gravada", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }], "azure-devops");
  await c.conduzirComModelo();
  c.aceitarTodas();
  hospedagem.falhar("devops invoke pullRequestThreadComments", "TF401444: faça login");

  const ag = await c.conduzirComModelo();

  assert.equal(c.ticket()?.estado, "falhou");
  assert.match(c.motivo() ?? "", /TF401444/);
  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.equal(ag.encerramento.aguardando_merge_humano, undefined);
  assert.equal(c.gravados()[0]?.estado, "aceita");
});

test("CA-10: com uma thread tratada e uma nova, só a nova vira problema e a tratada segue com a proposta", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  hospedagem.mudar(1, {
    comentarios: [COMENTARIO_ABERTO, { autor: "bia", texto: "falta o teste" }],
  });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.demanda.estado, "revisar_demanda");
  const descricao = String(ag.problemas.at(-1)?.descricao);
  assert.match(descricao, /falta o teste/);
  assert.doesNotMatch(descricao, /troque isto/);
  assert.deepEqual(
    c.gravados().map((g) => [g.thread, g.estado, g.problema, g.autor]),
    [
      ["T1", "proposta", 1, "ana"],
      ["T2", "aberto", 2, "bia"],
    ],
  );
});

async function reprovarEAprovarARevisao(c: Awaited<ReturnType<typeof cenarioComThreadsTratadas>>) {
  await c.conduzirComModelo();
  const reprovado = comentarioEsperandoOAuditor(c.banco, D, 1, "T1");
  reabrirAprovadaNaRevisao(c.banco);
  descartarRespostaReprovada(c.banco, reprovado);
}

test("D-1: reprovada a resposta e aprovada a revisão sem código novo, o commit da correção continua valendo", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  await reprovarEAprovarARevisao(c);

  await c.conduzirComModelo(10);

  assert.ok(c.prompts[1]?.includes(`commit ${c.sha.slice(0, 7)}`));
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.desfecho, g.resposta]),
    [["proposta", "corrigido", `Corrigido no commit ${c.sha.slice(0, 7)}. explicação`]],
  );
});

test("D-1: com correção nova depois da reprovação, o commit antigo e o novo são aceitos", async () => {
  for (const citado of ["antigo", "novo"]) {
    const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
    await reprovarEAprovarARevisao(c);
    const novo = c.commitar("b.py", 9);
    const sha = citado === "antigo" ? c.sha : novo;
    c.citarNoModelo(sha);

    await c.conduzirComModelo(10);

    assert.ok(c.prompts[1]?.includes(`commit ${c.sha.slice(0, 7)}`));
    assert.ok(c.prompts[1]?.includes(`commit ${novo.slice(0, 7)}`));
    assert.equal(c.gravados()[0]?.resposta, `Corrigido no commit ${sha.slice(0, 7)}. explicação`);
  }
});

test("D-1: o commit anterior ao primeiro registro da thread continua recusado", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const anterior = rodarGit(c.demanda, "log", "--format=%H", "--", "a.txt");
  await reprovarEAprovarARevisao(c);
  c.citarNoModelo(anterior);

  const ag = await c.conduzirComModelo(10);

  assert.equal(ag.encerramento?.falha?.etapa, "check_final");
  assert.ok(!c.prompts[1]?.includes(`commit ${anterior.slice(0, 7)}`));
  assert.equal(c.gravados()[0]?.estado, "aberto");
});

const threadNaPlataforma = (arquivo: string, status?: string) => ({
  ...COMENTARIO_ABERTO,
  arquivo,
  ...(status !== undefined && { status }),
});

function pendenciasParaVoce(banco: DatabaseSync, agendadorAtivo: boolean) {
  salvarConfiguracao(banco, Configuracao.parse({ agendadorAtivo, intervaloMin: 1 }));
  const leituras = leiturasDoCicloDeVida(banco);
  return leituras
    .pendencias(leituras.andamentos({ demandas: [D] }), {
      vivos: [],
      agora: em,
      predecessorasSatisfeitas: () => true,
      porIntegrar: () => [],
    })
    .map((p) => [p.tipo, p.acao_esperada]);
}

test("D-4: as duas threads resolvidas à mão deixam de esperar o Auditor, nada é postado e só resta integrar o PR", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }]);
  await c.conduzirComModelo();
  hospedagem.mudar(1, {
    comentarios: [threadNaPlataforma("app.py", "resolvida"), threadNaPlataforma("a.txt", "resolvida")],
  });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.encerramento?.aguardando_merge_humano, true);
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.resposta, g.desfecho]),
    [
      ["aberto", undefined, undefined],
      ["aberto", undefined, undefined],
    ],
  );
  assert.deepEqual(c.naPlataforma(), [
    { resposta: undefined, status: "resolvida" },
    { resposta: undefined, status: "resolvida" },
  ]);
  for (const agendadorAtivo of [true, false]) {
    assert.deepEqual(pendenciasParaVoce(c.banco, agendadorAtivo), [["acao_externa", "integrar_na_plataforma"]]);
  }
});

test("D-4: a thread resolvida à mão e reaberta na plataforma ganha proposta nova", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }, { arquivo: "a.txt" }]);
  await c.conduzirComModelo();
  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py", "resolvida"), threadNaPlataforma("a.txt")] });
  await c.conduzirComModelo();
  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["aberto", "proposta"],
  );

  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py"), threadNaPlataforma("a.txt")] });
  const ag = await c.conduzirComModelo();

  assert.deepEqual(
    c.gravados().map((g) => g.estado),
    ["proposta", "proposta"],
  );
  assert.equal(c.prompts.length, 3);
  assert.equal(ag.problemas.length, 1);
});

test("D-4: a thread já respondida e resolvida à mão fica postada", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const [gravado] = c.gravados();
  assert.ok(gravado);
  gravarComentarioDoPR(c.banco, { ...gravado, resposta: "r", desfecho: "corrigido", estado: "respondida" });
  hospedagem.mudar(1, { comentarios: [threadNaPlataforma("app.py", "resolvida")] });

  await c.conduzirComModelo();

  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.resposta]),
    [["postada", "r"]],
  );
});

test("a thread postada que volta a aparecer aberta é um comentário novo", async () => {
  const c = await cenarioComThreadsTratadas([{ arquivo: "app.py" }]);
  const [gravado] = c.gravados();
  assert.ok(gravado);
  gravarComentarioDoPR(c.banco, { ...gravado, resposta: "r", desfecho: "corrigido", estado: "postada" });

  const ag = await c.conduzirComModelo();

  assert.equal(ag.demanda.estado, "revisar_demanda");
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.problema, g.resposta]),
    [["aberto", 2, undefined]],
  );
});
