/** O grupo de processo visto pelos testes: vivo é o que tem algum processo que não seja zumbi. */
import { existsSync, readdirSync, readFileSync } from "node:fs";

/** O estado e o grupo de `/proc/<pid>/stat` (`pid (comm) S ppid pgrp ...`); `undefined` se o processo já saiu. O `comm` pode ter espaços e parênteses: os campos úteis vêm depois do último `)`. */
function estadoEGrupoDoProcesso(pid: string): { estado: string; grupo: number } | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
    const [estado = "", , grupo = ""] = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
    return { estado, grupo: Number(grupo) };
  } catch {
    return undefined;
  }
}

function processoExiste(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (erro) {
    return (erro as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * O grupo `pgid` existe e tem um processo que não é zumbi: onde o PID 1 não recolhe órfãos (um container sem init) o
 * processo morto fica zumbi para sempre. Onde há `/proc` (Linux) varre os processos do grupo.
 * shortcut: fora do Linux, e no Windows, que não tem grupo (o identificador é o PID), vale o líder estar vivo; um
 * descendente órfão não conta, e o zumbi conta como vivo.
 */
export function grupoEstaVivo(pgid: number): boolean {
  if (!existsSync("/proc/self/stat")) return processoExiste(pgid);
  const duasVarreduras = [1, 2];
  return duasVarreduras.some(() => grupoTemProcessoNaoZumbi(pgid));
}

/**
 * Uma varredura de `/proc`. A lista de PIDs é tirada antes de ler cada `stat`: o líder pode sair, como zumbi, depois que a
 * lista foi lida e o filho que ele criou nesse meio-tempo não estar nela; por isso `grupoEstaVivo` varre duas vezes.
 */
function grupoTemProcessoNaoZumbi(pgid: number): boolean {
  return readdirSync("/proc")
    .filter((nome) => /^\d+$/.test(nome))
    .some((pid) => {
      const processo = estadoEGrupoDoProcesso(pid);
      return processo?.grupo === pgid && processo.estado !== "Z";
    });
}
