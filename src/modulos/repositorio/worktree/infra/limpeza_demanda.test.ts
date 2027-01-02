import assert from "node:assert/strict";
import fs, { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import test, { type Mock, type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { branchDemanda, branchRodada } from "../nucleo/nome_do_espaco.ts";
import { limparDemanda, pendenciasDeLimpeza, sobrasDaDemanda } from "./limpeza_demanda.ts";
import { criarRepositorioDeTeste, rodarGit as git } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { caminhoDaWorktreeRodada, garantirWorktreeDemanda, garantirWorktreeRodada } from "./worktree-demanda.ts";
import { AmbienteHostLocal } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { travarArquivoNaRemocao } from "../../../arquivo_travado_para_teste.ts";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";

const ambiente = new AmbienteHostLocal();

const ref = { demanda_id: "D-1", rodada_id: 1 };
const ag = { demanda: { id: "D-1" }, rodadas: [{ rodada_id: 1 }, { rodada_id: 2 }] } as never;
const bd = branchDemanda("D-1");
const br = branchRodada("D-1", 1);

async function cenario() {
  const c = criarRepositorioDeTeste();
  const demanda = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "D-1", c.log);
  const rodada = await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  git(c.repo, "branch", "alheia", "integracao");
  git(c.repo, "config", "branch.fabriquinha/D-1-2.fabriquinha", "rodada:fantasma");
  for (const b of [bd, br, "alheia", "integracao"]) git(c.repo, "push", "-q", "origin", `refs/heads/${b}`);
  const remotas = () => git(c.bare, "for-each-ref", "--format=%(refname:short)", "refs/heads").split("\n");
  return { ...c, demanda, rodada, remotas };
}

test("pendências só da demanda e das rodadas, nunca a base nem branch alheia", async () => {
  const c = await cenario();
  const pendentes = await pendenciasDeLimpeza(c.raiz, c.projeto, ag);
  assert.deepEqual(pendentes.toSorted(), [
    `branch_local:${bd}`,
    `branch_local:${br}`,
    `branch_remota:${bd}`,
    `branch_remota:${br}`,
    `worktree:${c.demanda}`,
    `worktree:${c.rodada}`,
  ]);
});

test("limpa worktrees e branches locais e remotas, preservando base e branch alheia (CA-11)", async () => {
  const c = await cenario();
  const pendentes = await pendenciasDeLimpeza(c.raiz, c.projeto, ag);
  const r = await limparDemanda(c.raiz, c.projeto, pendentes);
  assert.deepEqual(r.pendentes, []);
  assert.equal(r.removidos.length, 6);
  assert.deepEqual(await sobrasDaDemanda(c.projeto, r.removidos), []);
  assert.deepEqual((await pendenciasDeLimpeza(c.raiz, c.projeto, ag)).length, 0);
  assert.deepEqual(c.remotas().toSorted(), ["alheia", "integracao"]);
  assert.match(
    git(c.repo, "branch", "--list", "alheia", "integracao"),
    /alheia[\s\S]*integracao|integracao[\s\S]*alheia/,
  );
  assert.equal(existsSync(c.demanda), false);
});

test("item que falha vira pendência e a reabertura repete só o que falta (CA-12)", async () => {
  const c = await cenario();
  git(c.repo, "worktree", "lock", c.rodada);
  const pendentes = await pendenciasDeLimpeza(c.raiz, c.projeto, ag);
  const r = await limparDemanda(c.raiz, c.projeto, pendentes);
  assert.deepEqual(r.pendentes.toSorted(), [`branch_local:${br}`, `worktree:${c.rodada}`]);
  assert.deepEqual(await sobrasDaDemanda(c.projeto, r.pendentes), [`worktree:${c.rodada}`, `branch_local:${br}`]);
  git(c.repo, "worktree", "unlock", c.rodada);
  assert.deepEqual(await pendenciasDeLimpeza(c.raiz, c.projeto, ag), [`worktree:${c.rodada}`, `branch_local:${br}`]);
  const de_novo = await limparDemanda(c.raiz, c.projeto, r.pendentes);
  assert.deepEqual(de_novo.pendentes, []);
  assert.equal(existsSync(caminhoDaWorktreeRodada(c.raiz, c.projeto.nome, ref)), false);
});

test("remota já ausente conta como feita; item desconhecido ou erro do git ficam pendentes", async () => {
  const c = await cenario();
  git(c.repo, "push", "-q", "origin", "--delete", bd);
  const sem = join(c.dir, "sem-origin");
  mkdirSync(sem);
  git(sem, "init", "-q");
  const r = await limparDemanda(c.raiz, c.projeto, [`branch_remota:${bd}`, "outro:x"]);
  assert.deepEqual(r, { removidos: [`branch_remota:${bd}`], pendentes: ["outro:x"], motivos: [] });
  const erro = await limparDemanda(c.raiz, { ...c.projeto, raiz_git: sem }, ["branch_remota:x"]);
  assert.deepEqual(erro.pendentes, ["branch_remota:x"]);
});

const worktreesListadas = (repo: string) => git(repo, "worktree", "list", "--porcelain");
const comoListadaNoGit = (caminho: string) => caminho.replaceAll("\\", "/");

function travarArquivoNaWorktree(t: TestContext, worktree: string): { arquivo: string; soltar: () => void } {
  const pasta = join(worktree, "travada");
  mkdirSync(pasta);
  const arquivo = join(pasta, "preso.txt");
  writeFileSync(arquivo, "x");
  return { arquivo, ...travarArquivoNaRemocao(t, arquivo) };
}

function contarRemocoesRecusadas(): number {
  const rmSyncComTrava = fs.rmSync as Mock<typeof fs.rmSync>;
  return rmSyncComTrava.mock.calls.filter((chamada) => chamada.error !== undefined).length;
}

async function limparAteAPrimeiraRemocaoRecusada(
  t: TestContext,
  c: Awaited<ReturnType<typeof cenario>>,
  pendentes: string[],
) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  syncBuiltinESMExports();
  t.after(() => {
    t.mock.timers.reset();
    syncBuiltinESMExports();
  });
  const limpeza = limparDemanda(c.raiz, c.projeto, pendentes);
  await esperarCondicaoOuFalhar(() => contarRemocoesRecusadas() > 0, "a primeira tentativa de apagar a worktree");
  return { limpeza };
}

async function avancarRelogioSimulado(t: TestContext, milissegundos: number): Promise<void> {
  t.mock.timers.tick(milissegundos);
  await setImmediate();
}

test("arquivo travado que solta em até 3 s: a limpeza repete e a worktree some (CA-1)", async (t) => {
  const c = await cenario();
  const trava = travarArquivoNaWorktree(t, c.rodada);
  try {
    const { limpeza } = await limparAteAPrimeiraRemocaoRecusada(t, c, [`worktree:${c.rodada}`]);
    await avancarRelogioSimulado(t, 250);
    trava.soltar();
    await avancarRelogioSimulado(t, 250);
    assert.deepEqual(await limpeza, { removidos: [`worktree:${c.rodada}`], pendentes: [], motivos: [] });
    assert.equal(contarRemocoesRecusadas(), 2);
    assert.equal(existsSync(c.rodada), false);
    assert.ok(!worktreesListadas(c.repo).includes(comoListadaNoGit(c.rodada)));
  } finally {
    trava.soltar();
  }
});

test("arquivo travado que não solta: falha com o caminho e a orientação, e a worktree continua listada (CA-2)", async (t) => {
  const c = await cenario();
  const trava = travarArquivoNaWorktree(t, c.rodada);
  try {
    const { limpeza } = await limparAteAPrimeiraRemocaoRecusada(t, c, [`worktree:${c.rodada}`]);
    let limpezaTerminou = false;
    void limpeza.then(() => (limpezaTerminou = true));
    const avancarEConferirTentativas = async (milissegundos: number, tentativas: number) => {
      await avancarRelogioSimulado(t, milissegundos);
      assert.equal(contarRemocoesRecusadas(), tentativas, "a remoção desistiu antes da vigésima tentativa");
    };
    for (let tentativas = 2; tentativas <= 19; tentativas++) await avancarEConferirTentativas(250, tentativas);
    await avancarEConferirTentativas(249, 19);
    assert.equal(limpezaTerminou, false);
    await avancarEConferirTentativas(1, 20);
    const r = await limpeza;
    assert.deepEqual(r.pendentes, [`worktree:${c.rodada}`]);
    assert.ok(r.motivos.join().includes(trava.arquivo));
    assert.match(r.motivos.join(), /feche o programa que usa esse caminho e tente de novo/);
    assert.ok(existsSync(c.rodada));
    assert.ok(worktreesListadas(c.repo).includes(comoListadaNoGit(c.rodada)));
  } finally {
    trava.soltar();
  }
});

test("trava que não solta na rodada: ela segue registrada sem 'prunable' e a poda da demanda não a tira (I-331.T13)", async (t) => {
  const c = await cenario();
  const trava = travarArquivoNaWorktree(t, c.rodada);
  try {
    const pendentes = await pendenciasDeLimpeza(c.raiz, c.projeto, ag);
    const { limpeza } = await limparAteAPrimeiraRemocaoRecusada(t, c, pendentes);
    let tentativasAntesDoAvanco = 0;
    while (contarRemocoesRecusadas() > tentativasAntesDoAvanco) {
      tentativasAntesDoAvanco = contarRemocoesRecusadas();
      await avancarRelogioSimulado(t, 250);
    }
    const r = await limpeza;
    assert.ok(r.pendentes.includes(`worktree:${c.rodada}`));
    assert.ok(r.pendentes.includes(`branch_local:${br}`));
    assert.ok(!r.pendentes.includes(`worktree:${c.demanda}`));
    assert.equal(existsSync(c.demanda), false);
    const listadas = worktreesListadas(c.repo);
    assert.ok(listadas.includes(comoListadaNoGit(c.rodada)));
    assert.ok(!listadas.includes("prunable"));
  } finally {
    trava.soltar();
  }
});

test("worktree já ausente no disco conta como feita", async () => {
  const c = await cenario();
  const r = await limparDemanda(c.raiz, c.projeto, [`worktree:${join(c.dir, "inexistente")}`]);
  assert.deepEqual(r.pendentes, []);
});

const branchesLocaisDoHost = (repo: string): string[] =>
  git(repo, "for-each-ref", "--format=%(refname:short)", "refs/heads/fabriquinha").split("\n").filter(Boolean);

test("branches locais existentes no host são acusadas por pendenciasDeLimpeza e sobrasDaDemanda (CA-4)", async () => {
  const c = await cenario();
  const locais = [`branch_local:${bd}`, `branch_local:${br}`];
  assert.deepEqual(
    (await pendenciasDeLimpeza(c.raiz, c.projeto, ag)).filter((item) => item.startsWith("branch_local:")).toSorted(),
    locais.toSorted(),
  );
  assert.deepEqual(await sobrasDaDemanda(c.projeto, locais), locais);
});

test("limparDemanda remove as branches locais no host e o host não as tem mais (CA-2)", async () => {
  const c = await cenario();
  const r = await limparDemanda(c.raiz, c.projeto, [`worktree:${c.rodada}`, `worktree:${c.demanda}`]);
  assert.deepEqual(r.pendentes, []);
  const locais = [`branch_local:${bd}`, `branch_local:${br}`];
  const feito = await limparDemanda(c.raiz, c.projeto, locais);
  assert.deepEqual(feito.removidos.toSorted(), locais.toSorted());
  assert.deepEqual(feito.pendentes, []);
  assert.deepEqual(branchesLocaisDoHost(c.repo), []);
});

test("branches já apagadas no host não aparecem em sobrasDaDemanda nem em pendenciasDeLimpeza (CA-1, CA-3)", async () => {
  const c = await cenario();
  await limparDemanda(c.raiz, c.projeto, [`worktree:${c.rodada}`, `worktree:${c.demanda}`]);
  git(c.repo, "branch", "-D", bd, br);
  assert.deepEqual(await sobrasDaDemanda(c.projeto, [`branch_local:${bd}`, `branch_local:${br}`]), []);
  const pendentes = await pendenciasDeLimpeza(c.raiz, c.projeto, ag);
  assert.deepEqual(
    pendentes.filter((item) => item.startsWith("branch_local:")),
    [],
  );
});
