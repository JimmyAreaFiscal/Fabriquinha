import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as dormir } from "node:timers/promises";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { executar } from "../../../../shared/infra/processo.ts";
import {
  criarRepositorioDeTeste,
  commitarArquivo as commit,
  rodarGit as git,
} from "../../../../../apoio-testes/repositorio_de_teste.ts";
import {
  atualizarWorktreeRodada,
  caminhoDaWorktreeDemanda,
  garantirWorktreeDemanda,
  garantirWorktreeRodada,
} from "./worktree-demanda.ts";
import { exigirGit, naFilaDoProjeto } from "../../git/publico.ts";
import { AmbienteHostLocal } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { esperarCondicaoOuFalhar } from "../../../../../apoio-testes/espera_de_condicao.ts";
import { comandoQueExecutaScriptEmNode } from "../../../comandos_de_shell_para_teste.ts";

const ambiente = new AmbienteHostLocal();

const ref = { demanda_id: "D-1", rodada_id: 1 };
type Cenario = ReturnType<typeof criarRepositorioDeTeste>;

/** Segura a fila do projeto até `liberar()`; só devolve depois que a mutação bloqueante começou. */
async function bloquear(raiz: string, nome: string) {
  let liberar!: () => void;
  let iniciou!: () => void;
  const espera = new Promise<void>((r) => (liberar = r));
  const comecou = new Promise<void>((r) => (iniciou = r));
  const fim = naFilaDoProjeto(raiz, nome, async () => {
    iniciou();
    await espera;
  });
  await comecou;
  return { liberar, fim };
}

const ceder = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
};
const estado = (c: Cenario) => ({
  refs: git(c.repo, "for-each-ref", "--format=%(refname) %(objectname)"),
  config: git(c.repo, "config", "--local", "--list"),
  worktrees: git(c.repo, "worktree", "list", "--porcelain"),
});
const pendente = <T>(p: Promise<T>) => {
  let resolvida = false;
  void p.then(
    () => (resolvida = true),
    () => (resolvida = true),
  );
  return () => !resolvida;
};
const garantirDemanda = (c: Cenario, preparacao = c.projeto) =>
  garantirWorktreeDemanda(ambiente, c.raiz, preparacao, "D-1", c.log);

test("duas garantias novas do mesmo projeto rodam em ordem, só depois de liberar a mutação retida", async () => {
  const c = criarRepositorioDeTeste();
  const antes = estado(c);
  const bloqueio = await bloquear(c.raiz, c.projeto.nome);
  const demanda = garantirDemanda(c);
  const rodada = garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  const emAndamento = pendente(rodada);
  await ceder();
  assert.deepEqual(estado(c), antes);
  assert.equal(existsSync(join(c.raiz, "worktrees")), false);
  assert.equal(emAndamento(), true);
  bloqueio.liberar();
  const [pastaDemanda, pastaRodada] = await Promise.all([demanda, rodada]);
  assert.equal(pastaDemanda, caminhoDaWorktreeDemanda(c.raiz, c.projeto.nome, "D-1"));
  assert.equal(existsSync(pastaRodada), true);
  await bloqueio.fim;
});

test("atualização nova espera a mutação retida e a fila segue depois de uma falha", async () => {
  const c = criarRepositorioDeTeste();
  const demanda = await garantirDemanda(c);
  const rodada = await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  commit(demanda, "novo.txt", "demanda\n");
  const headAntes = git(rodada, "rev-parse", "HEAD");
  const bloqueio = await bloquear(c.raiz, c.projeto.nome);
  const falha = garantirWorktreeRodada(ambiente, c.raiz, c.projeto, { demanda_id: "D-9", rodada_id: 1 }, c.log);
  const falhou = assert.rejects(falha, ErroDeRegra);
  const atualizacao = atualizarWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  await ceder();
  assert.equal(git(rodada, "rev-parse", "HEAD"), headAntes);
  assert.equal(existsSync(join(rodada, "novo.txt")), false);
  bloqueio.liberar();
  await falhou;
  assert.deepEqual(await atualizacao, { status: "atualizada" });
  assert.equal(existsSync(join(rodada, "novo.txt")), true);
});

test("mutação retida que falha não trava a fila", async () => {
  const c = criarRepositorioDeTeste();
  const falha = naFilaDoProjeto(c.raiz, c.projeto.nome, () => Promise.reject(new Error("boom")));
  const seguinte = garantirDemanda(c);
  await assert.rejects(falha, /boom/);
  assert.equal(existsSync(await seguinte), true);
});

test("outro projeto completa mutação enquanto o primeiro segue bloqueado", async () => {
  const c = criarRepositorioDeTeste();
  const outro = criarRepositorioDeTeste();
  const projetoOutro = { ...outro.projeto, nome: "outra" };
  const bloqueio = await bloquear(c.raiz, c.projeto.nome);
  const pasta = await garantirWorktreeDemanda(ambiente, c.raiz, projetoOutro, "D-1", c.log);
  assert.equal(existsSync(pasta), true);
  const retido = garantirDemanda(c);
  const emAndamento = pendente(retido);
  await ceder();
  assert.equal(emAndamento(), true);
  bloqueio.liberar();
  await retido;
});

test("raiz equivalente usa a mesma fila do projeto", async () => {
  const c = criarRepositorioDeTeste();
  for (const raiz of [`${c.raiz}/`, `${c.raiz}/./`, `${c.raiz}/x/..`]) {
    const bloqueio = await bloquear(c.raiz, c.projeto.nome);
    let rodou = false;
    const vez = naFilaDoProjeto(raiz, c.projeto.nome, () => Promise.resolve((rodou = true)));
    await ceder();
    assert.equal(rodou, false, raiz);
    bloqueio.liberar();
    await vez;
  }
});

test("processo de agente na worktree provisionada começa e termina com a fila retida", async () => {
  const c = criarRepositorioDeTeste();
  const demanda = await garantirDemanda(c);
  const bloqueio = await bloquear(c.raiz, c.projeto.nome);
  const retido = garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  const emAndamento = pendente(retido);
  const gravaArquivoDoAgente = 'require("node:fs").writeFileSync("agente.txt", "agente\\n")';
  const r = await executar(process.execPath, ["-e", gravaArquivoDoAgente], { cwd: demanda });
  assert.equal(r.codigo, 0);
  assert.equal(await readFile(join(demanda, "agente.txt"), "utf8"), "agente\n");
  assert.equal(emAndamento(), true);
  bloqueio.liberar();
  await retido;
});

/** Preparação que avisa que começou, criando `inicio`, e só termina quando o teste cria `libera`. */
function preparacaoComBarreira(c: Cenario) {
  const inicio = join(c.dir, "inicio.marca");
  const libera = join(c.dir, "libera.marca");
  const script = join(c.dir, "barreira.mjs");
  writeFileSync(
    script,
    `import { existsSync, writeFileSync } from "node:fs";\nwriteFileSync(${JSON.stringify(inicio)}, "ok\\n");\nwhile (!existsSync(${JSON.stringify(libera)})) await new Promise((pronto) => setTimeout(pronto, 10));\n`,
  );
  const liberar = () => writeFile(libera, "x\n");
  const liberarEDarTempoDeOScriptSair = async () => {
    await liberar();
    await dormir(200);
  };
  return {
    projeto: {
      ...c.projeto,
      verificacoes: { ...c.projeto.verificacoes, preparacao: [comandoQueExecutaScriptEmNode(script)] },
    },
    comecou: () =>
      esperarCondicaoOuFalhar(() => existsSync(inicio), "a preparação começar").catch(async (falha: unknown) => {
        await liberarEDarTempoDeOScriptSair();
        throw falha;
      }),
    liberar,
  };
}
const mutacaoLivre = (c: Cenario) =>
  naFilaDoProjeto(c.raiz, c.projeto.nome, () => exigirGit(c.repo, "config", "teste.livre", "sim"));

test("preparação da demanda não ocupa a fila", async () => {
  const c = criarRepositorioDeTeste();
  const barreira = preparacaoComBarreira(c);
  const garantia = garantirDemanda(c, barreira.projeto);
  await barreira.comecou();
  await mutacaoLivre(c);
  assert.equal(git(c.repo, "config", "teste.livre"), "sim");
  await barreira.liberar();
  await garantia;
});

test("preparação da rodada não ocupa a fila", async () => {
  const c = criarRepositorioDeTeste();
  await garantirDemanda(c);
  const barreira = preparacaoComBarreira(c);
  const garantia = garantirWorktreeRodada(ambiente, c.raiz, barreira.projeto, ref, c.log);
  await barreira.comecou();
  await mutacaoLivre(c);
  assert.equal(git(c.repo, "config", "teste.livre"), "sim");
  await barreira.liberar();
  await assert.doesNotReject(garantia);
});

test("preparação após atualização por merge não ocupa a fila", async () => {
  const c = criarRepositorioDeTeste();
  const demanda = await garantirDemanda(c);
  await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  commit(demanda, "novo.txt", "demanda\n");
  const barreira = preparacaoComBarreira(c);
  const atualizacao = atualizarWorktreeRodada(ambiente, c.raiz, barreira.projeto, ref, c.log);
  await barreira.comecou();
  await mutacaoLivre(c);
  await barreira.liberar();
  assert.deepEqual(await atualizacao, { status: "atualizada" });
});

test("merge e abort do conflito ficam na mesma seção serializada", async () => {
  const c = criarRepositorioDeTeste();
  const demanda = await garantirDemanda(c);
  const rodada = await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  commit(demanda, "base.txt", "demanda\n");
  commit(rodada, "base.txt", "rodada\n");
  const gitDir = git(rodada, "rev-parse", "--path-format=absolute", "--git-dir");
  const observacoes: { merge: boolean; sujo: string }[] = [];
  const sonda = () =>
    naFilaDoProjeto(c.raiz, c.projeto.nome, () => {
      observacoes.push({ merge: existsSync(join(gitDir, "MERGE_HEAD")), sujo: git(rodada, "status", "--porcelain") });
      return Promise.resolve();
    });
  const atualizacao = atualizarWorktreeRodada(ambiente, c.raiz, c.projeto, ref, c.log);
  await Promise.all([sonda(), atualizacao]);
  await sonda();
  assert.deepEqual(await atualizacao, { status: "conflito", arquivos: ["base.txt"] });
  assert.deepEqual(observacoes, [
    { merge: false, sujo: "" },
    { merge: false, sujo: "" },
  ]);
});

/** Preparação que acrescenta uma linha em `contagem` a cada vez que roda e espera a barreira do teste. */
function preparacaoQueContaAsVezes(c: Cenario) {
  const barreira = preparacaoComBarreira(c);
  const contagem = join(c.dir, "contagem.txt");
  const script = join(c.dir, "conta.mjs");
  writeFileSync(
    script,
    `import { appendFileSync } from "node:fs";\nappendFileSync(${JSON.stringify(contagem)}, "x\\n");\n`,
  );
  const projeto = {
    ...barreira.projeto,
    verificacoes: {
      ...barreira.projeto.verificacoes,
      preparacao: [comandoQueExecutaScriptEmNode(script), ...barreira.projeto.verificacoes.preparacao],
    },
  };
  const vezes = async () => (await readFile(contagem, "utf8")).split("\n").filter(Boolean).length;
  const segundaVezOuPrazo = async () => {
    const prazo = Date.now() + 1500;
    while (Date.now() < prazo && (await vezes()) < 2) await dormir(10);
  };
  return { ...barreira, projeto, vezes, segundaVezOuPrazo };
}

test("duas garantias simultâneas da mesma rodada preparam a worktree uma vez só", async () => {
  const c = criarRepositorioDeTeste();
  await garantirDemanda(c);
  const preparacao = preparacaoQueContaAsVezes(c);
  const primeira = garantirWorktreeRodada(ambiente, c.raiz, preparacao.projeto, ref, c.log);
  await preparacao.comecou();
  const segunda = garantirWorktreeRodada(ambiente, c.raiz, preparacao.projeto, ref, c.log);
  await preparacao.segundaVezOuPrazo();
  await preparacao.liberar();
  assert.equal(await primeira, await segunda);
  assert.equal(await preparacao.vezes(), 1);
});

test("duas garantias simultâneas da mesma demanda preparam a worktree uma vez só", async () => {
  const c = criarRepositorioDeTeste();
  const preparacao = preparacaoQueContaAsVezes(c);
  const primeira = garantirDemanda(c, preparacao.projeto);
  await preparacao.comecou();
  const segunda = garantirDemanda(c, preparacao.projeto);
  await preparacao.segundaVezOuPrazo();
  await preparacao.liberar();
  assert.equal(await primeira, await segunda);
  assert.equal(await preparacao.vezes(), 1);
});
