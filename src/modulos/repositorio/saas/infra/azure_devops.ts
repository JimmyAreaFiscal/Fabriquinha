import { mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { ErroExterno, mensagem } from "../../../../shared/nucleo/erros.ts";
import type {
  ComentarioAberto,
  DesfechoDaThread,
  ItemDoBoards,
  PlataformaDePR,
  PRNaPlataforma,
  SituacaoDoPR,
} from "../nucleo/plataforma.ts";
import {
  BAIXAR_DE_NOVO,
  comCorpoDoPrEmArquivo,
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

const ESTADO_AZ = new Map<string, EstadoNaPlataforma>([
  ["active", "aberto"],
  ["abandoned", "fechado"],
  ["completed", "mergeado"],
]);
const CONFLITO_AZ = new Map<string, Conflito>([
  ["conflicts", "sim"],
  ["succeeded", "nao"],
  ["queued", "calculando"],
  ["notSet", "calculando"],
]);
const CHECK_AZ = new Map<string, EstadoDoCheck>([
  ["approved", "aprovado"],
  ["queued", "andamento"],
  ["running", "andamento"],
  ["rejected", "falho"],
  ["broken", "falho"],
]);
const ItemAz = z.object({
  id: z.number(),
  url: z.string().includes("/_apis/wit/workItems/"),
  fields: z.object({ "System.WorkItemType": z.string(), "System.Title": z.string(), "System.State": z.string() }),
});
const ItensDoPrAz = z.array(z.object({ id: z.number() }));
/** As políticas do Azure DevOps que são de CI: build e status externo. Revisores e afins ficam de fora. */
const POLITICAS_DE_CI = new Set(["Build", "Status"]);

const PrAz = z.object({
  pullRequestId: z.number(),
  status: z.string(),
  description: z.string().nullish(),
  targetRefName: z.string(),
  /** Preenchido quando a branch de origem é de um fork; `null` senão. */
  forkSource: z.unknown().optional(),
  /** O `az repos pr list` não traz o `webUrl`; só a `url` da API. */
  repository: z.object({ url: z.string(), webUrl: z.string().nullish() }),
  /** `null` enquanto o PR está ativo. */
  closedDate: DataDaPlataforma.nullish(),
  lastMergeCommit: z.object({ commitId: z.string() }).nullish(),
});
type PrAz = z.infer<typeof PrAz>;
/** O `url` do az é o da API; o da página do PR sai do repositório, cuja página a API também nomeia. */
const paginaDoRepositorio = (repository: PrAz["repository"]) =>
  repository.webUrl ?? repository.url.replace("/_apis/git/repositories/", "/_git/");
const doAz = (p: PrAz) => ({
  id: String(p.pullRequestId),
  url: `${paginaDoRepositorio(p.repository)}/pullrequest/${String(p.pullRequestId)}`,
});
const paginaDoBuild = (repository: PrAz["repository"], buildId: number) =>
  `${paginaDoRepositorio(repository).replace(/\/_git\/.*$/, "")}/_build/results?buildId=${String(buildId)}`;

const STATUS_ABERTO_AZ = new Set(["active", "pending"]);
const STATUS_DA_THREAD_AZ: Readonly<Record<DesfechoDaThread, string>> = {
  corrigido: "fixed",
  nao_corrigido: "wontFix",
};

const PrAzParaSituacao = z.object({
  mergeStatus: z.string(),
  repository: PrAz.shape.repository.extend({ id: z.string(), project: z.object({ name: z.string() }) }),
});
const ThreadsAz = z.object({
  value: z.array(
    z.object({
      id: z.number(),
      status: z.string().nullish(),
      threadContext: z
        .object({
          filePath: z.string().nullish(),
          rightFileStart: z.object({ line: z.number() }).nullish(),
        })
        .nullish(),
      comments: z.array(
        z.object({
          author: z.object({ displayName: z.string() }),
          content: z.string().nullish(),
          commentType: z.string().nullish(),
          isDeleted: z.boolean().nullish(),
        }),
      ),
    }),
  ),
});

const PrAzComProjeto = z.object({ repository: z.object({ project: z.object({ name: z.string() }) }) });
const LinhaDoTempoAz = z.object({
  records: z.array(
    z.object({
      name: z.string(),
      type: z.string(),
      result: z.string().nullish(),
      log: z.object({ id: z.number() }).nullish(),
    }),
  ),
});
const PoliticasAz = z.array(
  z.object({
    status: z.string(),
    /** Na política de build, o build que a avaliou. */
    context: z.object({ buildId: z.number().nullish() }).nullish(),
    configuration: z.object({
      type: z.object({ displayName: z.string() }),
      settings: z.object({ displayName: z.string().nullish() }).nullish(),
    }),
  }),
);

/** O nome com que o check aparece: o da configuração da política, ou o do tipo dela. */
const nomeDaPolitica = (p: z.infer<typeof PoliticasAz>[number]) =>
  p.configuration.settings?.displayName ?? p.configuration.type.displayName;

async function lerComentariosAbertos(repo: string, id: string): Promise<ComentarioAberto[]> {
  const pr = await rodarCliDaPlataforma("az", ["repos", "pr", "show", "--id", id, "--output", "json"], repo);
  const { repository } = lerJson(pr, PrAzParaSituacao.pick({ repository: true }), "az repos pr show");
  const rota = [`project=${repository.project.name}`, `repositoryId=${repository.id}`, `pullRequestId=${id}`];
  const args = ["devops", "invoke", "--area", "git", "--resource", "pullRequestThreads", "--api-version", "7.1"];
  const saida = await rodarCliDaPlataforma(
    "az",
    [...args, "--detect", "true", "--route-parameters", ...rota, "--output", "json"],
    repo,
  );
  const pagina = `${paginaDoRepositorio(repository)}/pullrequest/${id}`;
  return lerJson(saida, ThreadsAz, "az devops invoke pullRequestThreads").value.flatMap((thread) => {
    const comentario = thread.comments.find((c) => !c.isDeleted && c.commentType !== "system");
    if (!STATUS_ABERTO_AZ.has(thread.status ?? "") || comentario === undefined) return [];
    const arquivo = thread.threadContext?.filePath?.replace(/^\//, "");
    const linha = thread.threadContext?.rightFileStart?.line;
    return [
      {
        id: String(thread.id),
        autor: comentario.author.displayName,
        texto: comentario.content ?? "",
        ...(arquivo ? { arquivo } : {}),
        ...(linha === undefined ? {} : { linha }),
        url: `${pagina}?discussionId=${String(thread.id)}`,
      },
    ];
  });
}

async function enviarNaThread(
  repo: string,
  id: string,
  thread: string,
  recurso: "pullRequestThreadComments" | "pullRequestThreads",
  metodo: "POST" | "PATCH",
  corpo: object,
): Promise<void> {
  const pr = await rodarCliDaPlataforma("az", ["repos", "pr", "show", "--id", id, "--output", "json"], repo);
  const { repository } = lerJson(pr, PrAzParaSituacao, "az repos pr show");
  const rota = [
    `project=${repository.project.name}`,
    `repositoryId=${repository.id}`,
    `pullRequestId=${id}`,
    `threadId=${thread}`,
  ];
  await comCorpoDoPrEmArquivo(JSON.stringify(corpo), (arquivo) =>
    rodarCliDaPlataforma(
      "az",
      ["devops", "invoke", "--area", "git", "--resource", recurso, "--api-version", "7.1", "--detect", "true"].concat([
        "--http-method",
        metodo,
        "--in-file",
        arquivo,
        "--route-parameters",
        ...rota,
        "--output",
        "json",
      ]),
      repo,
    ),
  );
}

async function lerItemDoBoards(repo: string, numero: number): Promise<ItemDoBoards> {
  const args = ["boards", "work-item", "show", "--id", String(numero), "--detect", "true", "--output", "json"];
  try {
    const saida = await rodarCliDaPlataforma("az", args, repo, "repita o comando");
    const deNovo = "o acesso do az ao Boards, e repita o comando";
    const { id, url, fields } = lerJson(saida, ItemAz, "az boards work-item show", deNovo);
    return {
      numero: id,
      tipo: fields["System.WorkItemType"],
      titulo: fields["System.Title"],
      estado: fields["System.State"],
      link: url.replace("/_apis/wit/workItems/", "/_workitems/edit/"),
    };
  } catch (erro) {
    throw new ErroExterno(`item ${String(numero)} do Azure Boards: ${mensagem(erro)}`);
  }
}

async function vincularItensAoPr(repo: string, id: string, numeros: readonly number[]): Promise<void> {
  const emJson = ["--detect", "true", "--output", "json"];
  const listar = ["repos", "pr", "work-item", "list", "--id", id, ...emJson];
  const saida = await rodarCliDaPlataforma("az", listar, repo);
  const vinculados = new Set(lerJson(saida, ItensDoPrAz, "az repos pr work-item list").map((item) => item.id));
  const faltam = numeros.filter((numero) => !vinculados.has(numero)).map(String);
  if (faltam.length === 0) return;
  const vincular = ["repos", "pr", "work-item", "add", "--id", id, "--work-items", ...faltam, ...emJson];
  await rodarCliDaPlataforma("az", vincular, repo);
}

export const azureDevops: PlataformaDePR = {
  itemDoBoards: lerItemDoBoards,
  vincularItens: vincularItensAoPr,
  async listar(repo, branch) {
    const args = ["repos", "pr", "list", "--detect", "true", "--source-branch", branch, "--status", "all"];
    return lerJson(
      await rodarCliDaPlataforma("az", [...args, "--output", "json"], repo),
      z.array(PrAz),
      "az repos pr list",
    ).map((p) => ({
      ...doAz(p),
      estado: estadoDe("az", ESTADO_AZ, p.status),
      corpo: p.description ?? "",
      base: p.targetRefName.replace(/^refs\/heads\//, ""),
      deFork: p.forkSource != null,
    }));
  },
  criar: (repo, base, branch, titulo, corpo) =>
    comCorpoDoPrEmArquivo(corpo, async (arquivo) => {
      const args = ["repos", "pr", "create", "--detect", "true", "--source-branch", branch, "--target-branch", base];
      const saida = await rodarCliDaPlataforma(
        "az",
        [...args, "--title", titulo, "--description", `@${arquivo}`, "--output", "json"],
        repo,
      );
      return doAz(lerJson(saida, PrAz, "az repos pr create"));
    }),
  atualizar: (repo, pr, titulo, corpo) =>
    comCorpoDoPrEmArquivo(corpo, async (arquivo) => {
      const args = ["repos", "pr", "update", "--id", pr.id, "--title", titulo, "--description", `@${arquivo}`];
      return doAz(
        lerJson(await rodarCliDaPlataforma("az", [...args, "--output", "json"], repo), PrAz, "az repos pr update"),
      );
    }),
  async reabrir(repo, id) {
    await rodarCliDaPlataforma("az", ["repos", "pr", "update", "--id", id, "--status", "active"], repo);
  },
  async ler(repo, id) {
    const saida = await rodarCliDaPlataforma(
      "az",
      ["repos", "pr", "show", "--id", id, "--output", "json"],
      repo,
      LER_DE_NOVO,
    );
    const p = lerJson(saida, PrAz, "az repos pr show", LER_DE_NOVO);
    const estado = estadoDe("az", ESTADO_AZ, p.status);
    return {
      url: doAz(p).url,
      estado,
      ...mergeadoEm(estado, p.closedDate),
      ...mergeSha(estado, p.lastMergeCommit?.commitId),
    };
  },
  async integrar(repo, id) {
    await rodarCliDaPlataforma("az", ["repos", "pr", "update", "--id", id, "--status", "completed"], repo);
  },
  async situacao(repo, id) {
    const pr = await rodarCliDaPlataforma("az", ["repos", "pr", "show", "--id", id, "--output", "json"], repo);
    const { mergeStatus, repository } = lerJson(pr, PrAzParaSituacao, "az repos pr show");
    const args = ["repos", "pr", "policy", "list", "--id", id, "--detect", "true", "--output", "json"];
    const politicas = lerJson(await rodarCliDaPlataforma("az", args, repo), PoliticasAz, "az repos pr policy list");
    const checks = politicas
      .filter((p) => POLITICAS_DE_CI.has(p.configuration.type.displayName) && p.status !== "notApplicable")
      .map((p) => ({
        nome: nomeDaPolitica(p),
        estado: estadoDe("az", CHECK_AZ, p.status, "estado de política"),
        ...(p.context?.buildId == null ? {} : { url: paginaDoBuild(repository, p.context.buildId) }),
      }));
    const conflito = estadoDe("az", CONFLITO_AZ, mergeStatus, "estado de conflito");
    return { conflito, checks };
  },
  comentariosAbertos: lerComentariosAbertos,
  responderThread: (repo, id, thread, texto) =>
    enviarNaThread(repo, id, thread, "pullRequestThreadComments", "POST", {
      content: texto,
      parentCommentId: 1,
      commentType: "text",
    }),
  resolverThread: (repo, id, thread, desfecho) =>
    enviarNaThread(repo, id, thread, "pullRequestThreads", "PATCH", { status: STATUS_DA_THREAD_AZ[desfecho] }),
  async logDoCheckFalho(repo, id, { nome }) {
    const mostrar = ["repos", "pr", "show", "--id", id, "--output", "json"];
    const { repository } = lerJson(
      await rodarCliDaPlataforma("az", mostrar, repo, BAIXAR_DE_NOVO),
      PrAzComProjeto,
      "az repos pr show",
      BAIXAR_DE_NOVO,
    );
    const listar = ["repos", "pr", "policy", "list", "--id", id, "--detect", "true", "--output", "json"];
    const politicas = lerJson(
      await rodarCliDaPlataforma("az", listar, repo, BAIXAR_DE_NOVO),
      PoliticasAz,
      "az repos pr policy list",
      BAIXAR_DE_NOVO,
    );
    const build = politicas.find(
      (p) =>
        POLITICAS_DE_CI.has(p.configuration.type.displayName) &&
        nomeDaPolitica(p) === nome &&
        CHECK_AZ.get(p.status) === "falho",
    )?.context?.buildId;
    if (build == null) {
      throw new ErroExterno(`a política ${nome} do PR ${id} não aponta o build que falhou`, BAIXAR_DE_NOVO);
    }
    const invocar = (recurso: string, rota: string[], saida: string[]) =>
      rodarCliDaPlataforma(
        "az",
        ["devops", "invoke", "--area", "build", "--resource", recurso, "--api-version", "7.1", "--detect", "true"]
          .concat(["--route-parameters", `project=${repository.project.name}`, `buildId=${String(build)}`, ...rota])
          .concat(saida),
        repo,
        BAIXAR_DE_NOVO,
      );
    const linha = await invocar("timeline", [], ["--output", "json"]);
    const { records } = lerJson(linha, LinhaDoTempoAz, "az devops invoke timeline", BAIXAR_DE_NOVO);
    const passosQueFalharam = records.flatMap((r) =>
      r.type === "Task" && r.result === "failed" && r.log ? [{ nome: r.name, idDoLog: r.log.id }] : [],
    );
    const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-log-"));
    try {
      const trechos: string[] = [];
      for (const [i, passo] of passosQueFalharam.entries()) {
        const arquivo = join(pasta, `${String(i)}.log`);
        const rota = [`logId=${String(passo.idDoLog)}`];
        await invocar("logs", rota, ["--accept-media-type", "text/plain", "--out-file", arquivo]);
        trechos.push(`### ${passo.nome}\n${readFileSync(arquivo, "utf8")}`);
      }
      return trechos.join("\n");
    } finally {
      await rm(pasta, { recursive: true, force: true });
    }
  },
};
