import type { DatabaseSync } from "node:sqlite";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { test } from "node:test";
import promessasComPrazo from "node:timers/promises";
import {
  BRANCH_DEMANDA,
  BRANCH_RODADA,
  cenario,
  DEMANDA,
  hospedagem,
  MARCA,
  REF,
} from "../../../../../../apoio-testes/cenarios/cenario_de_encerramento_rodada.ts";
import { commitarArquivo, rodarGit } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { ErroDeRegra, ErroExterno } from "../../../../../shared/nucleo/erros.ts";
import { cursorDaBase, caminhoDaWorktreeRodada } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { anexosDaDemanda, schemaDoTipo } from "../../../evidencias/publico.ts";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import { conferirEncerramentoRodada } from "./encerramento_rodada.ts";
import { lerComentariosDoPR } from "../../../processo/publico.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { PULAR_CONSULTA_DO_PI_NO_WINDOWS } from "../../../../../../apoio-testes/falsos/pi_falso.ts";

const conferir = (banco: DatabaseSync, ref: typeof REF) =>
  conferirEncerramentoRodada(modulosDoCicloDeTeste(banco), relogioFixo("2026-01-01T00:00:00.000Z"), ref);

test("CA-2, CA-7, CA-12 e CA-13: o PR vai da branch da rodada para a da demanda, nunca para a base, e a rodada fica no gate", async () => {
  const { c, banco, ag, ticket, evidencia, noRemoto, rodada } = await cenario();

  await conferir(banco, REF);

  const prs = hospedagem.prs();
  assert.deepEqual(
    prs.map((p) => [p.head, p.base]),
    [[BRANCH_RODADA, BRANCH_DEMANDA]],
  );
  assert.equal(noRemoto(BRANCH_RODADA), rodarGit(rodada, "rev-parse", "HEAD"));
  assert.equal(noRemoto(BRANCH_DEMANDA), rodarGit(c.repo, "rev-parse", BRANCH_DEMANDA));
  assert.equal(ag().rodadas[0]?.estado, "gate_pr");
  assert.equal(ticket()?.estado, "em_execucao");
  const pr = prs[0];
  assert.ok(pr);
  assert.equal(pr.titulo, "feat: Encerrar a rodada [I-206.R2]");
  assert.ok(pr.corpo.startsWith(MARCA));
  assert.match(pr.corpo, /I-206\.T3/);
  assert.match(pr.corpo, /I-206\.T4/);
  assert.doesNotMatch(`${pr.titulo}\n${pr.corpo}`, /T-\d/);
  assert.deepEqual(evidencia("pr_aberto")?.dados, {
    hospedagem: "github",
    id: "1",
    url: "https://github.com/org/loja/pull/1",
    branch: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    head: rodarGit(rodada, "rev-parse", "HEAD"),
    corpoCompleto: pr.corpo,
    condensado: false,
  });
  assert.deepEqual(evidencia("pr_aberto")?.autor, { tipo: "fabriquinha" });
  assert.deepEqual(
    ag().pull_requests.map(({ rodada_id, numero, url, head, estado }) => ({ rodada_id, numero, url, head, estado })),
    [
      {
        rodada_id: 2,
        numero: 1,
        url: "https://github.com/org/loja/pull/1",
        head: rodarGit(rodada, "rev-parse", "HEAD"),
        estado: "aberto",
      },
    ],
  );
  assert.deepEqual(evidencia("relatorio_produtividade")?.autor, { tipo: "fabriquinha" });
  const relatorio = evidencia("relatorio_produtividade")?.dados as {
    tickets: { ticket: string; custoIncompleto: boolean }[];
    total: { custoIncompleto: boolean };
  };
  assert.deepEqual(
    relatorio.tickets.map((t) => [t.ticket, t.custoIncompleto]),
    [
      ["I-206.T3", true],
      ["I-206.T4", true],
      ["I-206.T5", true],
      ["I-206.T8", true],
    ],
  );
  assert.equal(relatorio.total.custoIncompleto, true);
});

test("o pr_aberto gravado pelo encerramento passa no schema, sem anexo", async () => {
  const { banco, evidencia } = await cenario();

  await conferir(banco, REF);

  const gravada = evidencia("pr_aberto");
  assert.ok(gravada);
  assert.equal(schemaDoTipo("pr_aberto").dados.safeParse(gravada.dados).success, true);
  assert.deepEqual(
    anexosDaDemanda(banco, DEMANDA).filter((a) => a.ticket_id === 8),
    [],
  );
});

test("pr_aberto inválido (a hospedagem devolve uma url sem endereço): a conferência recusa e a evidência não é gravada", async () => {
  const { banco, evidencia, estado } = await cenario();
  hospedagem.responder("pr create", "/pull/7");

  await assert.rejects(conferir(banco, REF), (e: unknown) => e instanceof ErroDeRegra);

  assert.equal(evidencia("pr_aberto"), undefined);
  assert.equal(estado(), "encerrar_rodada");
});

test("CA-3: a ponta nova da demanda entra na rodada antes do PR, e o merge da D04 não barra a publicação", async () => {
  const { banco, demanda, rodada, noRemoto } = await cenario();
  const nova = commitarArquivo(demanda, "da-demanda.txt", "nova\n");

  await conferir(banco, REF);

  rodarGit(rodada, "merge-base", "--is-ancestor", nova, "HEAD");
  assert.equal(noRemoto(BRANCH_RODADA), rodarGit(rodada, "rev-parse", "HEAD"));
  assert.equal(hospedagem.prs().length, 1);
});

test("a base é varrida uma vez antes de publicar o PR, e a falha da varredura só vai ao log", async () => {
  const varrida = await cenario();
  await conferir(varrida.banco, REF);
  assert.equal(
    cursorDaBase(varrida.banco, "loja"),
    rodarGit(varrida.c.repo, "rev-parse", "refs/remotes/origin/integracao"),
  );

  const sem = await cenario();
  sem.banco.exec("DROP TABLE varredura_base");
  await conferir(sem.banco, REF);
  assert.equal(hospedagem.prs().length, 1);
  assert.match(
    readFileSync(join(sem.c.raiz, "execucoes", "encerramento-I-206.R2.log"), "utf8"),
    /varrerCommitsHumanos falhou: .*varredura_base/,
  );
});

test("CA-4: conflito com a ponta da demanda não publica PR e volta a desenvolvimento com um corretivo para o merge", async () => {
  const { banco, demanda, ag, estado, noRemoto } = await cenario();
  commitarArquivo(demanda, "a.txt", "da demanda\n");
  commitarArquivo(demanda, "b.txt", "da demanda\n");

  await conferir(banco, REF);

  assert.deepEqual(hospedagem.prs(), []);
  assert.equal(noRemoto(BRANCH_RODADA), "");
  assert.equal(estado(), "implementar");
  const corretivos = ag().tickets.filter((t) => t.ticket_id > 8);
  assert.equal(corretivos.length, 1);
  const [corretivo] = corretivos;
  assert.equal(corretivo?.etapa, "implementar");
  assert.deepEqual(
    ag()
      .caminhos_ticket.filter((x) => x.ticket_id === corretivo.ticket_id)
      .map((x) => x.caminho)
      .sort(),
    ["a.txt", "b.txt"],
  );
  assert.equal(ag().tickets.find((t) => t.ticket_id === 8)?.estado, "concluido");
});

test("CA-5 e CA-8: PR da queda adotado pela marca, sem PR novo, com conflito: volta a desenvolvimento e conclui o ticket", async () => {
  const { banco, ag, ticket, evidencia, estado } = await cenario();
  hospedagem.abrirPr({
    head: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    titulo: "velho",
    corpo: `${MARCA}\nvelho`,
    estado: "aberto",
    conflito: true,
  });

  await conferir(banco, REF);

  const prs = hospedagem.prs();
  assert.equal(prs.length, 1);
  assert.equal(prs[0]?.titulo, "feat: Encerrar a rodada [I-206.R2]");
  assert.equal(evidencia("pr_aberto")?.dados.id, "1");
  assert.equal(evidencia("pr_aberto")?.dados.url, "https://github.com/org/loja/pull/1");
  assert.equal(estado(), "implementar");
  assert.equal(ticket()?.estado, "concluido");
  const corretivo = ag().tickets.find((t) => t.ticket_id > 8);
  assert.match(corretivo?.titulo ?? "", /conflito do PR da I-206\.R2/);
  assert.doesNotMatch(corretivo?.descricao ?? "", /T-\d/);
});

for (const [hospedagemDoProjeto, comando] of [
  ["github", "api graphql"],
  ["azure-devops", "devops invoke pullRequestThreads"],
] as const) {
  test(`${hospedagemDoProjeto}: CA-6: a plataforma recusa as threads, o erro sobe e o PR não vai ao gate`, async () => {
    const { banco, estado } = await cenario({ hospedagem: hospedagemDoProjeto });
    hospedagem.falhar(comando, "Please run 'az login'");

    await assert.rejects(
      conferir(banco, REF),
      (e: unknown) => e instanceof ErroExterno && e.message.includes("az login"),
    );

    assert.equal(estado(), "encerrar_rodada");
  });

  test(`${hospedagemDoProjeto}: CA-1: thread aberta volta a rodada a implementar com autor, texto, local e link`, async () => {
    const { banco, ag, estado } = await cenario({ hospedagem: hospedagemDoProjeto });
    abrirPRDaRodada({
      comentarios: [{ autor: "revisora", texto: "falta o caso vazio", arquivo: "src/app.py", linha: 12 }],
    });

    await conferir(banco, REF);

    assert.equal(estado(), "implementar");
    const [corretivo, ...outros] = ag().tickets.filter((t) => t.ticket_id > 8);
    assert.deepEqual(outros, []);
    assert.equal(corretivo?.titulo, "Corrigir o comentário de revisora no PR da I-206.R2");
    const [gravado] = lerComentariosDoPR(banco, DEMANDA, 1);
    assert.ok(gravado);
    for (const trecho of ["revisora", "falta o caso vazio", "src/app.py:12", gravado.url]) {
      assert.ok(corretivo.descricao?.includes(trecho), trecho);
    }
    assert.deepEqual(
      [gravado.estado, gravado.rodada_id, gravado.ticket_id, gravado.problema],
      ["aberto", 2, corretivo.ticket_id, undefined],
    );
  });
}

test("CA-2: PR da rodada só com threads resolvidas vai ao gate, sem correção nem comentário gravado", async () => {
  const { banco, ag, estado } = await cenario();
  abrirPRDaRodada({ comentarios: [{ autor: "revisora", texto: "ok", resolvido: true }] });

  await conferir(banco, REF);

  assert.equal(estado(), "gate_pr");
  assert.deepEqual(
    ag().tickets.filter((t) => t.ticket_id > 8),
    [],
  );
  assert.deepEqual(lerComentariosDoPR(banco, DEMANDA, 1), []);
});

test("check falho e dois comentários: uma correção por item, o log no corretivo do check e cada thread no seu ticket", async () => {
  const { c, banco, ag } = await cenario();
  abrirPRDaRodada({
    checks: [{ nome: "windows", estado: "falho", url: URL_DO_JOB_WINDOWS }],
    comentarios: [
      { autor: "ana", texto: "primeiro" },
      { autor: "bia", texto: "segundo" },
    ],
  });
  hospedagem.responder("run view 150967868900", doJob("windows", "Testes", "##[error]quebrou"));

  await conferir(banco, REF);

  const corretivos = ag().tickets.filter((t) => t.ticket_id > 8);
  assert.deepEqual(
    corretivos.map((t) => t.titulo),
    [
      "Corrigir o check windows do PR da I-206.R2",
      "Corrigir o comentário de ana no PR da I-206.R2",
      "Corrigir o comentário de bia no PR da I-206.R2",
    ],
  );
  assert.ok(existsSync(join(c.raiz, "devolucoes", DEMANDA, `T${String(corretivos[0]?.ticket_id)}`, "ci-windows.log")));
  assert.deepEqual(
    lerComentariosDoPR(banco, DEMANDA, 1).map((g) => [g.autor, g.ticket_id]),
    [
      ["ana", corretivos[1]?.ticket_id],
      ["bia", corretivos[2]?.ticket_id],
    ],
  );
});

test("CA-6: check de CI falho volta a desenvolvimento com uma correção por check, sem chegar ao gate", async () => {
  const { banco, ag, estado } = await cenario();
  hospedagem.abrirPr({
    head: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    titulo: "velho",
    corpo: `${MARCA}\nvelho`,
    estado: "aberto",
    checks: [
      { nome: "lint", estado: "falho" },
      { nome: "ci/teste", estado: "falho" },
      { nome: "build", estado: "aprovado" },
    ],
  });

  await conferir(banco, REF);

  assert.equal(estado(), "implementar");
  assert.deepEqual(
    ag()
      .tickets.filter((t) => t.ticket_id > 8)
      .map((t) => t.titulo),
    ["Corrigir o check lint do PR da I-206.R2", "Corrigir o check ci/teste do PR da I-206.R2"],
  );
  assert.match(
    ag().tickets.find((t) => t.titulo === "Corrigir o check lint do PR da I-206.R2")?.descricao ?? "",
    /https:\/\/ci.exemplo.com\/lint/,
  );
});

const URL_DO_JOB_WINDOWS = "https://github.com/org/loja/actions/runs/49078478683/job/150967868900";
const URL_DO_JOB_LINUX = "https://github.com/org/loja/actions/runs/49078478683/job/150967868901";
const doJob = (job: string, passo: string, ...linhas: string[]) =>
  linhas.map((linha) => `${job}\t${passo}\t2026-12-13T10:00:00.0000000Z ${linha}`).join("\n");

function abrirPRDaRodada(extra: Partial<Parameters<typeof hospedagem.abrirPr>[0]>) {
  hospedagem.abrirPr({
    head: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    titulo: "velho",
    corpo: `${MARCA}\nvelho`,
    estado: "aberto",
    ...extra,
  });
}

test("CA-1 e CA-4: cada ticket corretivo recebe só o log dos passos falhos do seu job, e a descrição traz o link e as linhas das falhas", async () => {
  const { c, banco, ag } = await cenario();
  abrirPRDaRodada({
    checks: [
      { nome: "windows", estado: "falho", url: URL_DO_JOB_WINDOWS },
      { nome: "linux", estado: "falho", url: URL_DO_JOB_LINUX },
      { nome: "build", estado: "aprovado" },
    ],
  });
  const logWindows = doJob(
    "windows",
    "Testes",
    "src/a.ts(3,5): error TS2322: tipo errado",
    "##[error]Process completed.",
  );
  const logLinux = doJob("linux", "Lint", "##[error]lint quebrou", "outra linha");
  hospedagem.responder("run view 150967868900", logWindows);
  hospedagem.responder("run view 150967868901", logLinux);

  await conferir(banco, REF);

  const corretivo = (nome: string) =>
    ag().tickets.find((t) => t.titulo === `Corrigir o check ${nome} do PR da I-206.R2`);
  const [windows, linux] = [corretivo("windows"), corretivo("linux")];
  const pastaDoLog = (id: number | undefined) => join(c.raiz, "devolucoes", DEMANDA, `T${String(id)}`);
  assert.deepEqual(readFileSync(join(pastaDoLog(windows?.ticket_id), "ci-windows.log"), "utf8"), logWindows);
  assert.deepEqual(readFileSync(join(pastaDoLog(linux?.ticket_id), "ci-linux.log"), "utf8"), logLinux);
  assert.equal(existsSync(join(pastaDoLog(windows?.ticket_id), "ci-linux.log")), false);
  assert.match(windows?.descricao ?? "", new RegExp(`\\(${URL_DO_JOB_WINDOWS}\\)\\. Corrija a causa`));
  assert.match(windows?.descricao ?? "", /ci-windows\.log/);
  assert.match(windows?.descricao ?? "", /```\nsrc\/a\.ts\(3,5\): error TS2322: tipo errado\nProcess completed\.\n```/);
  assert.doesNotMatch(windows?.descricao ?? "", /lint quebrou/);
  assert.match(linux?.descricao ?? "", /```\nlint quebrou\n```/);
  assert.doesNotMatch(linux?.descricao ?? "", /TS2322/);
});

test("CA-15: o PR da rodada que falha duas vezes só pelo SonarCloud falha com o nome do serviço, sem corretivo", async (teste) => {
  teste.mock.method(promessasComPrazo, "setTimeout", () => Promise.resolve());
  syncBuiltinESMExports();
  teste.after(() => {
    teste.mock.restoreAll();
    syncBuiltinESMExports();
  });
  const { banco, ag, estado } = await cenario({ hospedagem: "azure-devops" });
  abrirPRDaRodada({ checks: [{ nome: "build", estado: "falho", buildId: 77, aoRepetir: { buildId: 78 } }] });
  hospedagem.responder(
    "devops invoke timeline",
    JSON.stringify({ records: [{ name: "SonarCloudAnalyze", type: "Task", result: "failed", log: { id: 5 } }] }),
  );
  hospedagem.responder("devops invoke logs", "##[error]Could not find the pullrequest with key '1'\n");
  const ticketsAntes = ag().tickets.length;

  await assert.rejects(
    conferir(banco, REF),
    (erro: unknown) => erro instanceof ErroDeRegra && erro.message.startsWith("SonarCloud falhou duas vezes"),
  );

  assert.equal(ag().tickets.length, ticketsAntes);
  assert.equal(estado(), "encerrar_rodada");
});

test("CA-2: no Azure DevOps o log vem dos passos falhos do build da política, e a descrição traz as linhas das falhas", async () => {
  const { c, banco, ag } = await cenario({ hospedagem: "azure-devops" });
  abrirPRDaRodada({ checks: [{ nome: "build", estado: "falho", buildId: 77 }] });
  hospedagem.responder(
    "devops invoke timeline",
    JSON.stringify({ records: [{ name: "Testes", type: "Task", result: "failed", log: { id: 5 } }] }),
  );
  const logDoPasso = "2026-12-13T10:00:00.0000000Z ##[error]Cmd.exe exited with code '1'.\n";
  hospedagem.responder("devops invoke logs", logDoPasso);

  await conferir(banco, REF);

  const corretivo = ag().tickets.find((t) => t.titulo === "Corrigir o check build do PR da I-206.R2");
  const pasta = join(c.raiz, "devolucoes", DEMANDA, `T${String(corretivo?.ticket_id)}`);
  assert.equal(readFileSync(join(pasta, "ci-build.log"), "utf8"), `### Testes\n${logDoPasso}`);
  assert.match(corretivo?.descricao ?? "", /```\nCmd\.exe exited with code '1'\.\n```/);
});

test("CA-5: sem como baixar o log, o ticket corretivo nasce só com o link, o encerramento segue e o motivo vai ao log da operação", async () => {
  const { c, banco, ag, estado } = await cenario();
  abrirPRDaRodada({
    checks: [
      { nome: "windows", estado: "falho", url: URL_DO_JOB_WINDOWS },
      { nome: "ci/lint", estado: "falho" },
    ],
  });
  hospedagem.falhar("run view 150967868900", "gh auth login");

  await conferir(banco, REF);

  assert.equal(estado(), "implementar");
  const corretivos = ag().tickets.filter((t) => t.ticket_id > 8);
  assert.deepEqual(
    corretivos.map((t) => t.descricao),
    [
      `O check windows falhou no PR https://github.com/org/loja/pull/1 da I-206.R2 (${URL_DO_JOB_WINDOWS}). Corrija a causa.`,
      "O check ci/lint falhou no PR https://github.com/org/loja/pull/1 da I-206.R2 (https://ci.exemplo.com/ci/lint). Corrija a causa.",
    ],
  );
  assert.equal(existsSync(join(c.raiz, "devolucoes")), false);
  const operacao = readFileSync(join(c.raiz, "execucoes", "encerramento-I-206.R2.log"), "utf8");
  assert.match(
    operacao,
    /não baixou o log do check windows; o ticket corretivo vai só com o link: .*gh run view saiu com código 1: gh auth login/,
  );
  assert.match(operacao, /não baixou o log do check ci\/lint; .*não é de um job do GitHub Actions/);
});

test("CA-6: as falhas além do limite da descrição ficam de fora, com o aviso de quantas, e o arquivo do log fica completo", async () => {
  const { c, banco, ag } = await cenario();
  abrirPRDaRodada({
    checks: [
      { nome: "windows", estado: "falho", url: URL_DO_JOB_WINDOWS },
      { nome: "linux", estado: "falho", url: URL_DO_JOB_LINUX },
    ],
  });
  const erros = Array.from(
    { length: 500 },
    (_, i) => `src/m${String(i)}.ts(1,1): error TS2322: tipo errado ${String(i)}`,
  );
  const logGrande = doJob("windows", "Types", ...erros);
  hospedagem.responder("run view 150967868900", logGrande);
  hospedagem.responder("run view 150967868901", doJob("linux", "Types", "sem formato conhecido"));

  await conferir(banco, REF);

  const windows = ag().tickets.find((t) => t.titulo === "Corrigir o check windows do PR da I-206.R2");
  const descricao = windows?.descricao ?? "";
  assert.ok(palavras(descricao) <= 1000, `${String(palavras(descricao))} palavras`);
  assert.ok(descricao.includes("src/m0.ts(1,1): error TS2322: tipo errado 0\nsrc/m1.ts"));
  const omitidas = Number(/\((\d+) linhas de falha omitidas: veja o log completo\)/.exec(descricao)?.[1]);
  const mantidas = descricao.split("\n").filter((linha) => linha.startsWith("src/m")).length;
  assert.ok(omitidas > 0 && mantidas + omitidas === 500);
  const pasta = join(c.raiz, "devolucoes", DEMANDA, `T${String(windows?.ticket_id)}`);
  assert.equal(readFileSync(join(pasta, "ci-windows.log"), "utf8"), logGrande);
  const linux = ag().tickets.find((t) => t.titulo === "Corrigir o check linux do PR da I-206.R2");
  assert.doesNotMatch(linux?.descricao ?? "", /Linhas das falhas/);
  assert.match(linux?.descricao ?? "", /ci-linux\.log, entre os logs da devolução\.$/);
});

test("o PR de um encerrar_rodada anterior da rodada é conhecido, mesmo sem a marca do ticket atual", async () => {
  const { banco, estado, ag } = await cenario({ anterior: true });
  hospedagem.abrirPr({
    head: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    titulo: "velho",
    corpo: "sem marca",
    estado: "aberto",
  });

  await conferir(banco, REF);

  assert.equal(hospedagem.prs().length, 1);
  assert.equal(hospedagem.prs()[0]?.titulo, "feat: Encerrar a rodada [I-206.R2]");
  assert.equal(estado(), "gate_pr");
  assert.deepEqual(
    ag().pull_requests.map((pr) => [pr.rodada_id, pr.numero]),
    [[2, 1]],
  );
});

test("CA-9: commit que nenhum ticket registrou falha antes do push, diz como desfazer e não cria PR", async () => {
  const { banco, rodada, evidencia, noRemoto, c } = await cenario();
  const orfao = commitarArquivo(rodada, "fora.txt", "fora\n");

  await assert.rejects(
    conferir(banco, REF),
    (e: unknown) =>
      e instanceof ErroDeRegra &&
      e.message.includes(orfao.slice(0, 12)) &&
      e.message.includes("nenhum ticket de desenvolvimento da I-206.R2 registrou") &&
      e.message.includes(`git -C ${caminhoDaWorktreeRodada(c.raiz, "loja", REF)} reset --hard HEAD~1`),
  );

  assert.equal(noRemoto(BRANCH_RODADA), "");
  assert.deepEqual(hospedagem.prs(), []);
  assert.equal(evidencia("pr_aberto"), undefined);
});

test("commit da base publicada trazido por merge para a rodada não é órfão", async () => {
  const { banco, rodada, c, estado } = await cenario();
  commitarArquivo(c.repo, "da-base.txt", "base nova\n");
  rodarGit(c.repo, "push", "-q", "origin", "integracao");
  rodarGit(rodada, "fetch", "-q", "origin", "integracao");
  rodarGit(rodada, "merge", "-q", "--no-ff", "--no-edit", "FETCH_HEAD");

  await conferir(banco, REF);

  assert.equal(estado(), "gate_pr");
});

test("CA-10: a hospedagem recusa o PR, o erro traz a saída do comando e o pr_aberto não é gravado", async () => {
  const { banco, evidencia, estado } = await cenario();
  hospedagem.falhar("pr create", "GraphQL: sem permissão");

  await assert.rejects(
    conferir(banco, REF),
    (e: unknown) => e instanceof ErroExterno && e.message.includes("GraphQL: sem permissão"),
  );

  assert.equal(evidencia("pr_aberto"), undefined);
  assert.equal(estado(), "encerrar_rodada");
});

async function cenarioComDoisItensDoBoards() {
  const c = await cenario({ hospedagem: "azure-devops" });
  const itens = [
    {
      numero: 512,
      tipo: "Bug",
      titulo: "Total errado no carrinho",
      link: "https://dev.azure.com/org/loja/_workitems/edit/512",
    },
    {
      numero: 513,
      tipo: "Task",
      titulo: "Cupom no carrinho",
      link: "https://dev.azure.com/org/loja/_workitems/edit/513",
    },
  ];
  c.banco.prepare("UPDATE demanda SET itens_do_boards = ? WHERE id = ?").run(JSON.stringify(itens), DEMANDA);
  return c;
}

test("o PR da rodada no Azure DevOps sai vinculado aos dois itens do Boards da demanda", async () => {
  const { banco, estado } = await cenarioComDoisItensDoBoards();

  await conferir(banco, REF);

  assert.deepEqual(
    hospedagem.prs().map(({ base, itens }) => ({ base, itens })),
    [{ base: BRANCH_DEMANDA, itens: [512, 513] }],
  );
  assert.equal(estado(), "gate_pr");
});

test("o vínculo recusado no PR da rodada sobe com o erro do Azure, e a nova conferência vincula no mesmo PR", async () => {
  const { banco, evidencia, estado } = await cenarioComDoisItensDoBoards();
  hospedagem.falhar("repos pr work-item add", "TF401232: sem permissão no item");

  await assert.rejects(conferir(banco, REF), /TF401232: sem permissão no item/);

  assert.equal(evidencia("pr_aberto"), undefined);
  assert.equal(estado(), "encerrar_rodada");

  hospedagem.voltarAAceitarTudo();
  await conferir(banco, REF);

  assert.deepEqual(
    hospedagem.prs().map(({ itens }) => itens),
    [[512, 513]],
  );
  assert.equal(estado(), "gate_pr");
});

test("CA-11: sem a documentação do agente o domínio recusa a conferência; o ticket segue em execução e nada é publicado", async () => {
  const { banco, ticket, evidencia } = await cenario({ documentacao: false });

  await assert.rejects(
    conferir(banco, REF),
    (e: unknown) => e instanceof ErroDeRegra && e.message.startsWith("a documentação ainda não foi entregue"),
  );

  assert.equal(ticket()?.estado, "em_execucao");
  assert.equal(evidencia("relatorio_produtividade"), undefined);
  assert.deepEqual(hospedagem.chamadas(), []);
});

test("pré-condições: rodada fora de encerramento, rodada ou ticket inexistente e ticket fora de execução recusam sem efeito", async () => {
  const fora = await cenario({ estado: "implementar" });
  await assert.rejects(conferir(fora.banco, REF), /está em implementar e a demanda em em_execucao/);

  const inexistente = await cenario();
  await assert.rejects(conferir(inexistente.banco, { ...REF, rodada_id: 9 }), /rodada I-206\.R9 não existe/);

  const sem = await cenario({ semTicketEncerrar: true });
  await assert.rejects(conferir(sem.banco, REF), /não tem ticket encerrar_rodada/);

  const aberto = await cenario({ statusEncerrar: "aberto" });
  await assert.rejects(conferir(aberto.banco, REF), /I-206\.T8 está aberto/);
  assert.equal(aberto.ticket()?.estado, "aberto");
  assert.deepEqual(hospedagem.chamadas(), []);
});

test(
  "corpo além do limite da hospedagem: o pi padrão resume a demanda e o custo, e as seções do mensagem_pr ficam inteiras",
  { skip: PULAR_CONSULTA_DO_PI_NO_WINDOWS },
  async () => {
    const { c, banco, evidencia, piFalso } = await cenario({ descricao: `longa${"x".repeat(75)} `.repeat(900) });
    piFalso.roteirizar([{ chamadaUnica: { saida: "Resumo da I-206." } }]);

    await conferir(banco, REF);

    const corpo = hospedagem.prs()[0]?.corpo ?? "";
    assert.ok(corpo.length <= 65_536);
    assert.ok(corpo.startsWith(`${MARCA}\n\n## Contexto (resumido)\n\nResumo da I-206.\n\n## O que mudou`));
    assert.match(corpo, /## Como revisar\n\n1\. Leia o diff\./);
    assert.doesNotMatch(corpo, /longa/);
    const resumo = piFalso
      .registro()
      .filter((entrada) => entrada.evento === "chamada_unica")
      .map((entrada) => entrada.argv?.at(-1))
      .find((prompt) => prompt?.startsWith("Resuma"));
    assert.match(String(resumo), /## Por quê[\s\S]*longa[\s\S]*## Autoria e custo/);
    assert.doesNotMatch(String(resumo), /## Como revisar/);
    assert.equal((evidencia("pr_aberto")?.dados as { condensado: boolean }).condensado, true);
    assert.doesNotMatch(readFileSync(join(c.raiz, "execucoes", "encerramento-I-206.R2.log"), "utf8"), /não resumiu/);
  },
);

test("corpo além do limite e o pi sem resumo: o PR vai sem o contexto, e o log diz por quê", async () => {
  const { c, banco } = await cenario({ descricao: `longa${"x".repeat(75)} `.repeat(900) });

  await conferir(banco, REF);

  const corpo = hospedagem.prs()[0]?.corpo ?? "";
  assert.ok(corpo.startsWith(`${MARCA}\n\n## O que mudou`));
  assert.match(corpo, /## Como revisar\n\n1\. Leia o diff\./);
  assert.match(
    readFileSync(join(c.raiz, "execucoes", "encerramento-I-206.R2.log"), "utf8"),
    /I-206\.R2: o pi não resumiu o contexto do PR em [\d]+ caracteres; vai sem ele/,
  );
});
