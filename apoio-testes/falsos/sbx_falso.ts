#!/usr/bin/env -S node --disable-warning=ExperimentalWarning
/**
 * O sbx falso dos testes. Duas faces no mesmo arquivo:
 * - importado, `instalarSbxFalso(dir)` põe um executável `sbx` à frente no PATH e guarda o estado e o registro em `dir`;
 * - executado como o `sbx` (`import.meta.main`), simula as microVMs: `create`, `ls --json`, `exec` e `rm`. O `exec` roda de
 *   verdade, no host, o roteiro do `AmbienteContainer` (`sh -c '... /fabriquinha/pids/<n> ...'`), com só o env do arquivo
 *   (mais `PATH`, `HOME`, `HOSTNAME` e o `NODE_USE_ENV_PROXY` que o sbx põe na vaga) e `/fabriquinha/pids` trocada por uma pasta do estado; o `tar -x` (a cópia do pi, do
 *   `.claude` e do `.codex`) e o `mktemp` (a gravação de uma credencial) também rodam de verdade, no `HOME` da vaga; o
 *   roteiro que lê o `/proc` responde com o uso semeado; outro `exec` só vai para o registro, porque rodar no host um
 *   `kill -9 -1` seria um desastre. Como no sbx de verdade, o `exec` numa vaga parada a religa, e o `rm` leva o `HOME` e
 *   os arquivos de pid.
 * Cada vaga é um arquivo, então vários sbx falsos ao mesmo tempo não perdem escrita um do outro. Toda chamada vai para o
 * registro (JSONL), inclusive as que falham.
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { constants } from "node:os";
import { delimiter, join } from "node:path";

const PASTA_DOS_PIDS_NA_VAGA = "/fabriquinha/pids";

/** O `skip` do teste que depende do sbx falso, que roda scripts de `sh` no host e não existe no Windows. */
export const PULAR_SBX_FALSO_NO_WINDOWS = process.platform === "win32" && "sandboxes não suportados no Windows";

/** Uma microVM do sbx falso. */
export interface SandboxFalso {
  /** O `--name` do `create`; dois sandboxes não têm o mesmo nome, como no sbx de verdade. */
  nome: string;
  kits: string[];
  /** As pastas do host do `create`, como foram escritas (`origem[:destino][:ro]`). */
  montagens: string[];
  memoria_mb: number;
  cpus: number;
  estado: "running" | "stopped";
  /** Os programas de cada `exec`. */
  comandos: string[][];
  /** O que o `/proc` dela mostra: núcleos ocupados e memória usada. */
  uso?: { cpus: number; memoria_mb: number };
  /** Roda mas não responde: todo `exec` nela não volta, e o `ls` segue `running`. */
  travado?: boolean;
}

export interface SbxFalso {
  /** Chamadas do sbx, na ordem: os argumentos de cada uma, sem o `sbx`. */
  registro: () => string[][];
  /** Os sandboxes que existem agora. */
  sandboxes: () => SandboxFalso[];
  /** Cria um sandbox já rodando, como o que outro programa subiu na máquina. */
  semearSandbox: (semente: { nome: string; uso?: SandboxFalso["uso"] }) => SandboxFalso;
  /** Troca o que o `/proc` do sandbox `nome` mostra. */
  mudarUso: (nome: string, uso: NonNullable<SandboxFalso["uso"]>) => void;
  /** O `HOME` do sandbox `nome` no host: onde as cópias feitas por `tar` foram extraídas. */
  homeDoSandbox: (nome: string) => string;
  /** O sbx deixa de responder: todo comando falha com "daemon is not running" e código 1. */
  pararSbx: () => void;
  /** O sbx volta a responder; os sandboxes continuam como estavam. */
  religarSbx: () => void;
  /** Para o sandbox `nome`, como o sbx ou a máquina desligados o deixam. */
  pararSandbox: (nome: string) => void;
  /** O sandbox `nome` segue `running`, mas todo `sbx exec` nele fica pendurado, nem o `kill` volta. */
  travarSandbox: (nome: string) => void;
  /** Faz todo comando do sbx (`create`, `exec`...) falhar com esta mensagem e código 1. */
  falharComando: (comando: string, mensagem: string) => void;
}

const ARQUIVO_DO_SBX_PARADO = "__sbx_parado__";

const pastas = (dir: string) => ({
  sandboxes: join(dir, "sandboxes"),
  falhas: join(dir, "falhas"),
  registro: join(dir, "registro.jsonl"),
});

const homeDoSandbox = (dir: string, nome: string) => join(dir, "homes", nome);
const pastaDosPids = (dir: string, nome: string) => join(dir, "pids", nome);

/** Pula o sandbox que um `rm` tirou entre o `readdir` e a leitura. */
function lerSandbox(dir: string, nome: string): SandboxFalso | undefined {
  try {
    return JSON.parse(readFileSync(join(pastas(dir).sandboxes, nome), "utf8")) as SandboxFalso;
  } catch (erro) {
    if ((erro as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw erro;
  }
}

const lerSandboxes = (dir: string): SandboxFalso[] =>
  readdirSync(pastas(dir).sandboxes).flatMap((nome) => lerSandbox(dir, nome) ?? []);

/** Grava fora da pasta e renomeia para dentro: quem lê ao mesmo tempo vê o arquivo inteiro ou nenhum, nunca pela metade. */
function gravarSandbox(dir: string, sandbox: SandboxFalso): void {
  const temporario = join(dir, `.gravando-${randomBytes(8).toString("hex")}`);
  writeFileSync(temporario, JSON.stringify(sandbox));
  renameSync(temporario, join(pastas(dir).sandboxes, sandbox.nome));
}

function alterarSandbox(dir: string, nome: string, alteracao: Partial<SandboxFalso>): void {
  const sandbox = lerSandbox(dir, nome);
  if (sandbox) gravarSandbox(dir, { ...sandbox, ...alteracao });
}

/** Instala o sbx falso: um `sbx` à frente no PATH e o estado em `dir`, que tem de ser uma pasta nova. */
export function instalarSbxFalso(dir: string): SbxFalso {
  const { sandboxes, falhas, registro } = pastas(dir);
  for (const pasta of [sandboxes, falhas, join(dir, "bin")]) mkdirSync(pasta, { recursive: true });
  writeFileSync(registro, "");
  if (process.platform !== "win32") symlinkSync(import.meta.filename, join(dir, "bin", "sbx"));
  process.env.PATH = `${join(dir, "bin")}${delimiter}${process.env.PATH ?? ""}`;
  process.env.FALSO_SBX_DIR = dir;
  return {
    registro: () =>
      readFileSync(registro, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((linha) => JSON.parse(linha) as string[]),
    sandboxes: () => lerSandboxes(dir),
    semearSandbox: ({ nome, uso }) => {
      const sandbox: SandboxFalso = {
        nome,
        kits: [],
        montagens: [],
        memoria_mb: 8192,
        cpus: 4,
        estado: "running",
        comandos: [],
        uso,
      };
      gravarSandbox(dir, sandbox);
      return sandbox;
    },
    mudarUso: (nome, uso) => {
      alterarSandbox(dir, nome, { uso });
    },
    homeDoSandbox: (nome) => homeDoSandbox(dir, nome),
    pararSbx: () => {
      writeFileSync(join(falhas, ARQUIVO_DO_SBX_PARADO), "error: daemon is not running");
    },
    religarSbx: () => {
      rmSync(join(falhas, ARQUIVO_DO_SBX_PARADO), { force: true });
    },
    pararSandbox: (nome) => {
      alterarSandbox(dir, nome, { estado: "stopped" });
    },
    travarSandbox: (nome) => {
      alterarSandbox(dir, nome, { travado: true });
    },
    falharComando: (comando, mensagem) => {
      writeFileSync(join(falhas, comando), mensagem);
    },
  };
}

/** Separa as opções (as de `comValor` levam o argumento seguinte) dos posicionais; opção sem valor só vale antes do primeiro posicional (o resto é o comando da vaga). */
function tirarOpcoes(args: string[], comValor: string[]): { opcoes: Record<string, string[]>; resto: string[] } {
  const opcoes: Record<string, string[]> = {};
  const resto: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? "";
    if (comValor.includes(arg)) (opcoes[arg] ??= []).push(args[++i] ?? "");
    else if (arg.startsWith("-") && !resto.length) opcoes[arg] = [];
    else resto.push(arg);
  }
  return { opcoes, resto };
}

type Sair = (codigo: number, mensagem: string) => never;

/** Roda o roteiro no host como se fosse dentro da vaga: o processo lidera o próprio grupo, como no `sbx exec`. */
function simularProcessoDaVaga(
  dir: string,
  nome: string,
  programa: string[],
  opcoes: Record<string, string[]>,
  sair: Sair,
): void {
  const pids = pastaDosPids(dir, nome);
  mkdirSync(pids, { recursive: true });
  mkdirSync(homeDoSandbox(dir, nome), { recursive: true });
  const cwd = opcoes["-w"]?.[0];
  if (cwd !== undefined && !existsSync(cwd)) sair(126, `error: chdir to cwd ("${cwd}"): no such file or directory`);
  const arquivoDeEnv = opcoes["--env-file"]?.[0];
  const doArquivo = arquivoDeEnv === undefined ? [] : readFileSync(arquivoDeEnv, "utf8").split("\n").filter(Boolean);
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? "",
    HOME: homeDoSandbox(dir, nome),
    HOSTNAME: nome,
    NODE_USE_ENV_PROXY: "1",
    ...Object.fromEntries(
      doArquivo.map((linha): [string, string] => [linha.split("=")[0] ?? "", linha.split("=").slice(1).join("=")]),
    ),
  };
  const [executavel = "", ...argumentos] = programa.map((arg) => arg.replaceAll(PASTA_DOS_PIDS_NA_VAGA, pids));
  const filho = spawn(executavel, argumentos, {
    cwd,
    env,
    detached: true,
    stdio: [opcoes["-i"] ? "inherit" : "ignore", "inherit", "inherit"],
  });
  filho.on("close", (codigo, sinal) => process.exit(codigo ?? 128 + (sinal ? constants.signals[sinal] : 0)));
}

/** A saída do roteiro que lê o `/proc`: os núcleos, duas amostras da CPU e a memória, com o uso semeado. */
function responderUsoDoProc({ cpus, memoria_mb, uso }: SandboxFalso): void {
  const ocupada = Math.round((1000 * (uso?.cpus ?? 0)) / cpus);
  const totalKb = memoria_mb * 1024;
  console.log(
    [
      String(cpus),
      "cpu  0 0 0 0 0 0 0 0 0 0",
      `cpu  ${String(ocupada)} 0 0 ${String(1000 - ocupada)} 0 0 0 0 0 0`,
      `MemTotal: ${String(totalKb)} kB`,
      `MemAvailable: ${String(totalKb - (uso?.memoria_mb ?? 0) * 1024)} kB`,
    ].join("\n"),
  );
}

function criarSandbox(dir: string, args: string[], sair: Sair): void {
  const { opcoes, resto } = tirarOpcoes(args, ["--name", "--cpus", "--memory", "--kit"]);
  const nome = opcoes["--name"]?.[0] ?? "";
  const kits = opcoes["--kit"] ?? [];
  if (lerSandbox(dir, nome)) sair(1, `error: sandbox '${nome}' already exists; connect to the existing sandbox`);
  for (const kit of kits) if (!existsSync(join(kit, "kit.yaml"))) sair(1, `error: kit not found: ${kit}`);
  gravarSandbox(dir, {
    nome,
    kits,
    montagens: resto.slice(1),
    memoria_mb: Number(/^(\d+)m$/.exec(opcoes["--memory"]?.[0] ?? "")?.[1] ?? 0),
    cpus: Number(opcoes["--cpus"]?.[0] ?? 0),
    estado: "running",
    comandos: [],
  });
  console.log(`✓ Created sandbox ${nome}`);
}

function executarNoSandbox(dir: string, args: string[], sair: Sair): void {
  const { opcoes, resto } = tirarOpcoes(args, ["-w", "--env-file", "-u"]);
  const [nome = "", ...programa] = resto;
  const sandbox = lerSandbox(dir, nome) ?? sair(125, `error: sandbox '${nome}' not found`);
  if (sandbox.estado === "stopped") process.stderr.write(`  ✓ sandbox ${nome} — started\n`);
  gravarSandbox(dir, { ...sandbox, estado: "running", comandos: [...sandbox.comandos, programa] });
  if (sandbox.travado) {
    setInterval(() => undefined, 60_000);
    return;
  }
  const [shell, opcaoC, roteiro = ""] = programa;
  if (shell !== "sh" || opcaoC !== "-c") return;
  if (roteiro.includes("/proc/stat")) responderUsoDoProc(sandbox);
  else if ([PASTA_DOS_PIDS_NA_VAGA, "tar -x", "mktemp"].some((marca) => roteiro.includes(marca)))
    simularProcessoDaVaga(dir, nome, programa, opcoes, sair);
}

function executarSbxFalso(): void {
  const dir = process.env.FALSO_SBX_DIR ?? "";
  const { sandboxes, falhas, registro } = pastas(dir);
  const chamada = process.argv.slice(2);
  appendFileSync(registro, `${JSON.stringify(chamada)}\n`);
  const [comando = "", ...args] = chamada.filter((argumento, i) => !(i === 0 && argumento === "--no-input"));
  const sair: Sair = (codigo, mensagem) => {
    process.stderr.write(`${mensagem}\n`);
    process.exit(codigo);
  };
  for (const falha of [ARQUIVO_DO_SBX_PARADO, comando])
    if (existsSync(join(falhas, falha))) sair(1, readFileSync(join(falhas, falha), "utf8"));

  if (comando === "create") criarSandbox(dir, args, sair);
  else if (comando === "exec") executarNoSandbox(dir, args, sair);
  else if (comando === "ls")
    console.log(
      JSON.stringify(
        lerSandboxes(dir).map(({ nome, estado, cpus, memoria_mb, montagens }) => ({
          name: nome,
          status: estado,
          cpus,
          memory: `${String(memoria_mb)}m`,
          mounts: montagens,
        })),
      ),
    );
  else if (comando === "rm") {
    const nome = args.at(-1) ?? "";
    if (!lerSandbox(dir, nome)) sair(1, `error: sandbox '${nome}' not found`);
    rmSync(join(sandboxes, nome));
    for (const pasta of [homeDoSandbox(dir, nome), pastaDosPids(dir, nome)])
      rmSync(pasta, { recursive: true, force: true });
  } else sair(2, `sbx falso: comando sem suporte: ${comando}`);
}

if (import.meta.main) executarSbxFalso();
