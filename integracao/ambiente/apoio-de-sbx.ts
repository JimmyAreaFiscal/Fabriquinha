/**
 * O que os testes de Ambiente com o sbx de verdade repartem: o repositório com os arquivos de dependências na branch base
 * e a gestão de Ambientes em container, numa instância de teste, que gera o Kit do projeto a partir deles.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import { abrirBancoTemporario } from "../../apoio-testes/banco/banco_temporario.ts";
import { rodarGit } from "../../apoio-testes/repositorio_de_teste.ts";
import { AmbienteContainer } from "../../apoio-testes/falsos/ambiente_falso.ts";
import {
  eliminarSandboxesDaInstancia,
  instalarSbxQueCai,
  nomearInstanciaDeTeste,
} from "../../apoio-testes/falsos/sbx_que_cai.ts";
import { type GestaoDeAmbientes, montarGestaoDeAmbientes } from "../../src/modulos/ambiente/publico.ts";
import { instalacaoDoPi, PACOTE } from "../../src/shared/infra/isolamento_do_ambiente.ts";
import { noLog } from "../../src/shared/infra/registro.ts";
import { ConfiguracaoDoAmbiente } from "../../src/shared/nucleo/configuracao_do_ambiente.ts";
import { raizMontavelNaVaga } from "../falsos.ts";

/** A branch de onde o Kit lê os arquivos de dependências. */
export const BRANCH_BASE = "main";

/** Commita na `BRANCH_BASE` tudo o que está no repositório (criando-o na primeira vez) e publica em `origin/<BRANCH_BASE>`, de onde o Kit lê. */
export function commitarNaBranchBase(raizGit: string): void {
  if (!existsSync(join(raizGit, ".git"))) rodarGit(raizGit, "init", "-q", "-b", BRANCH_BASE);
  rodarGit(raizGit, "add", "-A");
  rodarGit(raizGit, "commit", "-q", "-m", "dependências");
  rodarGit(raizGit, "update-ref", `refs/remotes/origin/${BRANCH_BASE}`, "HEAD");
}

/** Um repositório com os arquivos de dependências dados (e o `package-lock.json`, gerado pelo npm, se há `package.json`). */
export function repositorioComDependencias(pasta: string, arquivos: Record<string, string>): string {
  const raizGit = mkdtempSync(join(pasta, "repo-"));
  for (const [nome, conteudo] of Object.entries(arquivos)) writeFileSync(join(raizGit, nome), conteudo);
  if ("package.json" in arquivos) gerarPackageLock(raizGit);
  commitarNaBranchBase(raizGit);
  return raizGit;
}

export function gerarPackageLock(raizGit: string): void {
  const argumentosDoNpm = ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];
  execFileSync("npm", argumentosDoNpm, { cwd: raizGit, stdio: "ignore" }); // NOSONAR
}

/** Um projeto sem dependências: o Kit sai só com Node e Python. */
export const repositorioSemDependencias = (pasta: string): string =>
  repositorioComDependencias(pasta, { "package.json": '{"name":"minimo","version":"1.0.0"}' });

export const AVISO_DE_LOGIN_LENTO_DO_SBX = /^WARN: another sbx process .*\n/gm;

export async function rodarNaVaga(ambiente: AmbienteContainer, comando: string) {
  const execucao = await ambiente.executar({
    programa: comando,
    argumentos: [],
    cwd: "/",
    env: {},
    noShell: true,
    limiteMs: 60_000,
  });
  return { ...execucao, saida: execucao.saida.replace(AVISO_DE_LOGIN_LENTO_DO_SBX, "") };
}

/** A pasta do Kit de dependências com que a vaga do `ambiente` foi criada. */
export const imagemDaVaga = (banco: DatabaseSync, { id }: AmbienteContainer): string =>
  String(banco.prepare("SELECT imagem FROM ambiente WHERE id = ?").get(id)?.imagem);

interface ProjetoDoTeste {
  raiz_git: string;
  arquivos_de_dependencias: string[];
}

/**
 * A gestão de Ambientes em container sobre uma instância de teste, com vagas de 1 CPU e 1 GB. Ao fim do teste, para as
 * gestões e elimina os sandboxes da instância.
 */
export async function gestaoComSbx(t: TestContext, ajustes: Partial<ConfiguracaoDoAmbiente> = {}) {
  const { banco, fechar } = abrirBancoTemporario();
  const instancia = nomearInstanciaDeTeste(banco);
  const raiz = raizMontavelNaVaga();
  const dirDoPi = join(raiz, "pi-do-auditor");
  mkdirSync(dirDoPi);
  writeFileSync(join(dirDoPi, "auth.json"), "{}");
  const sbxQueCai = instalarSbxQueCai(join(raiz, "sbx-que-cai"));
  const configuracao = {
    atual: ConfiguracaoDoAmbiente.parse({ tipo: "container", memoria_maxima_mb: 1024, cpus: 1, ...ajustes }),
  };
  const gestoes: GestaoDeAmbientes[] = [];
  t.after(async () => {
    for (const gestao of gestoes) await gestao.parar();
    sbxQueCai.religar();
    sbxQueCai.religarRemocao();
    eliminarSandboxesDaInstancia(instancia);
    sbxQueCai.desinstalar();
    rmSync(raiz, { recursive: true, force: true });
    fechar();
  });
  const subirOServico = async () => {
    const gestao = await montarGestaoDeAmbientes({
      banco,
      configuracao: () => configuracao.atual,
      servico: {
        raiz,
        porta_da_api: 1,
        home_do_usuario: raiz,
        pacote_do_harness: PACOTE,
        instalacao_do_harness: () => instalacaoDoPi(),
        dir_do_harness_do_auditor: dirDoPi,
      },
      registrarErro: noLog,
    });
    gestoes.push(gestao);
    return gestao;
  };
  const gestao = await subirOServico();
  const pastaDasWorktrees = join(raiz, "worktrees", "projeto");
  async function alocar(dono: string, projeto: ProjetoDoTeste, naGestao = gestao): Promise<AmbienteContainer> {
    const ambiente = await naGestao.alocar(
      { dono, pasta_das_worktrees_do_projeto: pastaDasWorktrees },
      { nome: "projeto", branch_base: BRANCH_BASE, ...projeto },
    );
    assert.ok(ambiente instanceof AmbienteContainer);
    return ambiente;
  }
  return { banco, raiz, instancia, sbxQueCai, configuracao, gestao, subirOServico, pastaDasWorktrees, alocar };
}
