/**
 * Ambiente do estresse: uma Fabriquinha numa raiz temporária, na porta livre que ela mesma escolhe (FABRIQUINHA_PORTA=0,
 * nunca a porta padrão), com o pi falso único ($FABRIQUINHA_PI) e o agendador desligado (o padrão de uma raiz nova). Nada toca
 * na raiz real da Fabriquinha. Subida como a de e2e/apoio.ts, git isolado como o de integracao/apoio.ts.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { setTimeout as dormir } from "node:timers/promises";
import { lancadorDoPiFalso } from "../apoio-testes/falsos/pi_falso.ts";
import { instalarProgramaFalsoEmNode } from "../src/modulos/programa_falso_para_teste.ts";

export interface Ambiente {
  /** A raiz temporária: banco, `web.url`, sessões e execuções. */
  raiz: string;
  /** `http://127.0.0.1:<porta>`. */
  base: string;
  /** Cabeçalho `Cookie` da sessão autenticada, para as chamadas de dado. */
  cookie: string;
  /** Para o serviço, apaga a raiz e devolve o stderr que ele escreveu. */
  encerrar(): Promise<string>;
}

/** O ambiente deste processo com `pasta` à frente do PATH, na grafia que o sistema usa para ele (`Path` no Windows). */
function ambienteComPathPrefixado(pasta: string): NodeJS.ProcessEnv {
  const chaveDoPath = Object.keys(process.env).find((nome) => nome.toUpperCase() === "PATH") ?? "PATH";
  return { ...process.env, [chaveDoPath]: `${pasta}${delimiter}${process.env[chaveDoPath] ?? ""}` };
}

/** Para o serviço com SIGTERM; se não sair em 5 s, SIGKILL. */
async function parar(servico: ChildProcess): Promise<void> {
  if (servico.exitCode !== null) return;
  const saiu = once(servico, "exit");
  servico.kill("SIGTERM");
  if (await Promise.race([saiu.then(() => true), dormir(5000).then(() => false)])) return;
  servico.kill("SIGKILL");
  await saiu;
}

/** Sobe a Fabriquinha numa raiz nova e entra por `/entrar?token=`, guardando o cookie. */
export async function subirAmbiente(): Promise<Ambiente> {
  const raiz = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-estresse-")));
  const gitconfig = join(raiz, "gitconfig");
  writeFileSync(gitconfig, "[user]\n\tname = Estresse\n\temail = estresse@exemplo.com\n");
  const bin = join(raiz, "bin");
  mkdirSync(bin);
  instalarProgramaFalsoEmNode(bin, "gh", "process.exit(0);");

  let log = "";
  const servico = spawn(
    process.execPath,
    [
      "--disable-warning=ExperimentalWarning",
      join(import.meta.dirname, "../src/server/system/fabriquinha.ts"),
      "servidor",
    ],
    {
      env: {
        ...ambienteComPathPrefixado(bin),
        FABRIQUINHA_EXECUCAO: "",
        SONAR_HOST_URL: "",
        FABRIQUINHA_ROOT: raiz,
        FABRIQUINHA_PORTA: "0",
        FABRIQUINHA_PI: lancadorDoPiFalso(),
        FALSO_PI_ROTEIRO: "",
        PI_CODING_AGENT_DIR: join(raiz, "pi-agent"),
        GIT_CONFIG_GLOBAL: gitconfig,
        GIT_CONFIG_NOSYSTEM: "1",
      },
      stdio: ["ignore", "ignore", "pipe"],
    },
  );
  servico.stderr.on("data", (parte: Buffer) => {
    log += parte.toString();
  });
  const encerrar = async (): Promise<string> => {
    await parar(servico);
    rmSync(raiz, { recursive: true, force: true });
    return log;
  };

  try {
    const arquivo = join(raiz, "web.url");
    for (let i = 0; !existsSync(arquivo); i++) {
      if (servico.exitCode !== null || i > 200) throw new Error(`a Fabriquinha não subiu:\n${log}`);
      await dormir(50);
    }
    const link = readFileSync(arquivo, "utf8");
    const entrada = await fetch(link, { redirect: "manual" });
    const cookie = entrada.headers.getSetCookie()[0]?.split(";")[0];
    if (!cookie) throw new Error(`a entrada não devolveu o cookie (HTTP ${String(entrada.status)})`);
    return { raiz, base: new URL(link).origin, cookie, encerrar };
  } catch (erro) {
    await encerrar();
    throw erro;
  }
}
