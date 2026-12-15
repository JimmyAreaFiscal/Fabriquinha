import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { extrairSkillDoGit, lerDescricaoDaSkillDoGitEmCache } from "./origem_git.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-origem-git-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const globalDoGit = join(base, "gitconfig");
writeFileSync(globalDoGit, "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n[init]\n\tdefaultBranch = main\n");
process.env.GIT_CONFIG_GLOBAL = globalDoGit;
process.env.GIT_CONFIG_NOSYSTEM = "1";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();
const skillMd = (cabecalho: string, corpo = "corpo") => `---\n${cabecalho}\n---\n\n${corpo}\n`;
const SKILL_VALIDA = skillMd("name: revisao-sql\ndescription: Use ao revisar SQL.");

let contador = 0;
function criarRepositorio(): string {
  const repo = join(base, `repo-${String(++contador)}`);
  mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  return repo;
}
function commitar(repo: string, arquivos: Record<string, string>): string {
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(repo, caminho, ".."), { recursive: true });
    writeFileSync(join(repo, caminho), conteudo);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "c");
  return git(repo, "rev-parse", "HEAD");
}
const raizDoCache = () => join(base, `cache-${String(++contador)}`);
const destinoDe = () => join(base, `destino-${String(++contador)}`, "revisao-sql");

test("branch: entrega a pasta da skill e o commit da ponta, sem congelar", async () => {
  const repo = criarRepositorio();
  const commit = commitar(repo, { "skills/revisao-sql/SKILL.md": SKILL_VALIDA, "skills/revisao-sql/guia.md": "guia" });
  const destino = destinoDe();
  const extraida = await extrairSkillDoGit(
    raizDoCache(),
    { url: repo, ref: "main", caminho: "skills/revisao-sql" },
    destino,
  );
  assert.equal(extraida.nome, "revisao-sql");
  assert.equal(extraida.descricao, "Use ao revisar SQL.");
  assert.equal(extraida.commit, commit);
  assert.equal(extraida.refCongelada, false);
  assert.match(extraida.sha256, /^[0-9a-f]{64}$/);
  assert.equal(readFileSync(join(destino, "SKILL.md"), "utf8"), SKILL_VALIDA);
  assert.equal(readFileSync(join(destino, "guia.md"), "utf8"), "guia");
  assert.equal(existsSync(join(destino, ".git")), false);
});

test("branch: cada chamada pega a ponta atual, e o cache não deixa worktree nem pasta temporária", async () => {
  const repo = criarRepositorio();
  const primeiro = commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  const raiz = raizDoCache();
  const origem = { url: repo, ref: "main", caminho: "s" };
  assert.equal((await extrairSkillDoGit(raiz, origem, destinoDe())).commit, primeiro);
  const segundo = commitar(repo, { "s/SKILL.md": skillMd("name: revisao-sql\ndescription: Nova.") });
  const destino = destinoDe();
  const nova = await extrairSkillDoGit(raiz, origem, destino);
  assert.equal(nova.commit, segundo);
  assert.equal(nova.descricao, "Nova.");
  assert.match(readFileSync(join(destino, "SKILL.md"), "utf8"), /Nova\./);
  const cache = join(raiz, "skills", "git");
  assert.deepEqual(
    readdirSync(cache).filter((nome) => nome.startsWith("extracao-")),
    [],
  );
});

test("tag: resolve para o commit e congela; com commitFixo ignora a tag que andou", async () => {
  const repo = criarRepositorio();
  const primeiro = commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  git(repo, "tag", "v1");
  const raiz = raizDoCache();
  const origem = { url: repo, ref: "v1", caminho: "s" };
  const instalada = await extrairSkillDoGit(raiz, origem, destinoDe());
  assert.equal(instalada.commit, primeiro);
  assert.equal(instalada.refCongelada, true);

  commitar(repo, { "s/SKILL.md": skillMd("name: revisao-sql\ndescription: Nova.") });
  git(repo, "tag", "-f", "v1");
  const destino = destinoDe();
  const fixa = await extrairSkillDoGit(raiz, origem, destino, primeiro);
  assert.equal(fixa.commit, primeiro);
  assert.equal(fixa.descricao, "Use ao revisar SQL.");
  assert.equal(fixa.sha256, instalada.sha256);
});

test("commitFixo ausente do cache é buscado no repositório", async () => {
  const repo = criarRepositorio();
  const primeiro = commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  const extraida = await extrairSkillDoGit(
    raizDoCache(),
    { url: repo, ref: "v1", caminho: "s" },
    destinoDe(),
    primeiro,
  );
  assert.equal(extraida.commit, primeiro);
});

test("commit como ref: congela", async () => {
  const repo = criarRepositorio();
  const primeiro = commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  commitar(repo, { outro: "x" });
  const extraida = await extrairSkillDoGit(raizDoCache(), { url: repo, ref: primeiro, caminho: "s" }, destinoDe());
  assert.equal(extraida.commit, primeiro);
  assert.equal(extraida.refCongelada, true);
});

test("a skill pode estar na raiz do repositório", async () => {
  const repo = criarRepositorio();
  commitar(repo, { "SKILL.md": SKILL_VALIDA });
  const extraida = await extrairSkillDoGit(raizDoCache(), { url: repo, ref: "main", caminho: "." }, destinoDe());
  assert.equal(extraida.nome, "revisao-sql");
});

test("caminho sem SKILL.md: 'SKILL.md não encontrado em <caminho>'", async () => {
  const repo = criarRepositorio();
  commitar(repo, { "skills/outra/SKILL.md": SKILL_VALIDA });
  await assert.rejects(
    extrairSkillDoGit(raizDoCache(), { url: repo, ref: "main", caminho: "skills/revisao-sql" }, destinoDe()),
    new ErroDeRegra("SKILL.md não encontrado em skills/revisao-sql"),
  );
});

test("SKILL.md sem description é recusado", async () => {
  const repo = criarRepositorio();
  commitar(repo, { "s/SKILL.md": skillMd("name: revisao-sql") });
  await assert.rejects(
    extrairSkillDoGit(raizDoCache(), { url: repo, ref: "main", caminho: "s" }, destinoDe()),
    new ErroDeRegra("SKILL.md sem description"),
  );
});

test("repositório que não existe: erro com a mensagem do Git", async () => {
  await assert.rejects(
    extrairSkillDoGit(raizDoCache(), { url: join(base, "nao-existe.git"), ref: "main", caminho: "s" }, destinoDe()),
    (erro: unknown) =>
      erro instanceof ErroDeRegra && /does not appear to be a git repository|not exist/.test(erro.message),
  );
});

test("ref que não existe no repositório", async () => {
  const repo = criarRepositorio();
  commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  await assert.rejects(
    extrairSkillDoGit(raizDoCache(), { url: repo, ref: "fantasma", caminho: "s" }, destinoDe()),
    new ErroDeRegra(`ref fantasma não encontrada em ${repo}`),
  );
});

test("recusa URL ou ref que o Git leria como opção, e caminho fora do repositório", async () => {
  const raiz = raizDoCache();
  const destino = destinoDe();
  await assert.rejects(
    extrairSkillDoGit(raiz, { url: "--upload-pack=x", ref: "main", caminho: "s" }, destino),
    ErroDeRegra,
  );
  await assert.rejects(extrairSkillDoGit(raiz, { url: "/repo", ref: "--x", caminho: "s" }, destino), ErroDeRegra);
  await assert.rejects(
    extrairSkillDoGit(raiz, { url: "/repo", ref: "main", caminho: "../fora" }, destino),
    ErroDeRegra,
  );
  await assert.rejects(extrairSkillDoGit(raiz, { url: "/repo", ref: "main", caminho: "/etc" }, destino), ErroDeRegra);
});

test("extrações simultâneas do mesmo repositório terminam todas", async () => {
  const repo = criarRepositorio();
  const commit = commitar(repo, { "s/SKILL.md": SKILL_VALIDA });
  const raiz = raizDoCache();
  const extraidas = await Promise.all(
    [1, 2, 3].map(() => extrairSkillDoGit(raiz, { url: repo, ref: "main", caminho: "s" }, destinoDe())),
  );
  assert.deepEqual(
    extraidas.map((extraida) => extraida.commit),
    [commit, commit, commit],
  );
});

test("lerDescricaoDaSkillDoGitEmCache: lê só do cache e devolve null quando falta cache, commit, caminho ou description", async () => {
  const repo = criarRepositorio();
  const commit = commitar(repo, {
    "skills/revisao-sql/SKILL.md": SKILL_VALIDA,
    "skills/sem-description/SKILL.md": skillMd("name: sem-description"),
  });
  const raiz = raizDoCache();
  const origem = { url: repo, ref: "main", caminho: "skills/revisao-sql" };
  assert.equal(await lerDescricaoDaSkillDoGitEmCache(raiz, origem, commit), null);
  await extrairSkillDoGit(raiz, origem, destinoDe());
  assert.equal(await lerDescricaoDaSkillDoGitEmCache(raiz, origem, commit), "Use ao revisar SQL.");
  assert.equal(await lerDescricaoDaSkillDoGitEmCache(raiz, { ...origem, caminho: "." }, commit), null);
  assert.equal(await lerDescricaoDaSkillDoGitEmCache(raiz, { ...origem, caminho: "../fora" }, commit), null);
  assert.equal(await lerDescricaoDaSkillDoGitEmCache(raiz, origem, "0".repeat(40)), null);
  assert.equal(
    await lerDescricaoDaSkillDoGitEmCache(raiz, { ...origem, caminho: "skills/sem-description" }, commit),
    null,
  );
});
