import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join, posix } from "node:path";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { exigirGit, naFilaDaPasta } from "../../../repositorio/publico.ts";
import { lerCabecalhoDoSkillMd } from "../nucleo/skill.ts";
import { copiarSkillDaPasta, type SkillLidaDaPasta } from "./origem_pasta.ts";

/** Onde a skill está num repositório Git: a URL, a ref (branch, tag ou commit) e a pasta da skill dentro dele. */
interface OrigemGitDaSkill {
  url: string;
  ref: string;
  caminho: string;
}

/** A skill extraída de um commit: `refCongelada` é verdadeira para tag e commit, que não andam com o repositório. */
interface SkillExtraidaDoGit extends SkillLidaDaPasta {
  commit: string;
  refCongelada: boolean;
}

const REFSPECS_DO_CACHE = ["+refs/heads/*:refs/heads/*", "+refs/tags/*:refs/tags/*"];
const ABREVIACAO_DE_COMMIT = /^[0-9a-f]{7,40}$/i;

function exigirOrigemSegura({ url, ref, caminho }: OrigemGitDaSkill): string {
  if (url.trim() === "" || url.startsWith("-")) throw new ErroDeRegra(`URL do repositório inválida: ${url}`);
  if (ref.trim() === "" || ref.startsWith("-")) throw new ErroDeRegra(`ref inválida: ${ref}`);
  const caminhoNormalizado = posix.normalize(caminho.replaceAll("\\", "/")).replace(/\/$/, "");
  if (caminhoNormalizado.startsWith("/") || caminhoNormalizado.split("/").includes("..")) {
    throw new ErroDeRegra(`caminho da skill deve ser relativo ao repositório: ${caminho}`);
  }
  return caminhoNormalizado;
}

const pastaDoCacheDoRepositorio = (raiz: string, url: string): string =>
  join(raiz, "skills", "git", createHash("sha256").update(url).digest("hex").slice(0, 16));

const caminhoDoSkillMdNoRepositorio = (caminho: string): string =>
  caminho === "." ? "SKILL.md" : `${caminho}/SKILL.md`;

async function tentarGit(pastaDoCache: string, ...args: string[]): Promise<string | undefined> {
  return exigirGit(pastaDoCache, ...args).then(
    (saida) => saida.trim(),
    () => undefined,
  );
}

async function prepararCache(pastaDoCache: string): Promise<void> {
  await mkdir(pastaDoCache, { recursive: true });
  if (!existsSync(join(pastaDoCache, "HEAD"))) await exigirGit(pastaDoCache, "init", "--bare", "--quiet");
}

async function resolverRef(
  pastaDoCache: string,
  ref: string,
  url: string,
): Promise<{ commit: string; refCongelada: boolean }> {
  const daBranch = await tentarGit(pastaDoCache, "rev-parse", "--verify", "--quiet", `refs/heads/${ref}^{commit}`);
  if (daBranch) return { commit: daBranch, refCongelada: false };
  const daTag = await tentarGit(pastaDoCache, "rev-parse", "--verify", "--quiet", `refs/tags/${ref}^{commit}`);
  if (daTag) return { commit: daTag, refCongelada: true };
  const doCommit = ABREVIACAO_DE_COMMIT.test(ref)
    ? await tentarGit(pastaDoCache, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`)
    : undefined;
  if (doCommit) return { commit: doCommit, refCongelada: true };
  throw new ErroDeRegra(`ref ${ref} não encontrada em ${url}`);
}

async function copiarSkillDoCommit(
  pastaDoCache: string,
  commit: string,
  caminho: string,
  destino: string,
): Promise<SkillLidaDaPasta> {
  const caminhoDoSkillMd = caminhoDoSkillMdNoRepositorio(caminho);
  if ((await tentarGit(pastaDoCache, "cat-file", "-e", `${commit}:${caminhoDoSkillMd}`)) === undefined) {
    throw new ErroDeRegra(`SKILL.md não encontrado em ${caminho}`);
  }
  const pastaTemporaria = await mkdtemp(join(pastaDoCache, "..", "extracao-"));
  const arvore = join(pastaTemporaria, "arvore");
  try {
    await exigirGit(pastaDoCache, "worktree", "prune");
    await exigirGit(pastaDoCache, "worktree", "add", "--detach", "--quiet", arvore, commit);
    return await copiarSkillDaPasta(join(arvore, caminho), destino);
  } finally {
    await tentarGit(pastaDoCache, "worktree", "remove", "--force", arvore);
    await rm(pastaTemporaria, { recursive: true, force: true });
    await tentarGit(pastaDoCache, "worktree", "prune");
  }
}

/**
 * Leva a skill do repositório Git para `destino`, usando a credencial Git do host. O repositório fica em cache em
 * `<raiz>/skills/git/`. Branch resolve para a ponta atual; tag e commit, para o commit. Com `commitFixo` (o commit que a
 * instalação registrou para uma tag), usa esse commit mesmo que a tag tenha andado. Sem o caminho com `SKILL.md`, falha
 * com "SKILL.md não encontrado em <caminho>"; falha do Git sobe com a mensagem dele.
 */
/** @testes a entrega de skills ao pi, ticket seguinte da rodada, ainda não a consome */
export async function extrairSkillDoGit(
  raiz: string,
  origem: OrigemGitDaSkill,
  destino: string,
  commitFixo?: string,
): Promise<SkillExtraidaDoGit> {
  const caminho = exigirOrigemSegura(origem);
  const pastaDoCache = pastaDoCacheDoRepositorio(raiz, origem.url);
  return naFilaDaPasta(pastaDoCache, async () => {
    await prepararCache(pastaDoCache);
    const commitFixoJaNoCache =
      commitFixo !== undefined &&
      (await tentarGit(pastaDoCache, "cat-file", "-e", `${commitFixo}^{commit}`)) !== undefined;
    if (!commitFixoJaNoCache) {
      await exigirGit(pastaDoCache, "fetch", "--force", "--quiet", origem.url, ...REFSPECS_DO_CACHE);
    }
    const { commit, refCongelada } =
      commitFixo === undefined
        ? await resolverRef(pastaDoCache, origem.ref, origem.url)
        : { commit: commitFixo, refCongelada: true };
    const skill = await copiarSkillDoCommit(pastaDoCache, commit, caminho, destino);
    return { ...skill, commit, refCongelada };
  });
}

/**
 * A `description` do `SKILL.md` da skill Git no `commit` já resolvido, lida só do cache em `<raiz>/skills/git/`: não
 * clona nem busca. `null` se o cache, o caminho, o commit ou o `SKILL.md` não existirem ou o cabeçalho for inválido.
 */
export async function lerDescricaoDaSkillDoGitEmCache(
  raiz: string,
  origem: OrigemGitDaSkill,
  commit: string,
): Promise<string | null> {
  const pastaDoCache = pastaDoCacheDoRepositorio(raiz, origem.url);
  if (!existsSync(join(pastaDoCache, "HEAD"))) return null;
  return naFilaDaPasta(pastaDoCache, async () => {
    try {
      const caminhoDoSkillMd = caminhoDoSkillMdNoRepositorio(exigirOrigemSegura(origem));
      const conteudo = await exigirGit(pastaDoCache, "show", `${commit}:${caminhoDoSkillMd}`);
      return lerCabecalhoDoSkillMd(conteudo).description;
    } catch {
      return null;
    }
  });
}
