import { z } from "zod";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";
import type { PlataformaDePR, PRNaPlataforma, SituacaoDoPR } from "../nucleo/plataforma.ts";
import {
  BAIXAR_DE_NOVO,
  comCorpoDoPrEmArquivo,
  comUrl,
  DataDaPlataforma,
  estadoDe,
  LER_DE_NOVO,
  lerJson,
  mergeadoEm,
  mergeSha,
  rodarCliDaPlataforma,
} from "./cli.ts";

type EstadoNaPlataforma = PRNaPlataforma["estado"];
type Conflito = SituacaoDoPR["conflito"];
type EstadoDoCheck = SituacaoDoPR["checks"][number]["estado"];

const ListaGh = z.array(
  z.object({
    number: z.number(),
    url: z.string(),
    state: z.string(),
    body: z.string(),
    baseRefName: z.string(),
    isCrossRepository: z.boolean(),
  }),
);
const ESTADO_GH = new Map<string, EstadoNaPlataforma>([
  ["OPEN", "aberto"],
  ["CLOSED", "fechado"],
  ["MERGED", "mergeado"],
]);
const CONFLITO_GH = new Map<string, Conflito>([
  ["CONFLICTING", "sim"],
  ["MERGEABLE", "nao"],
  ["UNKNOWN", "calculando"],
]);
const CONCLUSAO_APROVADA = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
/** O `state` do StatusContext; o que não está aqui terminou falho. */
const ESTADO_STATUS_GH = new Map<string, EstadoDoCheck>([
  ["PENDING", "andamento"],
  ["EXPECTED", "andamento"],
  ["SUCCESS", "aprovado"],
]);
/** CheckRun: só o COMPLETED tem conclusão; os outros status estão em andamento. */
function estadoDoCheckRun(status: string, conclusao: string): EstadoDoCheck {
  if (status === "COMPLETED") return CONCLUSAO_APROVADA.has(conclusao) ? "aprovado" : "falho";
  return "andamento";
}
const PrGh = z.object({
  state: z.string(),
  url: z.string(),
  mergedAt: DataDaPlataforma.nullable(),
  mergeCommit: z.object({ oid: z.string() }).nullish(),
});
const SituacaoGh = z.object({
  mergeable: z.string(),
  statusCheckRollup: z.array(
    z.discriminatedUnion("__typename", [
      z.object({
        __typename: z.literal("CheckRun"),
        name: z.string(),
        status: z.string(),
        conclusion: z.string(),
        detailsUrl: z.string().optional(),
      }),
      z.object({
        __typename: z.literal("StatusContext"),
        context: z.string(),
        state: z.string(),
        targetUrl: z.string().optional(),
      }),
    ]),
  ),
});

export const github: PlataformaDePR = {
  async listar(repo, branch) {
    const campos = "number,url,state,body,baseRefName,isCrossRepository";
    const args = ["pr", "list", "--head", branch, "--state", "all", "--json", campos];
    return lerJson(await rodarCliDaPlataforma("gh", args, repo), ListaGh, "gh pr list").map((p) => ({
      id: String(p.number),
      url: p.url,
      estado: estadoDe("gh", ESTADO_GH, p.state),
      corpo: p.body,
      base: p.baseRefName,
      deFork: p.isCrossRepository,
    }));
  },
  criar: (repo, base, branch, titulo, corpo) =>
    comCorpoDoPrEmArquivo(corpo, async (arquivo) => {
      const args = ["pr", "create", "--base", base, "--head", branch, "--title", titulo, "--body-file", arquivo];
      const url = String((await rodarCliDaPlataforma("gh", args, repo)).trim().split("\n").at(-1));
      const id = /\/pull\/(\d+)$/.exec(url)?.[1];
      if (id === undefined) {
        throw new ErroExterno(`saída inesperada de gh pr create: ${url}`, "confira a versão do gh");
      }
      return { id, url };
    }),
  atualizar: (repo, pr, titulo, corpo) =>
    comCorpoDoPrEmArquivo(corpo, async (arquivo) => {
      const caminho = `repos/{owner}/{repo}/pulls/${pr.id}`;
      const args = ["api", caminho, "--method", "PATCH", "-f", `title=${titulo}`, "-F", `body=@${arquivo}`, "--silent"];
      await rodarCliDaPlataforma("gh", args, repo);
      return { id: pr.id, url: pr.url };
    }),
  async reabrir(repo, id) {
    await rodarCliDaPlataforma("gh", ["pr", "reopen", id], repo);
  },
  async ler(repo, id) {
    const args = ["pr", "view", id, "--json", "state,url,mergedAt,mergeCommit"];
    const p = lerJson(await rodarCliDaPlataforma("gh", args, repo, LER_DE_NOVO), PrGh, "gh pr view", LER_DE_NOVO);
    const estado = estadoDe("gh", ESTADO_GH, p.state);
    return { estado, url: p.url, ...mergeadoEm(estado, p.mergedAt), ...mergeSha(estado, p.mergeCommit?.oid) };
  },
  async integrar(repo, id) {
    await rodarCliDaPlataforma("gh", ["pr", "merge", id, "--merge"], repo);
  },
  async situacao(repo, id) {
    const args = ["pr", "view", id, "--json", "mergeable,statusCheckRollup"];
    const p = lerJson(await rodarCliDaPlataforma("gh", args, repo), SituacaoGh, "gh pr view");
    const checks = p.statusCheckRollup.map((c): SituacaoDoPR["checks"][number] => {
      if (c.__typename === "StatusContext") {
        return { nome: c.context, estado: ESTADO_STATUS_GH.get(c.state) ?? "falho", ...comUrl(c.targetUrl) };
      }
      return { nome: c.name, estado: estadoDoCheckRun(c.status, c.conclusion), ...comUrl(c.detailsUrl) };
    });
    return { conflito: estadoDe("gh", CONFLITO_GH, p.mergeable, "estado de conflito"), checks };
  },
  async logDoCheckFalho(repo, _id, { nome, url }) {
    const job = /\/actions\/runs\/\d+\/job\/(\d+)/.exec(url ?? "")?.[1];
    if (job === undefined) {
      throw new ErroExterno(`o check ${nome} não é de um job do GitHub Actions: ${url ?? "sem link"}`, BAIXAR_DE_NOVO);
    }
    return rodarCliDaPlataforma("gh", ["run", "view", "--job", job, "--log-failed"], repo, BAIXAR_DE_NOVO);
  },
};
