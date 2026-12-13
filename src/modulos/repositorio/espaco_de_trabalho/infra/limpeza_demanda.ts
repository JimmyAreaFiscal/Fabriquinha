import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { branchDemanda, branchRodada } from "../nucleo/nome_do_espaco.ts";
import type { EspacoDeTrabalho } from "../nucleo/espaco_de_trabalho.ts";
import type { Ambiente } from "../../../ambiente/publico.ts";
import { git } from "../../../../shared/infra/processo.ts";
import { ErroDeRegra, mensagem } from "../../../../shared/nucleo/erros.ts";
import { caminhoDaWorktreeDemanda, caminhoDaWorktreeRodada } from "./worktree-demanda.ts";
import { exigirGit, exigirGitNoAmbiente, naFilaDoProjeto, type ProjetoDoRepositorio } from "../../git/publico.ts";
import { podarWorktreesNoCore } from "./worktree.ts";

const TENTATIVAS_DE_REMOCAO_DA_WORKTREE = 20;
const ESPERA_ENTRE_TENTATIVAS_MS = 250;

type ProjetoLimpeza = Pick<ProjetoDoRepositorio, "nome" | "raiz_git">;

const refRemota = async (repo: string, branch: string): Promise<boolean> =>
  (await exigirGit(repo, "ls-remote", "--heads", "origin", `refs/heads/${branch}`)).trim() !== "";
const refLocal = async (ambiente: Ambiente, repo: string, branch: string): Promise<boolean> =>
  (await exigirGitNoAmbiente(ambiente, repo, "for-each-ref", "--format=%(refname)", `refs/heads/${branch}`)).trim() !==
  "";
const partir = (item: string): [string, string] => {
  const i = item.indexOf(":");
  return [item.slice(0, i), item.slice(i + 1)];
};

const pendenciaDaWorktree = (caminho: string): string[] => (existsSync(caminho) ? [`worktree:${caminho}`] : []);

/** `branch_local:<nome>` e `branch_remota:<nome>` da branch que a Fabriquinha criou; a posse vive na config da branch local. */
async function pendenciasDaBranch(ambiente: Ambiente, raizGit: string, branch: string): Promise<string[]> {
  const posse = await exigirGit(raizGit, "config", "--default", "", "--get", `branch.${branch}.fabriquinha`);
  if (posse.trim() === "") return [];
  const pendentes: string[] = [];
  if (await refLocal(ambiente, raizGit, branch)) pendentes.push(`branch_local:${branch}`);
  if (await refRemota(raizGit, branch)) pendentes.push(`branch_remota:${branch}`);
  return pendentes;
}

/** O que o Espaço de Trabalho ainda deixa: a worktree e as branches que a Fabriquinha criou para ele. */
export async function pendenciasDoEspaco(
  ambiente: Ambiente,
  projeto: ProjetoLimpeza,
  espaco: Pick<EspacoDeTrabalho, "pasta" | "branch">,
): Promise<string[]> {
  return [
    ...pendenciaDaWorktree(espaco.pasta),
    ...(await pendenciasDaBranch(ambiente, projeto.raiz_git, espaco.branch)),
  ];
}

/** A demanda que se limpa, com as rodadas dela: cada uma tem a sua worktree e a sua branch. */
interface DemandaComRodadas {
  demanda: { id: string };
  rodadas: readonly { rodada_id: number }[];
}

/** O que a demanda ainda deixa: `worktree:<caminho>`, `branch_local:<nome>` e `branch_remota:<nome>`. */
export async function pendenciasDeLimpeza(
  ambiente: Ambiente,
  raiz: string,
  projeto: ProjetoLimpeza,
  ag: DemandaComRodadas,
): Promise<string[]> {
  const id = ag.demanda.id;
  const pendentes = [
    ...ag.rodadas.map((r) => caminhoDaWorktreeRodada(raiz, projeto.nome, { demanda_id: id, rodada_id: r.rodada_id })),
    caminhoDaWorktreeDemanda(raiz, projeto.nome, id),
  ].flatMap(pendenciaDaWorktree);
  for (const branch of [...ag.rodadas.map((r) => branchRodada(id, r.rodada_id)), branchDemanda(id)]) {
    pendentes.push(...(await pendenciasDaBranch(ambiente, projeto.raiz_git, branch)));
  }
  return pendentes;
}

async function worktreeBloqueadaNoGit(repo: string, alvo: string): Promise<boolean> {
  const lista = await git(repo, "worktree", "list", "--porcelain");
  const comoListadaNoGit = alvo.replaceAll("\\", "/");
  return lista.saida
    .split("\n\n")
    .some((bloco) => bloco.startsWith(`worktree ${comoListadaNoGit}\n`) && /^locked/m.test(bloco));
}

/** O `.git` da worktree sai por último: sem ele o git marca a worktree como 'prunable' e a poda tira o registro dela. */
function apagarPastaDaWorktreeDeixandoGitPorUltimo(alvo: string): void {
  if (!existsSync(alvo)) return;
  for (const entrada of readdirSync(alvo)) {
    if (entrada !== ".git") rmSync(join(alvo, entrada), { recursive: true, force: true });
  }
  rmSync(alvo, { recursive: true, force: true });
}

/**
 * Apaga a pasta da worktree repetindo por ~5 s enquanto algum arquivo estiver travado por outro processo (comum no
 * Windows). O registro no git só sai depois, na poda: se a pasta não sai, lança com o caminho travado e a orientação, e
 * a worktree continua registrada. Worktree bloqueada com `git worktree lock` não é tocada.
 */
async function apagarPastaDaWorktreeComRepeticao(repo: string, alvo: string): Promise<void> {
  if (await worktreeBloqueadaNoGit(repo, alvo)) return;
  let ultimoErro: unknown;
  for (let tentativa = 1; tentativa <= TENTATIVAS_DE_REMOCAO_DA_WORKTREE; tentativa++) {
    try {
      apagarPastaDaWorktreeDeixandoGitPorUltimo(alvo);
      return;
    } catch (erro) {
      ultimoErro = erro;
      if (tentativa < TENTATIVAS_DE_REMOCAO_DA_WORKTREE) await dormir(ESPERA_ENTRE_TENTATIVAS_MS);
    }
  }
  throw new ErroDeRegra(
    `não foi possível apagar ${alvo}: ${mensagem(ultimoErro)}`,
    "feche o programa que usa esse caminho e tente de novo",
  );
}

async function executar(ambiente: Ambiente, repo: string, tipo: string, alvo: string): Promise<boolean> {
  if (tipo === "worktree") {
    await apagarPastaDaWorktreeComRepeticao(repo, alvo);
    await podarWorktreesNoCore(repo);
    return !existsSync(alvo);
  }
  if (tipo === "branch_local") {
    await git(repo, "branch", "-D", alvo);
    return !(await refLocal(ambiente, repo, alvo));
  }
  if (tipo === "branch_remota") {
    if (await refRemota(repo, alvo)) await git(repo, "push", "origin", "--delete", alvo);
    return !(await refRemota(repo, alvo));
  }
  return false;
}

/**
 * Executa só as pendências recebidas, em série na fila git do projeto. Um item que falha não impede os demais.
 * Ordem: worktrees das rodadas, worktree da demanda, remotas e locais. As remotas vão antes das locais porque a
 * posse que as identifica some junto com `branch -D`: uma remota que falhou ainda é reconhecida na reabertura.
 */
export function limparDemanda(
  ambiente: Ambiente,
  raiz: string,
  projeto: ProjetoLimpeza,
  pendentes: readonly string[],
): Promise<{ removidos: string[]; pendentes: string[]; motivos: string[] }> {
  const ordem = ["worktree", "branch_remota", "branch_local"];
  const posicao = (item: string): number => {
    const [tipo, alvo] = partir(item);
    return tipo === "worktree" && /[\\/]rodadas[\\/]/.test(alvo) ? -1 : ordem.indexOf(tipo);
  };
  const ordenados = [...pendentes].sort((a, b) => posicao(a) - posicao(b));
  return naFilaDoProjeto(raiz, projeto.nome, async () => {
    const resultado = { removidos: [] as string[], pendentes: [] as string[], motivos: [] as string[] };
    for (const item of ordenados) {
      const feito = await executar(ambiente, projeto.raiz_git, ...partir(item)).catch((erro: unknown) => {
        resultado.motivos.push(mensagem(erro));
        return false;
      });
      (feito ? resultado.removidos : resultado.pendentes).push(item);
    }
    return resultado;
  });
}

/** Confere no disco e no git que nada do que foi removido sobrou. */
export async function sobrasDaDemanda(
  ambiente: Ambiente,
  projeto: ProjetoLimpeza,
  removidos: readonly string[],
): Promise<string[]> {
  const sobras: string[] = [];
  for (const item of removidos) {
    const [tipo, alvo] = partir(item);
    const sobrou =
      tipo === "worktree"
        ? existsSync(alvo)
        : tipo === "branch_local"
          ? await refLocal(ambiente, projeto.raiz_git, alvo)
          : await refRemota(projeto.raiz_git, alvo);
    if (sobrou) sobras.push(item);
  }
  return sobras;
}
