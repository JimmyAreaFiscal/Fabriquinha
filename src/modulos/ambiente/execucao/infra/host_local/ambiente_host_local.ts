import { spawn } from "node:child_process";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import {
  erroDeProgramaQueNaoRodou,
  executar,
  executarNoShell,
  sinalNoGrupo,
} from "../../../../../shared/infra/processo.ts";
import { plataformaDoSistema } from "../../../../../shared/infra/plataforma/plataforma.ts";
import type {
  Ambiente,
  ComandoNoAmbiente,
  IdentificadorDoProcesso,
  ProcessoNoAmbiente,
  SaidaDoComando,
} from "../ambiente.ts";

const ID_DO_HOST_LOCAL = "host_local";

/** O Ambiente que é o próprio host do serviço: embrulha `infra/processo.ts` e o spawn do pi. */
export class AmbienteHostLocal implements Ambiente {
  readonly id = ID_DO_HOST_LOCAL;
  readonly processosMorremComOServico = true;
  readonly isolaAsVariaveisDoServico = false;
  readonly escreveEmTodoOGitDoClone = true;
  readonly trazDependenciasInstaladas: boolean = false;

  async executar(comando: ComandoNoAmbiente): Promise<SaidaDoComando> {
    const { programa, argumentos, cwd, env, limiteMs, ultimosBytes = Infinity } = comando;
    const inicio = performance.now();
    if (comando.noShell) {
      const r = await executarNoShell(programa, cwd, { env, limiteMs, limiteLog: ultimosBytes });
      return { codigo: r.codigo, saida: r.log, erro: "", limiteEstourado: r.estourou, duracaoMs: r.duracaoMs };
    }
    const r = await executar(programa, argumentos, { env, cwd, limiteMs, ultimos: ultimosBytes });
    return { ...r, duracaoMs: Math.round(performance.now() - inicio) };
  }

  lancar({ programa, argumentos, cwd, env }: ComandoNoAmbiente): ProcessoNoAmbiente {
    const plataforma = plataformaDoSistema();
    const executavel = plataforma.resolverExecutavel(programa, argumentos, env);
    const filho = spawn(executavel.programa, executavel.argumentos, {
      cwd,
      env,
      detached: plataforma.processoLideraGrupoProprio,
      windowsHide: true,
      windowsVerbatimArguments: executavel.windowsVerbatimArguments,
      stdio: ["pipe", "pipe", "pipe"],
    });
    return {
      identificador: { ambiente_id: this.id, grupo_processo: Number(filho.pid) },
      stdin: filho.stdin,
      stdout: filho.stdout,
      stderr: filho.stderr,
      saiu: new Promise((resolve) => filho.on("close", resolve)),
      saiuOProcesso: new Promise((resolve) => {
        filho.once("exit", () => {
          resolve();
        });
        filho.once("error", () => {
          resolve();
        });
      }),
      aoFalhar(ouvinte) {
        filho.on("error", (falha) => {
          ouvinte(erroDeProgramaQueNaoRodou(programa, falha));
        });
        filho.stdin.on("error", ouvinte);
      },
    };
  }

  sinalizar({ ambiente_id, grupo_processo }: IdentificadorDoProcesso, sinal: NodeJS.Signals): Promise<void> {
    if (ambiente_id !== this.id) {
      return Promise.reject(
        new ErroDeRegra(
          `o processo é do ambiente ${ambiente_id}, não do ${this.id}`,
          "sinalize pelo ambiente que lançou o processo",
        ),
      );
    }
    sinalNoGrupo(grupo_processo, sinal);
    return Promise.resolve();
  }

  sandboxCaiu(): Promise<boolean> {
    return Promise.resolve(false);
  }

  caminhoNoAmbiente(caminhoNoHost: string): string {
    return caminhoNoHost;
  }

  /** O processo do host local enxerga as pastas da Fabriquinha onde elas estão. */
  abrigarProcesso(): void {
    return;
  }
}
