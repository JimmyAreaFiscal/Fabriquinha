import { z } from "zod";
import { ErroExterno } from "../../../../shared/nucleo/erros.ts";
import type {
  ChecksFalhos,
  ComentarioAberto,
  PlataformaDePR,
  PRNaPlataforma,
  SituacaoDoPR,
} from "../nucleo/plataforma.ts";
import {
  BAIXAR_DE_NOVO,
  comCorpoDoPrEmArquivo,
  comUrl,
  DataDaPlataforma,
  defeitoSeALeituraFalhar,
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

const CONSULTA_DAS_THREADS =
  "query($owner:String!,$name:String!,$numero:Int!,$cursor:String){repository(owner:$owner,name:$name){" +
  "pullRequest(number:$numero){reviewThreads(first:100,after:$cursor){pageInfo{hasNextPage endCursor} " +
  "nodes{id isResolved path line comments(first:1){nodes{author{login} body url}}}}}}}";

const RESPONDER_NA_THREAD =
  "mutation($thread:ID!,$texto:String!){addPullRequestReviewThreadReply(input:{pullRequestReviewThreadId:$thread,body:$texto}){comment{id}}}";
const RESOLVER_THREAD = "mutation($thread:ID!){resolveReviewThread(input:{threadId:$thread}){thread{isResolved}}}";

const ThreadsGh = z.object({
  data: z.object({
    repository: z.object({
      pullRequest: z.object({
        reviewThreads: z.object({
          pageInfo: z.discriminatedUnion("hasNextPage", [
            z.object({ hasNextPage: z.literal(true), endCursor: z.string() }),
            z.object({ hasNextPage: z.literal(false) }),
          ]),
          nodes: z.array(
            z.object({
              id: z.string(),
              isResolved: z.boolean(),
              path: z.string(),
              line: z.number().nullish(),
              comments: z.object({
                nodes: z.tuple([
                  z.object({ author: z.object({ login: z.string() }).nullish(), body: z.string(), url: z.string() }),
                ]),
              }),
            }),
          ),
        }),
      }),
    }),
  }),
});

type ThreadsDoPR = z.infer<typeof ThreadsGh>["data"]["repository"]["pullRequest"]["reviewThreads"]["nodes"];

function jobDoActions(url: string | undefined) {
  const [, run, job] = /\/actions\/runs\/(\d+)\/job\/(\d+)/.exec(url ?? "") ?? [];
  return run === undefined || job === undefined ? undefined : { run, job };
}

async function lerRollup(repo: string, id: string) {
  const args = ["pr", "view", id, "--json", "mergeable,statusCheckRollup"];
  return lerJson(await rodarCliDaPlataforma("gh", args, repo), SituacaoGh, "gh pr view");
}

async function repetirJobs(repo: string, _id: string, checks: ChecksFalhos) {
  const doActions = checks.flatMap((check) => {
    const alvo = jobDoActions(check.url);
    return alvo ? [{ check, ...alvo }] : [];
  });
  for (const [run, jobs] of Map.groupBy(doActions, (alvo) => alvo.run)) {
    const alvo = jobs.length === 1 ? jobs.flatMap(({ job }) => ["--job", job]) : [run, "--failed"];
    await rodarCliDaPlataforma("gh", ["run", "rerun", ...alvo], repo);
  }
  return doActions.map(({ check }) => check);
}

async function lerThreadsDesdeOCursor(repo: string, id: string, cursor?: string): Promise<ThreadsDoPR> {
  const args = ["api", "graphql", "-F", "owner={owner}", "-F", "name={repo}", "-F", `numero=${id}`];
  const argsDoCursor = cursor === undefined ? [] : ["-f", `cursor=${cursor}`];
  const argsDaConsulta = [...args, ...argsDoCursor, "-f", `query=${CONSULTA_DAS_THREADS}`];
  const saida = await rodarCliDaPlataforma("gh", argsDaConsulta, repo);
  const { nodes, pageInfo } = lerJson(saida, ThreadsGh, "gh api graphql").data.repository.pullRequest.reviewThreads;
  if (!pageInfo.hasNextPage) return nodes;
  return [...nodes, ...(await lerThreadsDesdeOCursor(repo, id, pageInfo.endCursor))];
}

async function lerComentariosAbertos(repo: string, id: string): Promise<ComentarioAberto[]> {
  const threads = await lerThreadsDesdeOCursor(repo, id);
  return threads
    .filter((thread) => !thread.isResolved)
    .map(({ id: idDaThread, path, line, comments }) => {
      const [{ author, body, url }] = comments.nodes;
      return {
        id: idDaThread,
        autor: author?.login ?? "ghost",
        texto: body,
        arquivo: path,
        ...(line == null ? {} : { linha: line }),
        url,
      };
    });
}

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
    const p = await lerRollup(repo, id);
    const checks = p.statusCheckRollup.map((c): SituacaoDoPR["checks"][number] => {
      if (c.__typename === "StatusContext") {
        return { nome: c.context, estado: ESTADO_STATUS_GH.get(c.state) ?? "falho", ...comUrl(c.targetUrl) };
      }
      return { nome: c.name, estado: estadoDoCheckRun(c.status, c.conclusion), ...comUrl(c.detailsUrl) };
    });
    const conflito = estadoDe("gh", CONFLITO_GH, p.mergeable, "estado de conflito");
    return { conflito, checks };
  },
  comentariosAbertos: lerComentariosAbertos,
  async responderThread(repo, _id, thread, texto) {
    await comCorpoDoPrEmArquivo(texto, (arquivo) =>
      rodarCliDaPlataforma(
        "gh",
        ["api", "graphql", "-f", `query=${RESPONDER_NA_THREAD}`, "-f", `thread=${thread}`, "-F", `texto=@${arquivo}`],
        repo,
      ),
    );
  },
  async resolverThread(repo, _id, thread) {
    await rodarCliDaPlataforma(
      "gh",
      ["api", "graphql", "-f", `query=${RESOLVER_THREAD}`, "-f", `thread=${thread}`],
      repo,
    );
  },
  async logDoCheckFalho(repo, _id, { nome, url }) {
    const job = jobDoActions(url)?.job;
    if (job === undefined) {
      throw new ErroExterno(`o check ${nome} não é de um job do GitHub Actions: ${url ?? "sem link"}`, BAIXAR_DE_NOVO);
    }
    return rodarCliDaPlataforma("gh", ["run", "view", "--job", job, "--log-failed"], repo, BAIXAR_DE_NOVO);
  },
  causaDoCheckFalho: (repo, id, { nome, url }) =>
    defeitoSeALeituraFalhar(async () => {
      const { statusCheckRollup } = await lerRollup(repo, id);
      const cancelado = statusCheckRollup.some(
        (c) => c.__typename === "CheckRun" && c.name === nome && c.detailsUrl === url && c.conclusion === "CANCELLED",
      );
      return { tipo: cancelado ? "cancelado" : "defeito" };
    }),
  repetirChecks: repetirJobs,
};
