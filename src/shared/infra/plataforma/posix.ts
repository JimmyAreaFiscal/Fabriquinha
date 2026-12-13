import { execFileSync } from "node:child_process";
import { chmodSync, closeSync, constants, fsyncSync, openSync, readlinkSync, statSync } from "node:fs";
import type { Plataforma } from "./plataforma.ts";

const PROGRAMA_QUE_ABRE_URL = { linux: "xdg-open", darwin: "open" } as const;

export function criarPosix(sistema: keyof typeof PROGRAMA_QUE_ABRE_URL): Plataforma {
  return {
    processoLideraGrupoProprio: true,
    identificadorSinalizavelDepoisDeSair: true,
    comandoDoShell: (comando) => ({ programa: "/bin/sh", argumentos: ["-c", `exec 2>&1; ${comando}`] }),
    encerrarArvoreDeProcessos(pid, sinal) {
      try {
        process.kill(-pid, sinal);
      } catch {
        return;
      }
    },
    resolverExecutavel: (nome, argumentos) => ({ programa: nome, argumentos }),
    comandoQueAbreUrl: (url) => ({ programa: PROGRAMA_QUE_ABRE_URL[sistema], argumentos: [url] }),
    gravarLancadoresDoCliDoAgente: (destino) => {
      chmodSync(destino, 0o755);
    },
    restringirAoUsuario: (caminho) => {
      chmodSync(caminho, statSync(caminho).isDirectory() ? 0o700 : 0o600);
    },
    sincronizarDiretorio(caminho) {
      const descritor = openSync(caminho, "r");
      try {
        fsyncSync(descritor);
      } finally {
        closeSync(descritor);
      }
    },
    abrirArquivoSemSeguirLink: (caminho) =>
      openSync(caminho, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK),
    caminhoDoArquivoAberto: (descritor) => readlinkSync(`/proc/self/fd/${String(descritor)}`),
    criarArquivoEspecialSemEscritor(caminho) {
      execFileSync("/usr/bin/mkfifo", [caminho]);
      return caminho;
    },
  };
}
