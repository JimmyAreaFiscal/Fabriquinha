/**
 * O único lugar da Fabriquinha que chama o `sbx` (fitness `sem-docker`): cria, lista e elimina as microVMs que servem de
 * Ambiente. Toda vaga se chama `<instância>-slot-<n>`, nasce com limite de memória e de CPU, e só as desse prefixo são
 * listadas: os sandboxes do usuário e os de outra Fabriquinha na mesma máquina nunca aparecem aqui.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { pipeline } from "node:stream/promises";
import { join, posix } from "node:path";
import { z } from "zod";
import type { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import { ErroDeRegra, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import {
  type InstalacaoDoHarness,
  PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA,
} from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { executar } from "../../../../shared/infra/processo.ts";
import { LIMITE_COMANDO_MS } from "../../../../shared/nucleo/primitivos.ts";
import { garantirKitDaImagemBase, garantirKitDaVaga } from "./kit_da_vaga.ts";
import { garantirKitDeDependencias, type ProjetoComDependencias } from "./kit_de_dependencias.ts";
import { pastasDoAmbiente } from "./pastas_do_ambiente.ts";

/** Cada comando do sbx, menos o create, que constrói o Kit, baixa imagem e leva o limite dos comandos configurados. */
const LIMITE_DO_SBX_MS = 2 * 60_000;
/** O que o `sbx create` relata quando não alcança o registro de imagens: cota estourada ou rede. */
const RELATO_DE_REGISTRO_INACESSIVEL = /toomanyrequests|fetch manifest|failed to resolve source metadata/i;
/** O fim do relato do sbx, onde está a causa: o `motivo` da falha corta em 2.000 caracteres e perderia a orientação. */
const CARACTERES_DO_RELATO_DO_SBX = 1500;
/** A medição do uso, que a tela de Configuração espera: a vaga travada só deixa o medido de fora, sem segurar a tela. */
const LIMITE_DA_MEDICAO_MS = 10_000;
/** Os núcleos, duas amostras da CPU com 1 s entre elas e a memória, lidos do `/proc` de dentro da vaga. */
const ROTEIRO_QUE_LE_O_USO_NO_PROC =
  "nproc && head -n 1 /proc/stat && sleep 1 && head -n 1 /proc/stat && grep -E '^Mem(Total|Available):' /proc/meminfo";
const ESPERA_O_DOCKER_DA_VAGA = "for tentativa in $(seq 30); do docker info >/dev/null 2>&1 && break; sleep 1; done";
/** O volume do Docker interno passa de uma demanda do slot para a outra: ficam as imagens e o cache de build. */
const ROTEIRO_QUE_LIMPA_O_DOCKER_DA_VAGA = [
  ESPERA_O_DOCKER_DA_VAGA,
  "set -e",
  "ids=$(docker ps -aq)",
  'if [ -n "$ids" ]; then docker rm --force $ids; fi',
  "docker volume prune --all --force",
  "docker network prune --force",
].join("\n");
/**
 * A imagem de `FROM` usada só em build fica no cache sem tag, e o build da demanda seguinte perguntaria a tag ao
 * registro. O dockerd que a baixou a marca pelo digest sem consultar o registro, o que o de uma vaga nova não faz.
 */
const ROTEIRO_QUE_MARCA_AS_IMAGENS_DE_FROM = [
  ESPERA_O_DOCKER_DA_VAGA,
  "docker buildx du --verbose |",
  String.raw`sed -n 's|^Description:[[:space:]]*pulled from \(.*:[^/@]*\)@\(sha256:[0-9a-f]*\)$|\1 \2|p' |`,
  "while read -r imagem digest; do",
  '  docker image inspect "$imagem" >/dev/null 2>&1 || echo "FROM $imagem@$digest" | docker build --quiet --tag "$imagem" - >/dev/null || true',
  "done",
].join("\n");

/** Onde, em relação ao `HOME` da vaga, mora a cópia do pi do Auditor. */
export const DIR_DO_PI_NO_HOME = ".pi/agent";
/** O token do GitHub, que sai das cópias para a vaga e do `.env` do projeto que a vaga recebe. */
export const PADRAO_DE_TOKEN_DO_GITHUB = "gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{22,}";

/** A pasta do Kit de dependências, nomeada pelo hash do que há nela. */
type ImagemDoAmbiente = string;

type Limites = Pick<ConfiguracaoDoAmbiente, "memoria_maxima_mb" | "cpus" | "destinos_de_rede">;

/**
 * O que a vaga enxerga do host, e nada além disto: nunca a raiz da Fabriquinha inteira, que tem o banco, nem a pasta
 * inteira de `sessoes` ou de `execucoes`, que têm as dos outros Espaços. Cada vaga monta só as pastas próprias
 * (`pastasDoAmbiente`), nos caminhos `<raiz>/sessoes` e `<raiz>/execucoes`.
 */
export interface Montagens {
  /**
   * A pasta das worktrees do projeto (`R/worktrees/<projeto>`), em leitura e escrita. A worktree do Espaço não é montada
   * sozinha: o git da vaga a cria, e uma pasta que já existe o core entende como worktree pronta; montada, a pasta
   * existiria desde a criação da vaga e não se removeria com a worktree.
   */
  pastaDasWorktreesDoProjeto: string;
  /** O clone do usuário: só o `.git` entra, em leitura; escrita só em `objects`, `refs`, `logs` e na pasta das entradas de worktree da Fabriquinha. */
  raiz_git: string;
  /** A raiz da Fabriquinha (R): a vaga monta só as pastas próprias de sessão e de execução, em leitura e escrita. */
  raiz: string;
  /** O `pacote-pi`, só em leitura. */
  pacote: string;
  /** A instalação do harness no host: a raiz, montada em leitura, e o executável para onde o comando da vaga aponta. */
  harness: InstalacaoDoHarness;
}

/**
 * O que a vaga recebe por cópia (nunca por montagem): a configuração do pi do Auditor, de `~/.claude` e de `~/.codex`,
 * na criação; as credenciais deles, enxutas, chegam depois por `gravarCredencial`.
 */
export interface Copias {
  /** O `PI_CODING_AGENT_DIR` do Auditor (`settings.json`, `trust.json`...): a configuração vira o `~/.pi/agent` da vaga. */
  dir_do_pi: string;
  /** O home do usuário: o `.claude` e o `.codex` dele, se existem, vão para o home da vaga. */
  home_do_usuario: string;
}

/** CPU e memória de um Ambiente: `cpus` em núcleos (1,5 é um núcleo e meio), como os limites da Configuração do Ambiente. */
export interface Recursos {
  cpus: number;
  memoria_mb: number;
}

interface SandboxDoAmbiente {
  /** O nome da vaga no sbx (`<instância>-slot-<n>`). */
  nome_da_vaga: string;
}

/** Uma vaga da Fabriquinha como o `sbx ls` a lista. */
interface SandboxListado extends SandboxDoAmbiente {
  /** `false` para a que parou. */
  rodando: boolean;
}

/** A vaga que `criar` devolve. */
interface SandboxCriadoNoSlot extends SandboxDoAmbiente {
  /** O id do Ambiente, novo a cada criação, mesmo com o nome repetido. */
  id: string;
  slot: number;
}

const SandboxesDoSbx = z.array(z.object({ name: z.string(), status: z.string() }));

function lerSandboxesDoSbx(saida: string): z.infer<typeof SandboxesDoSbx> {
  try {
    return SandboxesDoSbx.parse(JSON.parse(saida));
  } catch (erro) {
    throw new ErroDeRegra(`o sbx ls --json respondeu o que não se lê: ${String(erro)}`, "confira a versão do sbx");
  }
}

/** A CPU usada entre as duas amostras do `/proc/stat` (em núcleos) e a memória que já não está disponível. */
function usoLidoDoProc(saida: string): Recursos {
  const linhas = saida.split("\n");
  const [antes, depois] = linhas
    .filter((linha) => linha.startsWith("cpu "))
    .map((linha) => {
      const tempos = linha.trim().split(/\s+/).slice(1, 9).map(Number);
      return { total: tempos.reduce((soma, tempo) => soma + tempo, 0), ocioso: Number(tempos[3]) + Number(tempos[4]) };
    });
  const emKb = (nome: string) => Number(new RegExp(`^${nome}:\\s+(\\d+) kB$`, "m").exec(saida)?.[1]);
  const intervalo = Number(depois?.total) - Number(antes?.total);
  const ocupada = 1 - (Number(depois?.ocioso) - Number(antes?.ocioso)) / intervalo;
  const cpus = Math.max(0, Number(linhas[0]) * ocupada);
  const memoria_mb = (emKb("MemTotal") - emKb("MemAvailable")) / 1024;
  if (!Number.isFinite(cpus) || !Number.isFinite(memoria_mb))
    throw new ErroDeRegra(`o /proc da vaga respondeu o que não se lê: ${saida}`, "confira a vaga com sbx ls");
  return { cpus, memoria_mb };
}

async function rodarSbx(args: string[], limiteMs: number, entrada?: string): Promise<string> {
  const resultado = await executar("sbx", args, { limiteMs, entrada });
  if (resultado.codigo === 0) return resultado.saida.trim();
  const relato = resultado.limiteEstourado ? `passou do limite de ${String(limiteMs)} ms` : resultado.erro.trim();
  const falha = `sbx ${String(args.find((argumento) => !argumento.startsWith("-")))} falhou: ${relato.slice(-CARACTERES_DO_RELATO_DO_SBX)}`;
  if (RELATO_DE_REGISTRO_INACESSIVEL.test(relato))
    throw new ErroExterno(
      falha,
      "o registro de imagens recusou ou não respondeu: espere a cota ou a rede voltar, sem refazer o login",
    );
  throw new ErroDeRegra(falha, "confira se o sbx está instalado e se o login foi feito (sbx login)");
}

async function listarSandboxesDoSbx(limiteMs: number): Promise<z.infer<typeof SandboxesDoSbx>> {
  return lerSandboxesDoSbx(await rodarSbx(["ls", "--json"], limiteMs));
}

/** A vaga existe e está rodando? O sbx que não responde lança, porque não diz nada da vaga. */
export async function sandboxEstaRodando(nomeDaVaga: string, limiteMs: number): Promise<boolean> {
  const listados = await listarSandboxesDoSbx(limiteMs);
  return listados.some(({ name, status }) => name === nomeDaVaga && status === "running");
}

/** Cria no host o que a vaga monta e devolve os caminhos do `sbx create` (`origem[:destino][:ro]`). */
function argumentosDasMontagens(montagens: Montagens, idDoAmbiente: string): string[] {
  const { pastaDasWorktreesDoProjeto, raiz_git, raiz, pacote, harness } = montagens;
  const { sessoes, execucoes } = pastasDoAmbiente(raiz, idDoAmbiente);
  const gitDoClone = join(raiz_git, ".git");
  const pastasDoGitComEscrita = ["objects", "refs", "logs", PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA].map((nome) =>
    join(gitDoClone, nome),
  );
  for (const dir of [pastaDasWorktreesDoProjeto, sessoes, execucoes, ...pastasDoGitComEscrita])
    mkdirSync(dir, { recursive: true });
  return [
    pastaDasWorktreesDoProjeto,
    `${gitDoClone}:ro`,
    ...pastasDoGitComEscrita,
    `${sessoes}:${join(raiz, "sessoes")}`,
    `${execucoes}:${join(raiz, "execucoes")}`,
    `${pacote}:ro`,
    `${harness.raiz}:ro`,
  ];
}

/** A vaga não leva credencial de hospedagem (o push é do core): o token do GitHub que estiver nas pastas copiadas sai da cópia. */
const COMANDO_QUE_TIRA_TOKEN_DO_GITHUB = `{ grep -rIlE '${PADRAO_DE_TOKEN_DO_GITHUB}' "$d" | while IFS= read -r arquivo; do sed -i -E 's/${PADRAO_DE_TOKEN_DO_GITHUB}/[token-do-github-removido]/g' "$arquivo"; done; }`;

/**
 * O que vai de cada pasta para a vaga: só a configuração (ajustes, instruções, skills, extensões e pacotes do harness); a
 * credencial vai enxuta, por `gravarCredencial`. Sessões, históricos, logs e bancos ficam no host: mudam enquanto o `tar`
 * lê ("file changed as we read it") e o agente da vaga não precisa deles. Caminhos relativos à raiz da pasta; o que não
 * existe é pulado.
 */
const CONFIGURACAO_POR_DESTINO = {
  [DIR_DO_PI_NO_HOME]: [
    "settings.json",
    "trust.json",
    "models.json",
    "claude-bridge.json",
    "AGENTS.md",
    "SYSTEM.md",
    "skills",
    "extensions",
    "agents",
    "npm",
    "git",
    "bin",
  ],
  ".claude": ["settings.json", "CLAUDE.md", "skills", "agents", "commands", "hooks", "plugins"],
  ".codex": ["config.toml", "AGENTS.md", "hooks.json", "skills", "prompts", "rules"],
} as const;

type DestinoNoHome = keyof typeof CONFIGURACAO_POR_DESTINO;

/**
 * Copia `origem` (uma pasta do host) para `destinoNoHome`, relativo ao `HOME` da vaga, por `tar` no `sbx exec`: é cópia,
 * e não montagem, então o que o agente altera ali não volta ao host.
 */
function copiarParaOHomeDoSandbox(
  nomeDaVaga: string,
  origem: string,
  destinoNoHome: DestinoNoHome,
  limiteMs: number,
): Promise<void> {
  const configuracao = CONFIGURACAO_POR_DESTINO[destinoNoHome].filter((item) => existsSync(join(origem, item)));
  if (configuracao.length === 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const sinal = AbortSignal.timeout(limiteMs);
    const argumentosDoTar = ["-C", origem, "-c", "--", ...configuracao];
    const empacotar = spawn("tar", argumentosDoTar, { stdio: ["ignore", "pipe", "pipe"], signal: sinal }); // NOSONAR
    const extrair = spawn(
      "sbx", // NOSONAR
      [
        "exec",
        "-i",
        nomeDaVaga,
        "sh",
        "-c",
        `d="$HOME/${destinoNoHome}" && mkdir -p "$d" && tar -x --no-same-owner -C "$d" && ${COMANDO_QUE_TIRA_TOKEN_DO_GITHUB}`,
      ],
      { stdio: ["pipe", "ignore", "pipe"], signal: sinal },
    );
    let motivo = "";
    let primeiraFalha: string | undefined;
    let processosEncerrados = 0;
    const registrarFalhaEMatarOsProcessos = (erro: unknown) => {
      primeiraFalha ??= String(erro);
      for (const filho of [empacotar, extrair]) filho.kill();
    };
    pipeline(empacotar.stdout, extrair.stdin).catch(registrarFalhaEMatarOsProcessos);
    for (const filho of [empacotar, extrair]) {
      filho.stderr.on("data", (parte: Buffer) => (motivo += parte.toString()));
      filho.on("error", registrarFalhaEMatarOsProcessos);
      filho.on("close", (codigo) => {
        if (codigo !== 0) registrarFalhaEMatarOsProcessos(`saiu com código ${String(codigo)}`);
        if (++processosEncerrados < 2) return;
        if (primeiraFalha === undefined) resolve();
        else
          reject(
            new ErroDeRegra(
              `não foi possível copiar ${origem} para o sandbox: ${primeiraFalha}; ${motivo.trim()}`,
              "confira o sbx e o espaço em disco da vaga",
            ),
          );
      });
    }
  });
}

/** A vaga sem o login do pi não serve ao agente: falha antes de subir uma. */
function exigirLoginDoPi({ dir_do_pi }: Copias): void {
  if (!existsSync(join(dir_do_pi, "auth.json")))
    throw new ErroDeRegra(
      `não existe o ${join(dir_do_pi, "auth.json")}`,
      "entre no pi (login) antes de usar um Ambiente microvm",
    );
}

/** Copia para a vaga o pi do Auditor e, se existem, o `.claude` e o `.codex` do usuário. */
async function copiarParaOSandbox(nomeDaVaga: string, { dir_do_pi, home_do_usuario }: Copias): Promise<void> {
  const copias: [string, DestinoNoHome][] = [[dir_do_pi, DIR_DO_PI_NO_HOME]];
  for (const pasta of [".claude", ".codex"] as const)
    if (existsSync(join(home_do_usuario, pasta))) copias.push([join(home_do_usuario, pasta), pasta]);
  for (const [origem, destinoNoHome] of copias)
    await copiarParaOHomeDoSandbox(nomeDaVaga, origem, destinoNoHome, LIMITE_COMANDO_MS);
}

export class GeradorDeAmbientes {
  readonly #nomeDaInstancia: string;
  readonly #pastaDosKits: string;
  readonly #limiteDoComandoMs: number;

  /** `nomeDaInstancia` (do banco) nomeia as vagas; `limiteDoComandoMs` vale para os comandos rápidos e só o teste o troca. */
  constructor(nomeDaInstancia: string, pastaDosKits: string, limiteDoComandoMs = LIMITE_DO_SBX_MS) {
    this.#nomeDaInstancia = nomeDaInstancia;
    this.#pastaDosKits = pastaDosKits;
    this.#limiteDoComandoMs = limiteDoComandoMs;
  }

  /** O começo do nome no sbx da vaga do slot `n`: `<instância>-slot-<n>`. */
  get #prefixoDoNomeDoSlot(): string {
    return `${this.#nomeDaInstancia}-slot-`;
  }

  /** Gera o Kit das dependências do projeto, que o `sbx create` constrói e instala na vaga. */
  garantirImagem(projeto: ProjetoComDependencias): Promise<ImagemDoAmbiente> {
    return garantirKitDeDependencias(this.#pastaDosKits, projeto);
  }

  /** O comando do harness (`pi`) no PATH da vaga, apontando para o executável montado do host. */
  async #instalarComandoDoHarness(nomeDaVaga: string, { comando, executavel }: InstalacaoDoHarness): Promise<void> {
    await rodarSbx(
      ["exec", "-u", "0", nomeDaVaga, "sh", "-c", `ln -sf '${executavel}' /usr/local/bin/${comando}`],
      this.#limiteDoComandoMs,
    );
  }

  /**
   * Sobe a vaga `<instância>-slot-<slot>`, viva até alguém eliminá-la, com a saída de rede só para a porta da API do
   * agente e os destinos da Configuração; o nome repetido faz o `create` falhar. Sem `montagens`, a vaga nasce sem pasta
   * do host; sem `copias`, sem o pi, o `.claude` nem o `.codex`.
   */
  async criar(
    imagem: ImagemDoAmbiente,
    { memoria_maxima_mb, cpus, destinos_de_rede }: Limites,
    portaDaApi: number,
    slot: number,
    montagens?: Montagens,
    copias?: Copias,
  ): Promise<SandboxCriadoNoSlot> {
    if (copias) exigirLoginDoPi(copias);
    const id = randomUUID();
    const nomeDaVaga = `${this.#prefixoDoNomeDoSlot}${String(slot)}`;
    const kitDaImagemBase = await garantirKitDaImagemBase(this.#pastaDosKits);
    const kitDaVaga = await garantirKitDaVaga(this.#pastaDosKits, portaDaApi, destinos_de_rede);
    await rodarSbx(
      [
        "--no-input",
        "create",
        "--name",
        nomeDaVaga,
        "--cpus",
        String(cpus),
        "--memory",
        `${String(memoria_maxima_mb)}m`,
        kitDaImagemBase,
        ...(montagens ? argumentosDasMontagens(montagens, id) : []),
        "--kit",
        imagem,
        "--kit",
        kitDaVaga,
      ],
      LIMITE_COMANDO_MS,
    );
    try {
      await rodarSbx(
        ["exec", "-u", "0", nomeDaVaga, "sh", "-c", ROTEIRO_QUE_LIMPA_O_DOCKER_DA_VAGA],
        LIMITE_COMANDO_MS,
      );
      if (montagens) await this.#instalarComandoDoHarness(nomeDaVaga, montagens.harness);
      if (copias) await copiarParaOSandbox(nomeDaVaga, copias);
    } catch (erro) {
      await this.eliminar({ nome_da_vaga: nomeDaVaga });
      throw erro;
    }
    return { id, nome_da_vaga: nomeDaVaga, slot };
  }

  /**
   * Grava `conteudo` em `caminhoNoHome` (relativo ao `HOME` da vaga) pelo stdin do `sbx exec`, num temporário do `mktemp`
   * trocado pelo final com `mv`: o agente nunca lê o arquivo pela metade, e o conteúdo não passa por argumento, registro
   * nem arquivo do host. É cópia: o que a vaga grava nela não volta ao host.
   */
  async gravarCredencial(nomeDaVaga: string, caminhoNoHome: string, conteudo: string): Promise<void> {
    const pastaNoHome = posix.dirname(caminhoNoHome);
    const roteiroDaGravacaoAtomica = `umask 077 && mkdir -p "$HOME/${pastaNoHome}" && temporario=$(mktemp "$HOME/${pastaNoHome}/.fabriquinha-XXXXXX") && cat > "$temporario" && mv -f "$temporario" "$HOME/${caminhoNoHome}"`;
    await rodarSbx(["exec", "-i", nomeDaVaga, "sh", "-c", roteiroDaGravacaoAtomica], this.#limiteDoComandoMs, conteudo);
  }

  estaRodando({ nome_da_vaga }: SandboxDoAmbiente): Promise<boolean> {
    return sandboxEstaRodando(nome_da_vaga, this.#limiteDoComandoMs);
  }

  /** Remove a vaga; uma que já não existe está eliminada. A falha em marcar as imagens não impede a remoção. */
  async eliminar({ nome_da_vaga }: SandboxDoAmbiente): Promise<void> {
    await rodarSbx(
      ["exec", "-u", "0", nome_da_vaga, "sh", "-c", ROTEIRO_QUE_MARCA_AS_IMAGENS_DE_FROM],
      this.#limiteDoComandoMs,
    ).catch(() => undefined);
    try {
      await rodarSbx(["rm", "--force", nome_da_vaga], this.#limiteDoComandoMs);
    } catch (erro) {
      if (!/sandbox '[^']*' not found/.test(String(erro))) throw erro;
    }
  }

  /**
   * O uso de CPU e de memória de cada vaga, medido agora dentro dela. A parada e a que não existe ficam de fora, porque
   * um `exec` religaria a parada.
   */
  async medirUso(nomesDasVagas: readonly string[]): Promise<Map<string, Recursos>> {
    if (nomesDasVagas.length === 0) return new Map();
    const limiteMs = Math.min(this.#limiteDoComandoMs, LIMITE_DA_MEDICAO_MS);
    const rodando = (await this.listarDaFabriquinha()).filter(
      (vaga) => vaga.rodando && nomesDasVagas.includes(vaga.nome_da_vaga),
    );
    const medidos = await Promise.all(
      rodando.map(async ({ nome_da_vaga }): Promise<[string, Recursos]> => {
        const saida = await rodarSbx(["exec", nome_da_vaga, "sh", "-c", ROTEIRO_QUE_LE_O_USO_NO_PROC], limiteMs);
        return [nome_da_vaga, usoLidoDoProc(saida)];
      }),
    );
    return new Map(medidos);
  }

  /** Só as vagas `<instância>-slot-<n>` desta instância, paradas ou não: nenhum outro sandbox da máquina aparece. */
  async listarDaFabriquinha(): Promise<SandboxListado[]> {
    const listados = await listarSandboxesDoSbx(this.#limiteDoComandoMs);
    const padraoDoNomeDoSlot = new RegExp(`^${this.#prefixoDoNomeDoSlot}\\d+$`);
    return listados
      .filter(({ name }) => padraoDoNomeDoSlot.test(name))
      .map(({ name, status }) => ({ nome_da_vaga: name, rodando: status === "running" }));
  }

  /** Os slots cujo nome já existe no sbx: criar com um deles falharia por nome repetido. */
  async listarSlotsTomadosNoSbx(): Promise<Set<number>> {
    const listadas = await this.listarDaFabriquinha();
    return new Set(listadas.map(({ nome_da_vaga }) => Number(nome_da_vaga.slice(this.#prefixoDoNomeDoSlot.length))));
  }
}
