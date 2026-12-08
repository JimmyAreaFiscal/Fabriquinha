import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { exigirGit } from "../../apoio-testes/repositorio_de_teste.ts";
import type { Ambiente } from "../instancia_descartavel.ts";

export const SKILL_DE_CONTEUDO = "estresse-conteudo";
export const SKILL_DE_PASTA = "estresse-pasta";
export const SKILL_DO_GIT = "estresse-git";

export function conteudoDeSkill(nome: string, corpo = "corpo"): string {
  return `---\nname: ${nome}\ndescription: skill do estresse\n---\n${corpo}\n`;
}

/** Envia JSON à API do ambiente como a própria página (cookie e `Sec-Fetch-Site: same-origin`); lança se o status não for 200. */
export async function enviarJsonPelaApi(
  amb: Pick<Ambiente, "base" | "cookie">,
  metodo: "POST" | "PUT",
  caminho: string,
  corpo: unknown,
): Promise<string> {
  const r = await fetch(`${amb.base}${caminho}`, {
    method: metodo,
    headers: { cookie: amb.cookie, "sec-fetch-site": "same-origin", "content-type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const texto = await r.text();
  if (r.status !== 200) throw new Error(`${metodo} ${caminho}: HTTP ${String(r.status)}: ${texto}`);
  return texto;
}

export async function instalarSkillDeConteudo(amb: Pick<Ambiente, "base" | "cookie">, nome: string): Promise<void> {
  await enviarJsonPelaApi(amb, "POST", "/api/skills", {
    origem: { tipo: "conteudo", conteudo: conteudoDeSkill(nome) },
  });
}

/** Um repositório Git bare local com `skills/<nome>/SKILL.md` na `main`; devolve o caminho do bare, que serve de URL. */
async function criarRepositorioGitDeSkill(raiz: string, nome: string): Promise<string> {
  const bare = join(raiz, "skills-origem.git");
  const clone = join(raiz, "skills-origem");
  const git = (dir: string, ...args: string[]) =>
    exigirGit(dir, "-c", "user.name=Estresse", "-c", "user.email=estresse@exemplo.com", ...args);
  mkdirSync(clone, { recursive: true });
  await git(raiz, "init", "-q", "--bare", bare);
  await git(clone, "init", "-q", "-b", "main");
  mkdirSync(join(clone, "skills", nome), { recursive: true });
  writeFileSync(join(clone, "skills", nome, "SKILL.md"), conteudoDeSkill(nome));
  await git(clone, "add", ".");
  await git(clone, "commit", "-q", "-m", "skill");
  await git(clone, "remote", "add", "origin", bare);
  await git(clone, "push", "-q", "origin", "main");
  return bare;
}

/** Instala no ambiente uma skill de conteúdo, uma de pasta e uma Git (de um bare local), que as rotas de leitura de skills consultam. */
export async function semearSkillsDeLeitura(amb: Ambiente): Promise<void> {
  await instalarSkillDeConteudo(amb, SKILL_DE_CONTEUDO);
  const pasta = join(amb.raiz, "skills-pasta", SKILL_DE_PASTA);
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "SKILL.md"), conteudoDeSkill(SKILL_DE_PASTA));
  await enviarJsonPelaApi(amb, "POST", "/api/skills", { origem: { tipo: "pasta", caminho: pasta } });
  const url = await criarRepositorioGitDeSkill(amb.raiz, SKILL_DO_GIT);
  await enviarJsonPelaApi(amb, "POST", "/api/skills", {
    origem: { tipo: "git", url, ref: "main", caminho: `skills/${SKILL_DO_GIT}` },
  });
}
