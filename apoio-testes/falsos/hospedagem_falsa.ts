/** `gh` e `az` falsos para a frente do PATH (F5 §9), usados pelos testes de PR; o teste próprio confere o formato de cada CLI. */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { delimiter, join } from "node:path";
import { instalarProgramaFalsoEmNode } from "../../src/modulos/programa_falso_para_teste.ts";

/** Um comentário aberto no PR, no vocabulário da Fabriquinha; sem `arquivo`, é da conversa do PR. */
export interface ComentarioFalso {
  autor: string;
  texto: string;
  arquivo?: string;
  linha?: number;
  /** A resposta postada na thread, que a hospedagem falsa guarda. */
  resposta?: string;
  /** Como a thread foi resolvida (`fixed`, `wontFix`, `resolvida`); sem valor, segue aberta. */
  status?: string;
  resolvido?: boolean;
}

/** Um check do PR; `aoRepetir` é o que muda nele quando a sua execução é pedida de novo. */
interface CheckFalso {
  nome: string;
  estado: "aprovado" | "falho" | "andamento";
  url?: string;
  buildId?: number;
  cancelado?: boolean;
  aoRepetir?: Partial<CheckFalso>;
}

/** Um PR guardado pela hospedagem falsa, no vocabulário da Fabriquinha. */
export interface PRFalso {
  id: number;
  head: string;
  base: string;
  titulo: string;
  corpo: string;
  estado: "aberto" | "fechado" | "mergeado";
  /** A branch de origem vem de um fork. */
  fork?: boolean;
  /** O commit do merge, quando o merge foi feito pelo falso. */
  mergeSha?: string;
  /** Padrão: sem conflito. */
  conflito?: boolean | "calculando";
  /** Padrão: um check `ci` aprovado. */
  checks?: CheckFalso[];
  /** Padrão: nenhum comentário aberto. */
  comentarios?: ComentarioFalso[];
  itens?: number[];
}

/** Um item do Boards guardado pela hospedagem falsa, no vocabulário da Fabriquinha. */
interface ItemFalso {
  tipo: string;
  titulo: string;
  estado: string;
}

interface Estado {
  prs: PRFalso[];
  itens: Record<number, ItemFalso>;
  chamadas: { cli: string; args: string[]; cwd: string; token: string | null }[];
  /**
   * Comando (`pr create`, `repos pr list`…, e `run view <job>`, `devops invoke <recurso>`, `api graphql <cursor>` da
   * segunda página em diante, com o método HTTP ou a mutação `resolveReviewThread` quando só essa chamada falha)
   * → stderr com que ele falha.
   */
  falha: Record<string, string>;
  /** Comando → stdout que ele imprime no lugar do de verdade (no arquivo de `--out-file`, quando o comando o recebe). */
  saida: Record<string, string>;
  /** Comando → stdouts impressos um por chamada, antes de voltar à resposta de verdade. */
  saidasEmFila: Record<string, string[]>;
}

/** O PR guardado como cada CLI o mostra; `az repos pr update` recusa PR fechado e a API REST do gh, não, como o PR real. */
const SCRIPT = `import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
const cli = basename(process.argv[1]);
const args = process.argv.slice(2);
const arquivo = process.env.FALSO_HOSPEDAGEM;
const estado = JSON.parse(readFileSync(arquivo, "utf8"));
const salvar = () => {
  const temporario = arquivo + "." + process.pid;
  writeFileSync(temporario, JSON.stringify(estado));
  renameSync(temporario, arquivo);
};
estado.chamadas.push({ cli, args, cwd: process.cwd(), token: process.env.GH_TOKEN ?? null });
salvar();
const opcao = (nome) => args[args.indexOf(nome) + 1];
const campo = (nome) => args.find((a) => a.startsWith(nome + "="))?.slice(nome.length + 1);
const descricao = () => readFileSync(opcao("--description").slice(1), "utf8");
const comando =
  args.slice(0, cli === "gh" ? 2 : args.findIndex((a) => a.startsWith("--"))).join(" ") +
  (args.includes("--job") ? " " + opcao("--job") : "") +
  (args.includes("--resource") ? " " + opcao("--resource") : "");
const comandoDaPagina = campo("cursor") === undefined ? comando : comando + " " + campo("cursor");
const detalhe = args.includes("--http-method")
  ? opcao("--http-method")
  : args.some((a) => a.includes("resolveReviewThread")) ? "resolveReviewThread" : "";
const recusa = estado.falha[comandoDaPagina] ?? estado.falha[comando + " " + detalhe];
if (recusa !== undefined) {
  process.stderr.write(recusa);
  process.exit(1);
}
const saida = estado.saidasEmFila[comandoDaPagina]?.shift() ?? estado.saida[comandoDaPagina];
if (saida !== undefined) {
  salvar();
  if (args.includes("--out-file")) writeFileSync(opcao("--out-file"), saida);
  else process.stdout.write(saida);
  process.exit(0);
}
const gh = (p) => ({
  number: p.id,
  url: "https://github.com/org/loja/pull/" + p.id,
  state: { aberto: "OPEN", fechado: "CLOSED", mergeado: "MERGED" }[p.estado],
  body: p.corpo,
  baseRefName: p.base,
  isCrossRepository: p.fork === true,
});
const az = (p) => ({
  pullRequestId: p.id,
  status: { aberto: "active", fechado: "abandoned", mergeado: "completed" }[p.estado],
  description: p.corpo === "" ? null : p.corpo,
  targetRefName: "refs/heads/" + p.base,
  forkSource: p.fork ? { name: "refs/heads/" + p.head } : null,
  closedDate: p.estado === "aberto" ? null : "2026-10-11T13:00:00.1234567Z",
  lastMergeCommit: p.estado === "mergeado" ? { commitId: p.mergeSha ?? "abc" } : null,
  mergeStatus: { true: "conflicts", false: "succeeded", calculando: "queued" }[String(conflito(p))],
  url: "https://dev.azure.com/org/_apis/git/pullRequests/" + p.id,
  repository: { id: "loja-id", url: "https://dev.azure.com/org/loja/_apis/git/repositories/loja", webUrl: "https://dev.azure.com/org/loja/_git/loja", project: { name: "loja" } },
});
const azNaLista = (p) => {
  const { webUrl: _, project: __, id: ___, ...repository } = az(p).repository;
  return { ...az(p), repository };
};
const comentarios = (p) => p?.comentarios ?? [];
const threadsAz = (p) => ({
  value: comentarios(p).map((c, i) => ({
    id: i + 1,
    status: c.status ?? (c.resolvido ? "fixed" : "active"),
    threadContext: c.arquivo === undefined ? null : { filePath: "/" + c.arquivo, rightFileStart: { line: c.linha } },
    comments: [{ author: { displayName: c.autor }, content: c.texto, commentType: "text", isDeleted: false }],
  })),
});
const threadGh = (p) => (c, i) => ({
  id: "T" + (i + 1),
  isResolved: c.resolvido === true || c.status !== undefined,
  path: c.arquivo ?? "",
  line: c.linha ?? null,
  comments: { nodes: [{ author: { login: c.autor }, body: c.texto, url: "https://github.com/org/loja/pull/" + p.id + "#discussion_r" + (i + 1) }] },
});
const threadsGh = (p, consulta, cursor) => {
  const todas = comentarios(p).map(threadGh(p));
  const inicio = Number(cursor ?? 0);
  const fim = inicio + Number(/reviewThreads\\(first:(\\d+)/.exec(consulta)[1]);
  const pageInfo = { hasNextPage: fim < todas.length, endCursor: String(fim) };
  return { data: { repository: { pullRequest: { reviewThreads: { pageInfo, nodes: todas.slice(inicio, fim) } } } } };
};
const comentarioDaThreadGh = (id) => estado.prs.map(comentarios).find((lista) => lista.length >= Number(id.slice(1)))[Number(id.slice(1)) - 1];
const conflito = (p) => p.conflito ?? false;
const checks = (p) => p.checks ?? [{ nome: "ci", estado: "aprovado" }];
const rollup = (p) =>
  checks(p).map((c) =>
    c.nome.includes("/")
      ? { __typename: "StatusContext", context: c.nome, state: { aprovado: "SUCCESS", falho: "FAILURE", andamento: "PENDING" }[c.estado], targetUrl: c.url ?? "https://ci.exemplo.com/" + c.nome }
      : {
          __typename: "CheckRun",
          name: c.nome,
          status: c.estado === "andamento" ? "IN_PROGRESS" : "COMPLETED",
          conclusion: { aprovado: "SUCCESS", falho: c.cancelado ? "CANCELLED" : "FAILURE", andamento: "" }[c.estado],
          detailsUrl: c.url ?? "https://ci.exemplo.com/" + c.nome,
        },
  );
const politicas = (p) => [
  { status: "rejected", configuration: { type: { displayName: "Minimum number of reviewers" }, settings: {} } },
  { status: "notApplicable", configuration: { type: { displayName: "Build" }, settings: { displayName: "so-na-main" } } },
  ...checks(p).map((c) => ({
    status: { aprovado: "approved", falho: "rejected", andamento: "running" }[c.estado],
    configuration: { type: { displayName: "Build" }, settings: { displayName: c.nome } },
    context: c.buildId === undefined ? null : { buildId: c.buildId },
    evaluationId: "avaliacao-" + c.nome,
  })),
];
const repetir = (check) => Object.assign(check, check.aoRepetir);
const pr = (id) => estado.prs.find((p) => p.id === Number(id));
/** Quando o PR mergeado foi mergeado, como o gh o mostra. */
const MERGE = "2026-10-11T13:00:00Z";
const novo = (head, base, titulo, corpo) => {
  const p = { id: estado.prs.length + 1, head, base, titulo, corpo, estado: "aberto" };
  estado.prs.push(p);
  return p;
};
const editar = (p, titulo, corpo) => {
  if (cli === "az" && p.estado === "fechado") {
    process.stderr.write("o PR está fechado");
    process.exit(1);
  }
  Object.assign(p, { titulo, corpo });
};
const integrar = (p) => {
  if (p.estado !== "aberto") {
    process.stderr.write("o PR não está aberto");
    process.exit(1);
  }
  const git = (cwd, ...a) => execFileSync("git", ["-c", "user.name=Hospedagem", "-c", "user.email=h@exemplo.com", ...a], { cwd, stdio: "pipe" }).toString().trim();
  const origem = git(process.cwd(), "remote", "get-url", "origin");
  const tmp = mkdtempSync(join(tmpdir(), "hospedagem-merge-"));
  try {
    git(tmp, "clone", "-q", "--no-local", origem, "c");
    const c = join(tmp, "c");
    git(c, "checkout", "-q", p.base);
    git(c, "merge", "-q", "--no-ff", "-m", "Merge PR " + p.id, "origin/" + p.head);
    git(c, "push", "-q", "origin", p.base);
    p.mergeSha = git(c, "rev-parse", "HEAD");
    p.estado = "mergeado";
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
};
let resposta;
switch (comando) {
  case "pr list":
    resposta = JSON.stringify(estado.prs.filter((p) => p.head === opcao("--head")).map(gh));
    break;
  case "pr create":
    resposta = gh(novo(opcao("--head"), opcao("--base"), opcao("--title"), readFileSync(opcao("--body-file"), "utf8"))).url;
    break;
  case "api repos/{owner}/{repo}/pulls/" + args[1].split("/").at(-1):
    if (opcao("--method") !== "PATCH") {
      process.stderr.write("chamada desconhecida: " + args.join(" "));
      process.exit(2);
    }
    editar(pr(args[1].split("/").at(-1)), opcao("-f").slice("title=".length), readFileSync(opcao("-F").slice("body=@".length), "utf8"));
    resposta = "";
    break;
  case "pr view":
    resposta = JSON.stringify({
      state: gh(pr(args[2])).state,
      url: gh(pr(args[2])).url,
      mergedAt: pr(args[2]).estado === "mergeado" ? MERGE : null,
      mergeCommit: pr(args[2]).estado === "mergeado" ? { oid: pr(args[2]).mergeSha ?? "abc" } : null,
      mergeable: { true: "CONFLICTING", false: "MERGEABLE", calculando: "UNKNOWN" }[String(conflito(pr(args[2])))],
      statusCheckRollup: rollup(pr(args[2])),
    });
    break;
  case "api graphql": {
    const consulta = campo("query");
    if (consulta.includes("addPullRequestReviewThreadReply")) {
      comentarioDaThreadGh(campo("thread")).resposta = readFileSync(campo("texto").slice(1), "utf8");
      resposta = "{}";
    } else if (consulta.includes("resolveReviewThread")) {
      comentarioDaThreadGh(campo("thread")).status = "resolvida";
      resposta = "{}";
    } else resposta = JSON.stringify(threadsGh(pr(campo("numero")), consulta, campo("cursor")));
    break;
  }
  case "pr merge":
    integrar(pr(args[2]));
    resposta = "";
    break;
  case "pr reopen":
    pr(args[2]).estado = "aberto";
    resposta = "";
    break;
  case "boards work-item show": {
    const id = Number(opcao("--id"));
    const item = estado.itens[id];
    if (item === undefined) {
      process.stderr.write("TF401232: Work item " + id + " does not exist, or you do not have permissions to read it.");
      process.exit(1);
    }
    resposta = JSON.stringify({
      fields: { "System.WorkItemType": item.tipo, "System.Title": item.titulo, "System.State": item.estado },
      id,
      relations: null,
      rev: 1,
      url: "https://dev.azure.com/org/loja/_apis/wit/workItems/" + id,
    });
    break;
  }
  case "repos pr work-item list":
    resposta = JSON.stringify((pr(opcao("--id")).itens ?? []).map((id) => ({ id })));
    break;
  case "repos pr work-item add": {
    const alvo = pr(opcao("--id"));
    const aposOsItens = args.slice(args.indexOf("--work-items") + 1);
    const proximaOpcao = aposOsItens.findIndex((a) => a.startsWith("--"));
    const novos = aposOsItens.slice(0, proximaOpcao === -1 ? aposOsItens.length : proximaOpcao).map(Number);
    alvo.itens = [...(alvo.itens ?? []), ...novos];
    resposta = JSON.stringify(alvo.itens.map((id) => ({ id })));
    break;
  }
  case "repos pr list":
    resposta = JSON.stringify(estado.prs.filter((p) => p.head === opcao("--source-branch")).map(azNaLista));
    break;
  case "repos pr create":
    resposta = JSON.stringify(
      az(novo(opcao("--source-branch"), opcao("--target-branch"), opcao("--title"), descricao())),
    );
    break;
  case "repos pr show":
    resposta = JSON.stringify(az(pr(opcao("--id"))));
    break;
  case "devops invoke pullRequestThreads":
    if (opcao("--http-method") === "PATCH") {
      comentarios(pr(campo("pullRequestId")))[Number(campo("threadId")) - 1].status = JSON.parse(readFileSync(opcao("--in-file"), "utf8")).status;
      resposta = "{}";
    } else resposta = JSON.stringify(threadsAz(pr(campo("pullRequestId"))));
    break;
  case "devops invoke pullRequestThreadComments":
    comentarios(pr(campo("pullRequestId")))[Number(campo("threadId")) - 1].resposta = JSON.parse(readFileSync(opcao("--in-file"), "utf8")).content;
    resposta = "{}";
    break;
  case "repos pr policy list":
    resposta = JSON.stringify(politicas(pr(opcao("--id"))));
    break;
  case "repos pr policy queue":
    repetir(checks(pr(opcao("--id"))).find((c) => "avaliacao-" + c.nome === opcao("--evaluation-id")));
    resposta = "{}";
    break;
  case "pipelines build show": {
    const build = estado.prs.flatMap(checks).find((c) => c.buildId === Number(opcao("--id")));
    resposta = JSON.stringify({ id: build.buildId, result: build.cancelado ? "canceled" : "failed" });
    break;
  }
  case "devops invoke timeline":
    resposta = JSON.stringify({ records: [] });
    break;
  case "run rerun":
  case "run rerun " + opcao("--job"): {
    const pedido = args.includes("--job") ? "/job/" + opcao("--job") + "/" : "/runs/" + args[2] + "/job/";
    const pedidos = (c) => c.estado === "falho" && (c.url + "/").includes(pedido);
    estado.prs.flatMap(checks).filter(pedidos).forEach(repetir);
    resposta = "";
    break;
  }
  case "repos pr update":
    if (opcao("--status") === "active") pr(opcao("--id")).estado = "aberto";
    else if (opcao("--status") === "completed") integrar(pr(opcao("--id")));
    else editar(pr(opcao("--id")), opcao("--title"), descricao());
    resposta = JSON.stringify(az(pr(opcao("--id"))));
    break;
  default:
    process.stderr.write("comando desconhecido: " + comando);
    process.exit(2);
}
salvar();
console.log(resposta);
`;

/** Instala `gh` e `az` falsos em `<dir>/bin`, na frente do PATH, com o estado em `<dir>/hospedagem.json`. */
export function hospedagemFalsa(dir: string) {
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  for (const cli of ["gh", "az"]) instalarProgramaFalsoEmNode(bin, cli, SCRIPT);
  const arquivo = join(dir, "hospedagem.json");
  const ler = (): Estado => JSON.parse(readFileSync(arquivo, "utf8")) as Estado;
  const gravar = (estado: Estado) => {
    writeFileSync(arquivo, JSON.stringify(estado));
  };
  if (!process.env.PATH?.startsWith(bin)) process.env.PATH = `${bin}${delimiter}${String(process.env.PATH)}`;
  return {
    /** Esvazia a hospedagem e passa a usá-la: o arquivo de estado vem pelo ambiente, que o CLI herda. */
    zerar() {
      process.env.FALSO_HOSPEDAGEM = arquivo;
      gravar({ prs: [], itens: {}, chamadas: [], falha: {}, saida: {}, saidasEmFila: {} });
    },
    prs: () => ler().prs,
    chamadas: () => ler().chamadas,
    /** Acrescenta um PR, como se alguém o tivesse aberto na plataforma. */
    abrirPr(pr: Omit<PRFalso, "id">) {
      const estado = ler();
      estado.prs.push({ ...pr, id: estado.prs.length + 1 });
      gravar(estado);
    },
    /** Cria o item `numero` no Boards, ou o substitui. */
    semearItem(numero: number, item: ItemFalso) {
      const estado = ler();
      estado.itens[numero] = item;
      gravar(estado);
    },
    mudar(id: number, mudanca: Partial<PRFalso>) {
      const estado = ler();
      Object.assign(estado.prs[id - 1] ?? {}, mudanca);
      gravar(estado);
    },
    /** Fecha o PR sem merge, como se alguém o tivesse fechado na plataforma. */
    fecharPr(id: number) {
      const estado = ler();
      Object.assign(estado.prs[id - 1] ?? {}, { estado: "fechado" });
      gravar(estado);
    },
    falhar(comando: string, stderr: string) {
      const estado = ler();
      estado.falha[comando] = stderr;
      gravar(estado);
    },
    voltarAAceitarTudo() {
      gravar({ ...ler(), falha: {} });
    },
    responder(comando: string, stdout: string) {
      const estado = ler();
      estado.saida[comando] = stdout;
      gravar(estado);
    },
    responderNasPrimeirasChamadas(comando: string, ...stdouts: string[]) {
      const estado = ler();
      estado.saidasEmFila[comando] = stdouts;
      gravar(estado);
    },
  };
}
