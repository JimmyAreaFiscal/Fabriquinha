import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { branchDemanda, branchRodada } from "../nucleo/nome_do_espaco.ts";
import { limparDemanda, pendenciasDeLimpeza, sobrasDaDemanda } from "./limpeza_demanda.ts";
import { criarRepositorioDeTeste, rodarGit as git } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { caminhoDaWorktreeRodada, garantirWorktreeDemanda, garantirWorktreeRodada } from "./worktree-demanda.ts";
import { AmbienteHostLocal } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import type { ComandoNoAmbiente } from "../../../ambiente/publico.ts";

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
  const pendentes = await pendenciasDeLimpeza(ambiente, c.raiz, c.projeto, ag);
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
  const pendentes = await pendenciasDeLimpeza(ambiente, c.raiz, c.projeto, ag);
  const r = await limparDemanda(ambiente, c.raiz, c.projeto, pendentes);
  assert.deepEqual(r.pendentes, []);
  assert.equal(r.removidos.length, 6);
  assert.deepEqual(await sobrasDaDemanda(ambiente, c.projeto, r.removidos), []);
  assert.deepEqual((await pendenciasDeLimpeza(ambiente, c.raiz, c.projeto, ag)).length, 0);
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
  const pendentes = await pendenciasDeLimpeza(ambiente, c.raiz, c.projeto, ag);
  const r = await limparDemanda(ambiente, c.raiz, c.projeto, pendentes);
  assert.deepEqual(r.pendentes.toSorted(), [`branch_local:${br}`, `worktree:${c.rodada}`]);
  assert.deepEqual(await sobrasDaDemanda(ambiente, c.projeto, r.pendentes), [
    `worktree:${c.rodada}`,
    `branch_local:${br}`,
  ]);
  git(c.repo, "worktree", "unlock", c.rodada);
  assert.deepEqual(await pendenciasDeLimpeza(ambiente, c.raiz, c.projeto, ag), [
    `worktree:${c.rodada}`,
    `branch_local:${br}`,
  ]);
  const de_novo = await limparDemanda(ambiente, c.raiz, c.projeto, r.pendentes);
  assert.deepEqual(de_novo.pendentes, []);
  assert.equal(existsSync(caminhoDaWorktreeRodada(c.raiz, c.projeto.nome, ref)), false);
});

test("remota já ausente conta como feita; item desconhecido ou erro do git ficam pendentes", async () => {
  const c = await cenario();
  git(c.repo, "push", "-q", "origin", "--delete", bd);
  const sem = join(c.dir, "sem-origin");
  mkdirSync(sem);
  git(sem, "init", "-q");
  const r = await limparDemanda(ambiente, c.raiz, c.projeto, [`branch_remota:${bd}`, "outro:x"]);
  assert.deepEqual(r, { removidos: [`branch_remota:${bd}`], pendentes: ["outro:x"], motivos: [] });
  const erro = await limparDemanda(ambiente, c.raiz, { ...c.projeto, raiz_git: sem }, ["branch_remota:x"]);
  assert.deepEqual(erro.pendentes, ["branch_remota:x"]);
});

class AmbienteComArquivoTravado extends AmbienteHostLocal {
  readonly liberaApos: number;
  tentativas = 0;

  constructor(liberaApos: number) {
    super();
    this.liberaApos = liberaApos;
  }

  override executar(comando: ComandoNoAmbiente) {
    const ehRemocao = comando.argumentos.includes("remove");
    if (ehRemocao && this.tentativas++ < this.liberaApos) {
      return Promise.resolve({
        codigo: 128,
        saida: "",
        erro: "error: failed to delete: Device or resource busy",
        limiteEstourado: false,
        duracaoMs: 0,
      });
    }
    return super.executar(comando);
  }
}

const worktreesListadas = (repo: string) => git(repo, "worktree", "list", "--porcelain");

test("arquivo travado que solta em até 3 s: a limpeza repete e a worktree some (CA-1)", async () => {
  const c = await cenario();
  const travado = new AmbienteComArquivoTravado(8);
  const r = await limparDemanda(travado, c.raiz, c.projeto, [`worktree:${c.rodada}`]);
  assert.deepEqual(r.pendentes, []);
  assert.ok(travado.tentativas > 8);
  assert.equal(existsSync(c.rodada), false);
  assert.ok(!worktreesListadas(c.repo).includes(c.rodada));
});

test("arquivo travado que não solta: falha com o caminho e a orientação, e a worktree continua listada (CA-2)", async () => {
  const c = await cenario();
  const pastaTravada = join(c.rodada, "travada");
  mkdirSync(pastaTravada);
  writeFileSync(join(pastaTravada, "preso.txt"), "x");
  chmodSync(pastaTravada, 0o500);
  try {
    const r = await limparDemanda(new AmbienteComArquivoTravado(Infinity), c.raiz, c.projeto, [`worktree:${c.rodada}`]);
    assert.deepEqual(r.pendentes, [`worktree:${c.rodada}`]);
    assert.ok(r.motivos.join().includes(join(pastaTravada, "preso.txt")));
    assert.match(r.motivos.join(), /feche o programa que usa esse caminho e tente de novo/);
    assert.ok(worktreesListadas(c.repo).includes(c.rodada));
  } finally {
    chmodSync(pastaTravada, 0o700);
  }
});
