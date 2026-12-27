/**
 * O sbx de verdade nos testes. O harness troca o `HOME`, e com outro `HOME` o sbx sobe um daemon sem login: todo sbx
 * daqui, e só ele, roda com o home da máquina. As vagas de um teste são as da instância `fabteste-<hex>` que ele nomeia no
 * banco, e só os sandboxes desse prefixo são eliminados: os do serviço que roda na máquina nunca são tocados.
 *
 * O sbx que cai é um executável `sbx` à frente no PATH que repassa tudo ao sbx que já estava lá e, enquanto `parar` não
 * for desfeito por `religar`, falha como o cliente sem o daemon.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { chmodSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { userInfo } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

const PREFIXO_DA_INSTANCIA_DE_TESTE = "fabteste-";
const HOME_DA_MAQUINA = userInfo().homedir;
const LIMITE_DO_SBX_MS = 5 * 60_000;

const comOHomeDaMaquina = () => ({ env: { ...process.env, HOME: HOME_DA_MAQUINA }, timeout: LIMITE_DO_SBX_MS });

/**
 * O `skip` do teste com o sbx de verdade: só roda quando pedido, porque cria microVMs e passa do prazo da verificação.
 * Pedido e sem o sbx responder, o arquivo do teste falha.
 */
export function pularSemSbx(): { skip: string | false } {
  if (!process.env.FABRIQUINHA_TESTE_SBX) {
    return { skip: "defina FABRIQUINHA_TESTE_SBX=1 para rodar com o sbx de verdade" };
  }
  const sbx = spawnSync("sbx", ["ls"], { ...comOHomeDaMaquina(), encoding: "utf8" }); // NOSONAR
  assert.equal(
    sbx.status,
    0,
    `FABRIQUINHA_TESTE_SBX está definida e o sbx não responde: instale-o e faça o login (sbx login). ${sbx.error?.message ?? sbx.stderr}`,
  );
  return { skip: false };
}

export const sbxDaMaquina = (...args: string[]): string =>
  execFileSync("sbx", args, { ...comOHomeDaMaquina(), encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim(); // NOSONAR

/**
 * O sbx para em 30 s um sandbox sem sessão e sem `long-running@1`: com esta aberta, só quem o mandar parar o para.
 * Devolve a função que fecha a sessão.
 */
export async function abrirSessaoNoSandbox(nome: string): Promise<() => void> {
  const argumentos = ["exec", nome, "sh", "-c", "echo aberta; exec sleep 600"];
  const sessao = spawn("sbx", argumentos, comOHomeDaMaquina()); // NOSONAR
  await once(sessao.stdout, "data", { signal: AbortSignal.timeout(LIMITE_DO_SBX_MS) });
  return () => {
    sessao.kill();
  };
}

interface VagaNoSbx {
  name: string;
  /** Novo a cada criação, mesmo com o nome do slot repetido. */
  id: string;
  status: string;
  cpus: number;
  memory_mib: number;
}

const sandboxesDaMaquina = (): VagaNoSbx[] => JSON.parse(sbxDaMaquina("ls", "--json")) as VagaNoSbx[];

export const vagaNoSbx = (nome: string): VagaNoSbx | undefined => sandboxesDaMaquina().find((v) => v.name === nome);

/**
 * Dá ao banco do teste um nome de instância próprio, antes de a gestão de Ambientes o ler. O `CHECK` da coluna só aceita
 * `fab-<hex>`, o formato das instâncias reais: o teste o ignora para o seu prefixo nunca coincidir com o de uma delas.
 */
export function nomearInstanciaDeTeste(banco: DatabaseSync): string {
  const nome = `${PREFIXO_DA_INSTANCIA_DE_TESTE}${randomBytes(3).toString("hex")}`;
  banco.exec("PRAGMA ignore_check_constraints = ON");
  banco.prepare("UPDATE instancia_da_fabriquinha SET nome = ? WHERE id = 1").run(nome);
  banco.exec("PRAGMA ignore_check_constraints = OFF");
  return nome;
}

export function eliminarSandboxesDaInstancia(instancia: string): void {
  assert.ok(instancia.startsWith(PREFIXO_DA_INSTANCIA_DE_TESTE), `${instancia} não é uma instância de teste`);
  for (const { name } of sandboxesDaMaquina())
    if (name.startsWith(`${instancia}-`)) sbxDaMaquina("rm", "--force", name);
}

export interface SbxQueCai {
  /** Todo comando do sbx falha com "cannot connect to sandboxd" e código 1. */
  parar: () => void;
  religar: () => void;
  /** Todo `sbx rm` falha com "remoção negada" e código 1 até `religarRemocao`; os outros comandos seguem. */
  falharRemocao: () => void;
  religarRemocao: () => void;
  /** Devolve o PATH de antes da instalação. */
  desinstalar: () => void;
}

const SCRIPT_DO_SBX = String.raw`#!/bin/sh
pasta_do_estado="$(dirname "$0")/.."
export HOME='__HOME_DA_MAQUINA__'
if [ -e "$pasta_do_estado/parado" ]; then
  echo "error: cannot connect to sandboxd" >&2
  exit 1
fi
if [ "$1" = rm ] && [ -e "$pasta_do_estado/remocao_negada" ]; then
  echo "error: remoção negada" >&2
  exit 1
fi
exec "__SBX_DE_VERDADE__" "$@"
`;

/** Instala o sbx que cai à frente no PATH, com o estado em `dir` (uma pasta nova). */
export function instalarSbxQueCai(dir: string): SbxQueCai {
  const sbxDeVerdade = execFileSync("sh", ["-c", "command -v sbx"], { encoding: "utf8" }).trim(); // NOSONAR
  const bin = join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "sbx"),
    SCRIPT_DO_SBX.replace("__HOME_DA_MAQUINA__", HOME_DA_MAQUINA).replace("__SBX_DE_VERDADE__", sbxDeVerdade),
  );
  chmodSync(join(bin, "sbx"), 0o755);
  const pathDeAntes = process.env.PATH;
  process.env.PATH = `${bin}:${pathDeAntes ?? ""}`;
  return {
    parar: () => {
      writeFileSync(join(dir, "parado"), "");
    },
    religar: () => {
      rmSync(join(dir, "parado"), { force: true });
    },
    falharRemocao: () => {
      writeFileSync(join(dir, "remocao_negada"), "");
    },
    religarRemocao: () => {
      rmSync(join(dir, "remocao_negada"), { force: true });
    },
    desinstalar: () => {
      if (pathDeAntes === undefined) Reflect.deleteProperty(process.env, "PATH");
      else process.env.PATH = pathDeAntes;
    },
  };
}
