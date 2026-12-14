import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";
import {
  integrarPR as integrarPRNaPlataforma,
  publicarPRDe as publicarPRNaPlataforma,
} from "../src/modulos/repositorio/pull_request/infra/pr.ts";
import { plataformaDaHospedagem } from "../src/modulos/repositorio/saas/publico.ts";
import { naFilaDoProjeto, type ProjetoDoRepositorio } from "../src/modulos/repositorio/git/publico.ts";
import { plataformaDoSistema } from "../src/shared/infra/plataforma/plataforma.ts";

const diretoriosAbertos = new Set<string>();
const apagarDiretorio = (dir: string) => {
  rmSync(dir, { recursive: true, force: true });
};
/** No Windows um arquivo aberto, como o `fabriquinha.db` do teste, não se apaga: o `after` desiste e o `exit` apaga. */
const apagarDiretorioSeNaoEstiverEmUso = (dir: string) => {
  try {
    apagarDiretorio(dir);
  } catch {
    return;
  }
};
process.on("exit", () => {
  for (const dir of diretoriosAbertos) apagarDiretorio(dir);
});

const IDENTIDADE_DE_TESTE = ["user.name=Teste", "user.email=teste@exemplo.com"];

/** O ambiente de um processo git que não lê o gitconfig do operador nem o do sistema; vale por chamada, não é global. */
export const AMBIENTE_GIT_ISOLADO = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" } as const;

/** Roda o git em `cwd`, com a identidade de teste e sem o gitconfig do operador; devolve a saída sem a quebra final. */
export const rodarGit = (cwd: string, ...args: string[]): string => {
  const { programa, argumentos } = plataformaDoSistema().resolverExecutavel(
    "git",
    [...IDENTIDADE_DE_TESTE.flatMap((c) => ["-c", c]), ...args],
    process.env,
  );
  return execFileSync(programa, argumentos, {
    cwd,
    stdio: "pipe",
    env: { ...process.env, ...AMBIENTE_GIT_ISOLADO },
  })
    .toString()
    .trim();
};

/** Grava `arquivo` em `repo`, faz o commit e devolve o SHA. */
export function commitarArquivo(repo: string, arquivo: string, conteudo: string): string {
  writeFileSync(join(repo, arquivo), conteudo);
  rodarGit(repo, "add", arquivo);
  rodarGit(repo, "commit", "-q", "-m", arquivo);
  return rodarGit(repo, "rev-parse", "HEAD");
}

/**
 * Um `origin` bare e um clone com a branch base já publicada, mais a raiz da Fabriquinha (vazia) e o projeto `loja`
 * apontando para o clone. O clone leva a identidade de teste no próprio config, que as suas worktrees herdam; assim o
 * código de produção, que roda o git com o ambiente do processo, também consegue commitar.
 */
export function criarRepositorioDeTeste(comandosDePreparacao: string[] = [], branchBase = "integracao") {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-repositorio-")));
  diretoriosAbertos.add(dir);
  after(() => {
    apagarDiretorioSeNaoEstiverEmUso(dir);
  });
  const bare = join(dir, "origin.git");
  const repo = join(dir, "repo");
  const raiz = join(dir, "raiz");
  mkdirSync(raiz);
  rodarGit(dir, "init", "-q", "--bare", bare);
  rodarGit(dir, "clone", "-q", bare, repo);
  for (const c of IDENTIDADE_DE_TESTE) rodarGit(repo, "config", ...c.split("="));
  rodarGit(repo, "checkout", "-q", "-b", branchBase);
  commitarArquivo(repo, "base.txt", "base\n");
  rodarGit(repo, "push", "-q", "origin", branchBase);
  return {
    dir,
    bare,
    repo,
    raiz,
    log: join(raiz, "log"),
    projeto: {
      nome: "loja",
      raiz_git: repo,
      branch_base: branchBase,
      hospedagem: "github" as const,
      verificacoes: {
        preparacao: comandosDePreparacao,
        instalacao: [],
        fitness: [],
        linguagens: [],
        e2e: [],
        globs: [],
      },
    },
    /** Apaga tudo o que o repositório criou, worktrees incluídas. */
    fechar: () => {
      apagarDiretorio(dir);
    },
  };
}

export {
  gravarCommitDemanda,
  commitDoTicketDemanda,
} from "../src/modulos/repositorio/commits/armazenamento/commits_demanda.ts";
export { cursorDaBase } from "../src/modulos/repositorio/commits/armazenamento/commits_humanos.ts";
export { pendenciasDeLimpeza } from "../src/modulos/repositorio/worktree/infra/limpeza_demanda.ts";
export {
  caminhoDaWorktreeDemanda,
  caminhoDaWorktreeRodada,
  garantirWorktreeDemanda,
  garantirWorktreeRodada,
} from "../src/modulos/repositorio/worktree/infra/worktree-demanda.ts";
export { exigirGit, exigirGitNoAmbiente } from "../src/modulos/repositorio/git/infra/comandos_git.ts";
export const integrarPR = (projeto: Pick<ProjetoDoRepositorio, "raiz_git" | "hospedagem">, id: string) =>
  integrarPRNaPlataforma(plataformaDaHospedagem(projeto.hospedagem), projeto, id);

type PublicarPR = Parameters<typeof publicarPRNaPlataforma>;

export const publicarPRDe = (
  raiz: string,
  projeto: Pick<ProjetoDoRepositorio, "nome" | "raiz_git" | "hospedagem">,
  alvo: PublicarPR[3],
  pr: PublicarPR[4],
  conferirCommits: PublicarPR[5],
) => publicarPRNaPlataforma(plataformaDaHospedagem(projeto.hospedagem), raiz, projeto, alvo, pr, conferirCommits);
export { ocupanteDoAmbiente } from "../src/modulos/repositorio/worktree/aplicacao/ambiente_do_espaco.ts";
export { espacoDaRodada } from "../src/modulos/repositorio/worktree/nucleo/espaco_da_worktree.ts";

/** Ocupa a fila git do projeto até `liberar()`; `liberar()` devolve a promessa do trabalho que ocupava a fila. */
export async function ocuparAFilaDoProjeto(raiz: string, nome: string): Promise<() => Promise<void>> {
  const bloqueio = Promise.withResolvers<undefined>();
  const entrouNaFila = Promise.withResolvers<undefined>();
  const ocupacao = naFilaDoProjeto(raiz, nome, async () => {
    entrouNaFila.resolve(undefined);
    await bloqueio.promise;
  });
  await entrouNaFila.promise;
  return () => {
    bloqueio.resolve(undefined);
    return ocupacao;
  };
}
