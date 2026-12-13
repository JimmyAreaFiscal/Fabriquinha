/**
 * PR das rodadas e da demanda (F5 §5): conferência de PR criado fora da Fabriquinha (§5.0), publicação (§5.1) e
 * leitura do estado (§5.2) com `gh` ou `az`, no ambiente do serviço, que é o autenticado. Sempre com argumentos em
 * lista: título e corpo nunca viram comando.
 */
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { z } from "zod";
import { ErroDeRegra, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { comoInstante, type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { anotar } from "../../../../shared/infra/registro.ts";
import { executar } from "../../../../shared/infra/processo.ts";
import { LIMITE_COMANDO_MS } from "../../../../shared/nucleo/primitivos.ts";
import { exigirGit, naFilaDoProjeto, type ProjetoDoRepositorio } from "../../git/publico.ts";

/** Um PR da branch da demanda, como a hospedagem o lista. */
interface PRNaHospedagem {
  id: string;
  url: string;
  /** `fechado` é sem merge: pode ser reaberto. */
  estado: "aberto" | "fechado" | "mergeado";
  corpo: string;
  /** A branch de destino. */
  base: string;
  /** A branch de origem é de outro repositório (fork) com o mesmo nome. */
  deFork: boolean;
}

/** O que impede o PR de ir ao gate (F5 §5.1, passo 4): conflito com a base e checks de CI que terminaram falhos. */
export interface ProblemasDoPR {
  conflito: boolean;
  checksFalhos: ChecksFalhos;
}

type ChecksFalhos = readonly { nome: string; url?: string }[];

/** Os comandos de PR de uma hospedagem (F5 §5.1), rodados em `repo`, de onde o CLI descobre o repositório remoto. */
interface CliDePR {
  listar(repo: string, branch: string): Promise<PRNaHospedagem[]>;
  criar(
    repo: string,
    base: string,
    branch: string,
    titulo: string,
    corpo: string,
  ): Promise<{ id: string; url: string }>;
  atualizar(repo: string, pr: PRNaHospedagem, titulo: string, corpo: string): Promise<{ id: string; url: string }>;
  reabrir(repo: string, id: string): Promise<void>;
  ler(repo: string, id: string): Promise<Omit<LeituraDoPR, "lidoEm">>;
  /** Pede à hospedagem o merge commit do PR na base. */
  integrar(repo: string, id: string): Promise<void>;
  situacao(repo: string, id: string): Promise<SituacaoDoPR>;
  /** O log dos passos que falharam do check falho `check` do PR `id`. */
  logDoCheckFalho(repo: string, id: string, check: ChecksFalhos[number]): Promise<string>;
}

/** O conflito do PR com a base e os checks de CI, como a plataforma os informa agora (F5 §5.1, passo 4). */
interface SituacaoDoPR {
  conflito: "sim" | "nao" | "calculando";
  checks: { nome: string; estado: "aprovado" | "falho" | "andamento"; url?: string }[];
}

/** O estado do PR lido na plataforma (F5 §5.2). */
export interface LeituraDoPR {
  estado: PRNaHospedagem["estado"];
  url: string;
  /** Só no PR mergeado, quando a plataforma informa. */
  mergeadoEm?: string;
  /** Só no PR mergeado, quando a plataforma informa: o commit do merge na base. */
  mergeSha?: string;
  lidoEm: string;
}

/** O ticket falha, e a próxima execução tenta de novo; o gate do PR lê de novo. */
const DE_NOVO = "execute o ticket de novo";

/** O log do check falho não baixou: o ticket corretivo nasce só com o link. */
const BAIXAR_DE_NOVO = "baixe o log do check pela plataforma";

/** Roda o CLI e devolve o stdout; a falha vira ErroExterno com a saída do comando (F3 §6, F5 §5.2). */
async function rodarCliDaHospedagem(
  cli: "gh" | "az",
  args: readonly string[],
  cwd: string,
  deNovo = DE_NOVO,
): Promise<string> {
  const r = await executar(cli, args, { cwd, limiteMs: LIMITE_COMANDO_MS });
  if (r.codigo !== 0) {
    throw new ErroExterno(
      `${cli} ${args.slice(0, cli === "gh" ? 2 : args.findIndex((a) => a.startsWith("--"))).join(" ")} saiu com código ${String(r.codigo)}: ${(r.erro + r.saida).trim()}`,
      `confira o acesso do ${cli} à hospedagem e ${deNovo}`,
    );
  }
  return r.saida;
}

/** A saída JSON do CLI no formato esperado, ou ErroExterno com o que veio. */
function lerJson<T>(saida: string, schema: z.ZodType<T>, comando: string, deNovo = DE_NOVO): T {
  let json: unknown;
  try {
    json = JSON.parse(saida);
  } catch {
    json = undefined;
  }
  const r = schema.safeParse(json);
  if (!r.success) {
    throw new ErroExterno(
      `saída inesperada de ${comando}: ${saida.trim().slice(0, 500)}`,
      `confira a versão do CLI e ${deNovo}`,
    );
  }
  return r.data;
}

/**
 * `gh` (`--body-file`) e `az` (`--description @arquivo`) leem o corpo de um arquivo: ele não passa pela linha de comando,
 * que no Windows o cmd.exe interpreta. A limpeza da pasta não propaga a falha: um EBUSY depois do PR criado não pode
 * trocar o resultado da publicação.
 */
async function comCorpoDoPrEmArquivo<T>(
  corpo: string,
  publicarComArquivoDoCorpo: (arquivo: string) => Promise<T>,
): Promise<T> {
  const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-pr-"));
  try {
    writeFileSync(join(pasta, "corpo.md"), corpo, { mode: 0o600 });
    return await publicarComArquivoDoCorpo(join(pasta, "corpo.md"));
  } finally {
    await rm(pasta, { recursive: true, force: true }).catch(() => undefined);
  }
}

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
type EstadoNaHospedagem = PRNaHospedagem["estado"];
const ESTADO_GH = new Map<string, EstadoNaHospedagem>([
  ["OPEN", "aberto"],
  ["CLOSED", "fechado"],
  ["MERGED", "mergeado"],
]);
const ESTADO_AZ = new Map<string, EstadoNaHospedagem>([
  ["active", "aberto"],
  ["abandoned", "fechado"],
  ["completed", "mergeado"],
]);

/** O estado no vocabulário da Fabriquinha; um estado que ela não conhece nunca vira "aberto" ou "aprovado" por engano. */
function estadoDe<T>(cli: "gh" | "az", mapa: ReadonlyMap<string, T>, valor: string, oque = "estado de PR"): T {
  const estado = mapa.get(valor);
  if (estado === undefined) {
    throw new ErroExterno(
      `o ${cli} devolveu um ${oque} que a Fabriquinha não conhece: ${valor}`,
      `confira a versão do ${cli}; os estados conhecidos são ${[...mapa.keys()].join(", ")}`,
    );
  }
  return estado;
}
type Conflito = SituacaoDoPR["conflito"];
type EstadoDoCheck = SituacaoDoPR["checks"][number]["estado"];
const CONFLITO_GH = new Map<string, Conflito>([
  ["CONFLICTING", "sim"],
  ["MERGEABLE", "nao"],
  ["UNKNOWN", "calculando"],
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
/** O link do check, só quando a plataforma o informa. */
const comUrl = (url: string | undefined) => (url ? { url } : {});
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
/** As políticas do Azure DevOps que são de CI: build e status externo. Revisores e afins ficam de fora. */
const POLITICAS_DE_CI = new Set(["Build", "Status"]);
/** Lido no gate do PR: a falha não é de ticket. */
const LER_DE_NOVO = "leia o estado do PR de novo";
const DataDaPlataforma = z.iso.datetime({ offset: true });
/** A data da plataforma no formato do domínio, só no PR mergeado que a traz. */
const mergeadoEm = (estado: PRNaHospedagem["estado"], data: string | null | undefined) =>
  estado === "mergeado" && data ? { mergeadoEm: comoInstante(data) } : {};
/** O SHA do merge, só no PR mergeado que o traz. */
const mergeSha = (estado: PRNaHospedagem["estado"], sha: string | undefined) =>
  estado === "mergeado" && sha ? { mergeSha: sha } : {};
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

const github: CliDePR = {
  async listar(repo, branch) {
    const campos = "number,url,state,body,baseRefName,isCrossRepository";
    const args = ["pr", "list", "--head", branch, "--state", "all", "--json", campos];
    return lerJson(await rodarCliDaHospedagem("gh", args, repo), ListaGh, "gh pr list").map((p) => ({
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
      const url = String((await rodarCliDaHospedagem("gh", args, repo)).trim().split("\n").at(-1));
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
      await rodarCliDaHospedagem("gh", args, repo);
      return { id: pr.id, url: pr.url };
    }),
  async reabrir(repo, id) {
    await rodarCliDaHospedagem("gh", ["pr", "reopen", id], repo);
  },
  async ler(repo, id) {
    const args = ["pr", "view", id, "--json", "state,url,mergedAt,mergeCommit"];
    const p = lerJson(await rodarCliDaHospedagem("gh", args, repo, LER_DE_NOVO), PrGh, "gh pr view", LER_DE_NOVO);
    const estado = estadoDe("gh", ESTADO_GH, p.state);
    return { estado, url: p.url, ...mergeadoEm(estado, p.mergedAt), ...mergeSha(estado, p.mergeCommit?.oid) };
  },
  async integrar(repo, id) {
    await rodarCliDaHospedagem("gh", ["pr", "merge", id, "--merge"], repo);
  },
  async situacao(repo, id) {
    const args = ["pr", "view", id, "--json", "mergeable,statusCheckRollup"];
    const p = lerJson(await rodarCliDaHospedagem("gh", args, repo), SituacaoGh, "gh pr view");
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
    return rodarCliDaHospedagem("gh", ["run", "view", "--job", job, "--log-failed"], repo, BAIXAR_DE_NOVO);
  },
};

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
const doAz = (p: PrAz) => ({
  id: String(p.pullRequestId),
  url: `${p.repository.webUrl ?? p.repository.url.replace("/_apis/git/repositories/", "/_git/")}/pullrequest/${String(p.pullRequestId)}`,
});

const azure: CliDePR = {
  async listar(repo, branch) {
    const args = ["repos", "pr", "list", "--detect", "true", "--source-branch", branch, "--status", "all"];
    return lerJson(
      await rodarCliDaHospedagem("az", [...args, "--output", "json"], repo),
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
      const saida = await rodarCliDaHospedagem(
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
        lerJson(await rodarCliDaHospedagem("az", [...args, "--output", "json"], repo), PrAz, "az repos pr update"),
      );
    }),
  async reabrir(repo, id) {
    await rodarCliDaHospedagem("az", ["repos", "pr", "update", "--id", id, "--status", "active"], repo);
  },
  async ler(repo, id) {
    const saida = await rodarCliDaHospedagem(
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
    await rodarCliDaHospedagem("az", ["repos", "pr", "update", "--id", id, "--status", "completed"], repo);
  },
  async situacao(repo, id) {
    const pr = await rodarCliDaHospedagem("az", ["repos", "pr", "show", "--id", id, "--output", "json"], repo);
    const { mergeStatus } = lerJson(pr, z.object({ mergeStatus: z.string() }), "az repos pr show");
    const args = ["repos", "pr", "policy", "list", "--id", id, "--detect", "true", "--output", "json"];
    const politicas = lerJson(await rodarCliDaHospedagem("az", args, repo), PoliticasAz, "az repos pr policy list");
    const checks = politicas
      .filter((p) => POLITICAS_DE_CI.has(p.configuration.type.displayName) && p.status !== "notApplicable")
      .map((p) => ({
        nome: nomeDaPolitica(p),
        estado: estadoDe("az", CHECK_AZ, p.status, "estado de política"),
      }));
    return { conflito: estadoDe("az", CONFLITO_AZ, mergeStatus, "estado de conflito"), checks };
  },
  async logDoCheckFalho(repo, id, { nome }) {
    const mostrar = ["repos", "pr", "show", "--id", id, "--output", "json"];
    const { repository } = lerJson(
      await rodarCliDaHospedagem("az", mostrar, repo, BAIXAR_DE_NOVO),
      PrAzComProjeto,
      "az repos pr show",
      BAIXAR_DE_NOVO,
    );
    const listar = ["repos", "pr", "policy", "list", "--id", id, "--detect", "true", "--output", "json"];
    const politicas = lerJson(
      await rodarCliDaHospedagem("az", listar, repo, BAIXAR_DE_NOVO),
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
      rodarCliDaHospedagem(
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

/** O nome com que o check aparece: o da configuração da política, ou o do tipo dela. */
const nomeDaPolitica = (p: z.infer<typeof PoliticasAz>[number]) =>
  p.configuration.settings?.displayName ?? p.configuration.type.displayName;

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

const CLIS: Readonly<Record<ProjetoDoRepositorio["hospedagem"], CliDePR>> = { github, "azure-devops": azure };

/** A origem e o destino do PR; `publicarBase` empurra também a base, que pode nunca ter ido ao remoto (branch da demanda). */
interface AlvoDoPR {
  branch: string;
  base: string;
  publicarBase: boolean;
}

/**
 * F5 §5.0 e §5.1: publica o PR de `alvo.branch` para `alvo.base` com `titulo` e `corpo` (já condensado ao limite da
 * hospedagem) e devolve o número, a URL, a branch e o commit publicado.
 *
 * 1. Conferência: lista os PRs da branch. É da Fabriquinha o PR que é um dos `conhecidos` (os ids das evidências
 *    `pr_aberto`, em ordem) ou o adotável: traz a `marca` deste ticket, vai para a base, sai deste repositório, não de
 *    um fork, e não foi mergeado. Qualquer outro foi criado fora: aberto ou mergeado, a publicação falha antes do push;
 *    fechado sem merge, não barra, que é o que a mensagem pede ao Auditor.
 * 2. Na fila git do projeto, `conferirCommits(head)` recusa com ErroDeRegra o commit que não deve subir; depois, o push
 *    (da base também, com `publicarBase`).
 * 3. Atualiza o PR conhecido mais recente ou, sem ele, o adotável, reabrindo-o antes se estiver fechado; sem nenhum,
 *    cria.
 *
 * Retomada: se o PR saiu, mas o registro de `pr_aberto` falhou, o PR fica fora dos conhecidos. A marca o identifica na
 * próxima execução do mesmo ticket, que o adota em vez de barrar o encerramento para sempre.
 * ponytail: a marca é forjável por um agente que já furou as duas primeiras camadas do F5 §5.0; base e repositório de
 * origem conferidos, o PR adotado é o que a Fabriquinha criaria, e o título e o corpo são trocados inteiros.
 */
export async function publicarPRDe(
  raiz: string,
  projeto: Pick<ProjetoDoRepositorio, "nome" | "raiz_git" | "hospedagem">,
  alvo: AlvoDoPR,
  pr: { titulo: string; corpo: string; conhecidos: readonly string[]; marca: string },
  conferirCommits: (head: string) => void | Promise<void>,
): Promise<{ id: string; url: string; branch: string; head: string }> {
  const repo = projeto.raiz_git;
  const { branch, base } = alvo;
  const cli = CLIS[projeto.hospedagem];

  const existentes = await cli.listar(repo, branch);
  const adotavel = (p: PRNaHospedagem) =>
    p.corpo.includes(pr.marca) && p.base === base && !p.deFork && p.estado !== "mergeado";
  const deFora = existentes.filter((p) => !pr.conhecidos.includes(p.id) && !adotavel(p));
  const mergeado = deFora.find((p) => p.estado === "mergeado");
  if (mergeado) {
    throw new ErroDeRegra(
      `PR criado fora da Fabriquinha e já mergeado: ${mergeado.url}`,
      "a Fabriquinha não publica sobre ele; o Auditor resolve na plataforma, revertendo o merge se o código não " +
        "devia ter entrado, e decide o destino da demanda",
    );
  }
  const aberto = deFora.find((p) => p.estado === "aberto");
  if (aberto) throw new ErroDeRegra(`PR criado fora da Fabriquinha: ${aberto.url}`, "feche-o e reabra o ticket");

  const head = await naFilaDoProjeto(raiz, projeto.nome, async () => {
    const sha = (await exigirGit(repo, "rev-parse", `refs/heads/${branch}`)).trim();
    await conferirCommits(sha);
    if (alvo.publicarBase) await exigirGit(repo, "push", "origin", `refs/heads/${base}:refs/heads/${base}`);
    await exigirGit(repo, "push", "-u", "origin", `refs/heads/${branch}:refs/heads/${branch}`);
    return sha;
  });

  const existente = existentes.find((p) => p.id === pr.conhecidos.at(-1)) ?? existentes.find(adotavel);
  if (!existente) return { ...(await cli.criar(repo, base, branch, pr.titulo, pr.corpo)), branch, head };
  if (existente.estado === "fechado") await cli.reabrir(repo, existente.id);
  return { ...(await cli.atualizar(repo, existente, pr.titulo, pr.corpo)), branch, head };
}

/** O estado do PR `id`, lido agora na plataforma. */
export async function lerPR(
  projeto: Pick<ProjetoDoRepositorio, "raiz_git" | "hospedagem">,
  id: string,
  relogio: Relogio = relogioDoSistema,
): Promise<LeituraDoPR> {
  const leitura = await CLIS[projeto.hospedagem].ler(projeto.raiz_git, id);
  return { ...leitura, lidoEm: relogio.agora() };
}

/**
 * Integra o PR `id` na base com merge commit pela hospedagem e devolve o SHA do merge, confirmado pela releitura.
 * PR já mergeado não é integrado de novo: devolve o SHA dele. Falha da hospedagem, ou merge que a releitura não
 * confirma, lança ErroExterno.
 */
export async function integrarPR(
  projeto: Pick<ProjetoDoRepositorio, "raiz_git" | "hospedagem">,
  id: string,
): Promise<string> {
  const cli = CLIS[projeto.hospedagem];
  let leitura = await cli.ler(projeto.raiz_git, id);
  if (leitura.estado !== "mergeado") {
    await cli.integrar(projeto.raiz_git, id);
    leitura = await cli.ler(projeto.raiz_git, id);
  }
  if (leitura.estado !== "mergeado" || !leitura.mergeSha) {
    throw new ErroExterno(
      `a hospedagem não confirmou o merge do PR ${id}`,
      "confira o PR na plataforma e tente de novo",
    );
  }
  return leitura.mergeSha;
}

/**
 * O log dos passos que falharam do check `check` do PR `idDoPR` (`gh run view --log-failed` no GitHub; os passos
 * falhos do build da política no Azure DevOps). Lança ErroExterno quando o CLI falha ou o log vem vazio, o que
 * acontece enquanto a plataforma ainda não o disponibilizou.
 */
export async function lerLogDoCheckFalho(
  projeto: Pick<ProjetoDoRepositorio, "raiz_git" | "hospedagem">,
  idDoPR: string,
  check: ChecksFalhos[number],
): Promise<string> {
  const log = await CLIS[projeto.hospedagem].logDoCheckFalho(projeto.raiz_git, idDoPR, check);
  if (log.trim() === "") {
    throw new ErroExterno(
      `a hospedagem não devolveu o log dos passos que falharam do check ${check.nome}`,
      BAIXAR_DE_NOVO,
    );
  }
  return log;
}

/**
 * Os padrões da espera de `verificarPR`.
 * ponytail: leitura a cada 10 s (um `gh` barato) e 1 min de carência: a CI do GitHub registra o primeiro check em
 * segundos, e o repositório sem CI pagava 2 min por PR; voltar a 2 min se uma CI lenta passar como "sem CI".
 * @testes o teste confere os valores; a produção os lê só no destructuring de `verificarPR`
 */
export const PADROES_DA_ESPERA_DO_PR = { limiteMs: 60 * 60_000, intervaloMs: 10_000, carenciaMs: 60_000 };

export interface OpcoesVerificacao {
  /** Quanto esperar a plataforma decidir o PR (F5 §5.1: 60 minutos). */
  limiteMs?: number;
  /** Intervalo entre as leituras da situação. */
  intervaloMs?: number;
  /** Quanto esperar um primeiro check antes de aceitar que o PR não tem CI. */
  carenciaMs?: number;
}

/**
 * F5 §5.1, passo 4: espera a plataforma decidir o conflito do PR com a base e os checks de CI, até `limiteMs`, e
 * devolve os problemas. Conflito volta na hora. Sem conflito, a leitura só vale sem check em andamento e com algum
 * check: a lista vazia é a CI que ainda não registrou, e só passada a `carenciaMs` vale como PR sem CI. Cada espera vai
 * para o `log`; passado o limite, lança ErroExterno com o que ainda espera.
 */
export async function verificarPR(
  projeto: Pick<ProjetoDoRepositorio, "raiz_git" | "hospedagem">,
  id: string,
  log: string,
  {
    limiteMs = PADROES_DA_ESPERA_DO_PR.limiteMs,
    intervaloMs = PADROES_DA_ESPERA_DO_PR.intervaloMs,
    carenciaMs = PADROES_DA_ESPERA_DO_PR.carenciaMs,
  }: OpcoesVerificacao = {},
): Promise<ProblemasDoPR> {
  const cli = CLIS[projeto.hospedagem];
  const inicio = Date.now();
  for (;;) {
    const { conflito, checks } = await cli.situacao(projeto.raiz_git, id);
    if (conflito === "sim") return { conflito: true, checksFalhos: [] };
    const andamento = checks.filter((c) => c.estado === "andamento").map((c) => c.nome);
    const decidido =
      conflito === "nao" && andamento.length === 0 && (checks.length > 0 || Date.now() - inicio >= carenciaMs);
    if (decidido) {
      const checksFalhos = checks
        .filter((c) => c.estado === "falho")
        .map(({ nome, url }) => ({ nome, ...comUrl(url) }));
      return { conflito: false, checksFalhos };
    }
    const espera =
      andamento.length > 0 && conflito === "nao"
        ? `os checks em andamento: ${andamento.join(", ")}`
        : "a plataforma ainda calcula o PR";
    if (Date.now() - inicio >= limiteMs) {
      throw new ErroExterno(
        `o PR ${id} não ficou decidido em ${String(Math.round(limiteMs / 60_000))} min, ainda espera ${espera}`,
        `acompanhe o PR na plataforma e ${DE_NOVO}`,
      );
    }
    anotar(log, `PR ${id}: espera ${espera}`);
    await esperar(intervaloMs);
  }
}
