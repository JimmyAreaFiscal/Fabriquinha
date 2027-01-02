/**
 * PR das rodadas e da demanda (F5 §5): conferência de PR criado fora da Fabriquinha (§5.0), publicação (§5.1) e
 * leitura do estado (§5.2) pela plataforma que a coordenação injeta, no ambiente do serviço, que é o autenticado.
 */
import { setTimeout as esperar } from "node:timers/promises";
import { ErroDeRegra, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { type Relogio, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { anotar } from "../../../../shared/infra/registro.ts";
import { exigirGit, naFilaDoProjeto, type ProjetoDoRepositorio } from "../../git/publico.ts";

/** Um PR da branch da demanda, como a plataforma o lista. */
interface PRNaPlataforma {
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
  comentariosAbertos: readonly ComentarioAberto[];
}

/** Um comentário que o revisor deixou aberto no PR, com o arquivo e a linha quando é de uma linha do código. */
interface ComentarioAberto {
  id: string;
  autor: string;
  texto: string;
  arquivo?: string;
  linha?: number;
  url: string;
}

type ChecksFalhos = readonly { nome: string; url?: string }[];

type CausaDoCheckFalho =
  { tipo: "defeito" } | { tipo: "cancelado" } | { tipo: "servico_externo"; servico: string; mensagem: string };

/** O conflito do PR com a base e os checks de CI, como a plataforma os informa agora (F5 §5.1, passo 4). */
interface SituacaoDoPR {
  conflito: "sim" | "nao" | "calculando";
  checks: { nome: string; estado: "aprovado" | "falho" | "andamento"; url?: string }[];
}

/** O estado do PR lido na plataforma (F5 §5.2). */
export interface LeituraDoPR {
  estado: PRNaPlataforma["estado"];
  url: string;
  /** Só no PR mergeado, quando a plataforma informa. */
  mergeadoEm?: string;
  /** Só no PR mergeado, quando a plataforma informa: o commit do merge na base. */
  mergeSha?: string;
  lidoEm: string;
}

/** O que a operação pede à plataforma do projeto; o adapter que satisfaz isto chega injetado. */
interface PlataformaDoPR {
  listar(repo: string, branch: string): Promise<PRNaPlataforma[]>;
  criar(
    repo: string,
    base: string,
    branch: string,
    titulo: string,
    corpo: string,
  ): Promise<{ id: string; url: string }>;
  atualizar(repo: string, pr: PRNaPlataforma, titulo: string, corpo: string): Promise<{ id: string; url: string }>;
  reabrir(repo: string, id: string): Promise<void>;
  ler(repo: string, id: string): Promise<Omit<LeituraDoPR, "lidoEm">>;
  integrar(repo: string, id: string): Promise<void>;
  situacao(repo: string, id: string): Promise<SituacaoDoPR>;
  comentariosAbertos(repo: string, id: string): Promise<ComentarioAberto[]>;
  logDoCheckFalho(repo: string, id: string, check: ChecksFalhos[number]): Promise<string>;
  causaDoCheckFalho(repo: string, id: string, check: ChecksFalhos[number]): Promise<CausaDoCheckFalho>;
  repetirChecks(repo: string, id: string, checks: ChecksFalhos): Promise<ChecksFalhos>;
  vincularItens?(repo: string, id: string, numeros: readonly number[]): Promise<void>;
}

/** O ticket falha, e a próxima execução tenta de novo; o gate do PR lê de novo. */
const DE_NOVO = "execute o ticket de novo";

/** O log do check falho não baixou: o ticket corretivo nasce só com o link. */
const BAIXAR_DE_NOVO = "baixe o log do check pela plataforma";

const comUrl = (url: string | undefined) => (url ? { url } : {});

/** A origem e o destino do PR; `publicarBase` empurra também a base, que pode nunca ter ido ao remoto (branch da demanda). */
interface AlvoDoPR {
  branch: string;
  base: string;
  publicarBase: boolean;
}

/**
 * F5 §5.0 e §5.1: publica o PR de `alvo.branch` para `alvo.base` com `titulo` e `corpo` (já condensado ao limite da
 * plataforma) e devolve o número, a URL, a branch e o commit publicado.
 *
 * 1. Conferência: lista os PRs da branch, sem os `anteriores` (os PRs finais integrados de encerramentos anteriores da
 *    demanda, de que a branch recriada da base não descende). É da Fabriquinha o PR que é um dos `conhecidos` (os ids das evidências
 *    `pr_aberto`, em ordem) ou o adotável: traz a `marca` deste ticket, vai para a base, sai deste repositório, não de
 *    um fork, e não foi mergeado. Qualquer outro foi criado fora: aberto ou mergeado, a publicação falha antes do push;
 *    fechado sem merge, não barra, que é o que a mensagem pede ao Auditor.
 * 2. Na fila git do projeto, `conferirCommits(head)` recusa com ErroDeRegra o commit que não deve subir; depois, o push
 *    (da base também, com `publicarBase`).
 * 3. Atualiza o PR conhecido mais recente ou, sem ele, o adotável, reabrindo-o antes se estiver fechado; sem nenhum,
 *    cria. O PR conhecido já mergeado fica como está.
 * 4. Com `itens`, vincula ao PR, novo ou atualizado, esses itens do Boards. A falha do vínculo propaga, e a próxima
 *    execução reencontra o PR e o vincula.
 *
 * Retomada: se o PR saiu, mas o registro de `pr_aberto` falhou, o PR fica fora dos conhecidos. A marca o identifica na
 * próxima execução do mesmo ticket, que o adota em vez de barrar o encerramento para sempre.
 * ponytail: a marca é forjável por um agente que já furou as duas primeiras camadas do F5 §5.0; base e repositório de
 * origem conferidos, o PR adotado é o que a Fabriquinha criaria, e o título e o corpo são trocados inteiros.
 */
export async function publicarPRDe(
  plataforma: PlataformaDoPR,
  raiz: string,
  projeto: Pick<ProjetoDoRepositorio, "nome" | "raiz_git">,
  alvo: AlvoDoPR,
  pr: {
    titulo: string;
    corpo: string;
    conhecidos: readonly string[];
    marca: string;
    anteriores?: readonly string[];
    itens?: readonly number[];
  },
  conferirCommits: (head: string) => void | Promise<void>,
): Promise<{ id: string; url: string; branch: string; head: string }> {
  const repo = projeto.raiz_git;
  const { branch, base } = alvo;

  const existentes = (await plataforma.listar(repo, branch)).filter((p) => !pr.anteriores?.includes(p.id));
  const adotavel = (p: PRNaPlataforma) =>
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
  if (existente?.estado === "fechado") await plataforma.reabrir(repo, existente.id);
  const publicado = await publicarTituloECorpo(plataforma, repo, alvo, pr, existente);
  if (pr.itens?.length) await plataforma.vincularItens?.(repo, publicado.id, pr.itens);
  return { ...publicado, branch, head };
}

/** Cria o PR ou atualiza o `existente`; o já mergeado volta intacto, porque o Azure DevOps recusa editar PR encerrado. */
async function publicarTituloECorpo(
  plataforma: PlataformaDoPR,
  repo: string,
  { base, branch }: AlvoDoPR,
  { titulo, corpo }: { titulo: string; corpo: string },
  existente: PRNaPlataforma | undefined,
): Promise<{ id: string; url: string }> {
  if (existente === undefined) return plataforma.criar(repo, base, branch, titulo, corpo);
  if (existente.estado === "mergeado") return { id: existente.id, url: existente.url };
  return plataforma.atualizar(repo, existente, titulo, corpo);
}

/** O estado do PR `id`, lido agora na plataforma. */
export async function lerPR(
  plataforma: PlataformaDoPR,
  projeto: Pick<ProjetoDoRepositorio, "raiz_git">,
  id: string,
  relogio: Relogio = relogioDoSistema,
): Promise<LeituraDoPR> {
  const leitura = await plataforma.ler(projeto.raiz_git, id);
  return { ...leitura, lidoEm: relogio.agora() };
}

const PADROES_DA_CONFIRMACAO_DO_MERGE = { limiteMs: 60_000, intervaloMs: 2_000 };

/**
 * Integra o PR `id` na base com merge commit pela plataforma e devolve o SHA do merge, confirmado pela releitura: a
 * plataforma pode demorar a mostrar o merge ou o SHA, então relê a cada `intervaloMs` até `limiteMs`. O pedido de
 * merge é um só, e o PR já mergeado não é integrado de novo. Falha da plataforma, ou merge não confirmado no limite,
 * lança ErroExterno.
 */
export async function integrarPR(
  plataforma: PlataformaDoPR,
  projeto: Pick<ProjetoDoRepositorio, "raiz_git">,
  id: string,
  {
    limiteMs = PADROES_DA_CONFIRMACAO_DO_MERGE.limiteMs,
    intervaloMs = PADROES_DA_CONFIRMACAO_DO_MERGE.intervaloMs,
  }: Pick<OpcoesVerificacao, "limiteMs" | "intervaloMs"> = {},
): Promise<string> {
  let leitura = await plataforma.ler(projeto.raiz_git, id);
  if (leitura.estado !== "mergeado") {
    await plataforma.integrar(projeto.raiz_git, id);
    leitura = await plataforma.ler(projeto.raiz_git, id);
  }
  const inicio = Date.now();
  while (leitura.estado !== "mergeado" || !leitura.mergeSha) {
    if (Date.now() - inicio >= limiteMs) {
      throw new ErroExterno(
        `a hospedagem não confirmou o merge do PR ${id}`,
        "confira o PR na plataforma e tente de novo",
      );
    }
    await esperar(intervaloMs);
    leitura = await plataforma.ler(projeto.raiz_git, id);
  }
  return leitura.mergeSha;
}

/**
 * O log dos passos que falharam do check `check` do PR `idDoPR`. Lança ErroExterno quando a plataforma falha ou o log
 * vem vazio, o que acontece enquanto ela ainda não o disponibilizou.
 */
export async function lerLogDoCheckFalho(
  plataforma: PlataformaDoPR,
  projeto: Pick<ProjetoDoRepositorio, "raiz_git">,
  idDoPR: string,
  check: ChecksFalhos[number],
): Promise<string> {
  const log = await plataforma.logDoCheckFalho(projeto.raiz_git, idDoPR, check);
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
 * ponytail: leitura a cada 10 s (uma consulta barata) e 1 min de carência: a CI registra o primeiro check em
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
  /** Só o PR final lê os comentários abertos; sem isto a lista volta vazia. */
  lerComentariosAbertos?: boolean;
  /** As URLs de checks que já viraram problema: o mesmo resultado, visto de novo, é repetido. */
  urlsJaRegistradas?: readonly string[];
}

/** Pede de novo os checks falhos, se nenhum for defeito ainda não registrado, e devolve os repetidos. */
async function repetirSeNaoHouverDefeitoNovo(
  plataforma: PlataformaDoPR,
  repo: string,
  id: string,
  checksFalhos: ChecksFalhos,
  urlsJaRegistradas: readonly string[],
): Promise<ChecksFalhos> {
  for (const check of checksFalhos) {
    if (check.url !== undefined && urlsJaRegistradas.includes(check.url)) continue;
    if ((await plataforma.causaDoCheckFalho(repo, id, check)).tipo === "defeito") return [];
  }
  return plataforma.repetirChecks(repo, id, checksFalhos);
}

/** Lança ErroDeRegra quando todos os `falhos` já foram repetidos e seguem cancelados ou com o serviço externo fora. */
async function recusarSegundaFalhaSemDefeito(
  plataforma: PlataformaDoPR,
  repo: string,
  id: string,
  falhos: ChecksFalhos,
  repetidos: ChecksFalhos,
): Promise<void> {
  if (!falhos.every((falho) => repetidos.some((repetido) => repetido.nome === falho.nome))) return;
  const motivos: string[] = [];
  for (const check of falhos) {
    const causa = await plataforma.causaDoCheckFalho(repo, id, check);
    if (causa.tipo === "defeito") return;
    const url = String(check.url);
    motivos.push(
      causa.tipo === "cancelado"
        ? `a build do check ${check.nome} foi cancelada duas vezes: ${url}`
        : `${causa.servico} falhou duas vezes no check ${check.nome}: ${causa.mensagem} (${url})`,
    );
  }
  throw new ErroDeRegra(motivos.join("; "), "corrija a causa e reabra o ticket");
}

/**
 * F5 §5.1, passo 4: espera a plataforma decidir o conflito do PR com a base e os checks de CI, até `limiteMs`, e
 * devolve os problemas. Conflito volta na hora. Sem conflito, a leitura só vale sem check em andamento e com algum
 * check: a lista vazia é a CI que ainda não registrou, e só passada a `carenciaMs` vale como PR sem CI. Cada espera vai
 * para o `log`; passado o limite, lança ErroExterno com o que ainda espera.
 *
 * Checks falhos só por cancelamento, serviço externo ou build já registrada são repetidos uma vez, com o prazo
 * renovado; até a build nova aparecer, o resultado antigo conta como andamento. A segunda falha por cancelamento ou
 * serviço externo lança ErroDeRegra.
 */
export async function verificarPR(
  plataforma: PlataformaDoPR,
  projeto: Pick<ProjetoDoRepositorio, "raiz_git">,
  id: string,
  log: string,
  {
    limiteMs = PADROES_DA_ESPERA_DO_PR.limiteMs,
    intervaloMs = PADROES_DA_ESPERA_DO_PR.intervaloMs,
    carenciaMs = PADROES_DA_ESPERA_DO_PR.carenciaMs,
    lerComentariosAbertos = false,
    urlsJaRegistradas = [],
  }: OpcoesVerificacao = {},
): Promise<ProblemasDoPR> {
  let inicio = Date.now();
  let repetidos: ChecksFalhos | undefined;
  for (;;) {
    const { conflito, checks } = await plataforma.situacao(projeto.raiz_git, id);
    if (conflito === "sim") return { conflito: true, checksFalhos: [], comentariosAbertos: [] };
    const urlsRepetidas = new Set(repetidos?.map((c) => c.url));
    const andamento = checks
      .filter((c) => c.estado === "andamento" || (c.estado === "falho" && urlsRepetidas.has(c.url)))
      .map((c) => c.nome);
    const decidido =
      conflito === "nao" && andamento.length === 0 && (checks.length > 0 || Date.now() - inicio >= carenciaMs);
    if (decidido) {
      const checksFalhos = checks
        .filter((c) => c.estado === "falho")
        .map(({ nome, url }) => ({ nome, ...comUrl(url) }));
      if (checksFalhos.length > 0 && repetidos !== undefined) {
        await recusarSegundaFalhaSemDefeito(plataforma, projeto.raiz_git, id, checksFalhos, repetidos);
      } else if (checksFalhos.length > 0) {
        const repo = projeto.raiz_git;
        repetidos = await repetirSeNaoHouverDefeitoNovo(plataforma, repo, id, checksFalhos, urlsJaRegistradas);
        if (repetidos.length > 0) {
          anotar(log, `PR ${id}: repete a build dos checks ${repetidos.map((c) => c.nome).join(", ")}`);
          inicio = Date.now();
          await esperar(intervaloMs);
          continue;
        }
      }
      const comentariosAbertos = lerComentariosAbertos ? await plataforma.comentariosAbertos(projeto.raiz_git, id) : [];
      return { conflito: false, checksFalhos, comentariosAbertos };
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
