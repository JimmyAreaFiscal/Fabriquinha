import { resolve } from "node:path";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { Hospedagem, ProjetoDoRepositorio } from "../../git/publico.ts";
import { executar, git } from "../../../../shared/infra/processo.ts";

const REMOTOS: [RegExp, Hospedagem][] = [
  [/^https:\/\/github\.com\/[^/\s]+\/[^/\s]+$/, "github"],
  [/^git@github\.com:[^/\s]+\/[^/\s]+$/, "github"],
  [/^https:\/\/([^/@\s]+@)?dev\.azure\.com\/[^/\s]+\/[^/\s]+\/_git\/[^/\s]+$/, "azure-devops"],
  [/^https:\/\/([^/@\s]+@)?[^/.@\s]+\.visualstudio\.com\/[^/\s]+\/_git\/[^/\s]+$/, "azure-devops"],
  [/^git@ssh\.dev\.azure\.com:v3\/[^/\s]+\/[^/\s]+\/[^/\s]+$/, "azure-devops"],
  [/^[^/@\s]+@vs-ssh\.visualstudio\.com:v3\/[^/\s]+\/[^/\s]+\/[^/\s]+$/, "azure-devops"],
];

/** Hospedagem pelos formatos de URL do `origin` aceitos (F5 §2.1); qualquer outro host dá `undefined`. */
/** @testes o teste exercita direto; a produção a usa só dentro do módulo */
export const hospedagemDoRemoto = (url: string): Hospedagem | undefined =>
  REMOTOS.find(([padrao]) => padrao.test(url))?.[1];

/** F5 §2: confere repositório, identidade, remoto, branch base e CLI da hospedagem, nessa ordem. */
export async function conferirProjeto({
  raiz_git: repo,
  branch_base,
}: Pick<ProjetoDoRepositorio, "raiz_git" | "branch_base">): Promise<{ hospedagem: Hospedagem }> {
  const topo = await git(repo, "rev-parse", "--show-toplevel");
  if (topo.codigo !== 0) {
    throw new ErroDeRegra(`${repo} não é um repositório git`, "informe o caminho da raiz de um clone do projeto");
  }
  const raiz = resolve(topo.saida.trim());
  if (raiz !== repo) {
    throw new ErroDeRegra(`${repo} não é a raiz do repositório git`, `informe a raiz, ${raiz}`);
  }

  for (const chave of ["user.name", "user.email"]) {
    if ((await git(repo, "config", chave)).saida.trim() === "") {
      throw new ErroDeRegra(
        `o repositório ${repo} não tem ${chave} para os commits`,
        `configure com git -C ${repo} config ${chave} <valor>`,
      );
    }
  }

  const url = (await git(repo, "config", "--get", "remote.origin.url")).saida.trim();
  if (url === "") {
    throw new ErroDeRegra(`o repositório ${repo} não tem o remoto origin`, "adicione com git remote add origin <url>");
  }
  const hospedagem = hospedagemDoRemoto(url);
  if (!hospedagem) {
    throw new ErroDeRegra(
      `o remoto origin (${url}) não é GitHub nem Azure DevOps`,
      "a Fabriquinha só abre PR em github.com e dev.azure.com; aponte o origin para um deles",
    );
  }

  const ref = `refs/heads/${branch_base}`;
  const remoto = await git(repo, "ls-remote", "--heads", "origin", ref);
  if (remoto.codigo !== 0) {
    throw new ErroDeRegra(
      `não foi possível ler o origin de ${repo}: ${remoto.erro.trim()}`,
      "confira o acesso ao remoto com git ls-remote origin",
    );
  }
  if (!remoto.saida.split("\n").some((linha) => linha.endsWith(`\t${ref}`))) {
    throw new ErroDeRegra(`a branch ${branch_base} não existe no origin`, "informe uma branch base já publicada");
  }

  await conferirCli(hospedagem);
  return { hospedagem };
}

/** Conferência 5: o CLI da hospedagem está autenticado (e, no Azure DevOps, com a extensão). */
async function conferirCli(hospedagem: Hospedagem): Promise<void> {
  if (hospedagem === "github") {
    if ((await executar("gh", ["auth", "status", "--hostname", "github.com"])).codigo !== 0) {
      throw new ErroDeRegra("o gh não está autenticado", "rode gh auth login");
    }
  } else {
    if ((await executar("az", ["account", "show"])).codigo !== 0) {
      throw new ErroDeRegra("o az não está autenticado", "rode az login");
    }
    if ((await executar("az", ["extension", "show", "--name", "azure-devops"])).codigo !== 0) {
      throw new ErroDeRegra("falta a extensão azure-devops do az", "rode az extension add --name azure-devops");
    }
  }
}
