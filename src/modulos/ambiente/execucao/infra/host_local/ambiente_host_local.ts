import { spawn } from "node:child_process";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { erroDeProgramaQueNaoRodou, executar, executarNoShell } from "../../../../../shared/infra/processo.ts";
import { type Plataforma, plataformaDoSistema } from "../../../../../shared/infra/plataforma/plataforma.ts";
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
  readonly temDockerProprio: boolean = false;
  readonly #plataformaInjetada: Plataforma | undefined;
  readonly #lancadosQueAindaNaoSairam = new Set<number>();

  constructor(plataforma?: Plataforma) {
    this.#plataformaInjetada = plataforma;
  }

  #plataforma(): Plataforma {
    return this.#plataformaInjetada ?? plataformaDoSistema();
  }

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
    const plataforma = this.#plataforma();
    const executavel = plataforma.resolverExecutavel(programa, argumentos, env);
    const filho = spawn(executavel.programa, executavel.argumentos, {
      cwd,
      env,
      detached: plataforma.processoLideraGrupoProprio,
      windowsHide: true,
      windowsVerbatimArguments: executavel.windowsVerbatimArguments,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const grupoProcesso = Number(filho.pid);
    this.#lancadosQueAindaNaoSairam.add(grupoProcesso);
    const esquecerAoSair = () => {
      this.#lancadosQueAindaNaoSairam.delete(grupoProcesso);
    };
    return {
      identificador: { ambiente_id: this.id, grupo_processo: grupoProcesso },
      stdin: filho.stdin,
      stdout: filho.stdout,
      stderr: filho.stderr,
      saiu: new Promise((resolve) => filho.on("close", resolve)),
      saiuOProcesso: new Promise((resolve) => {
        filho.once("exit", () => {
          esquecerAoSair();
          resolve();
        });
        filho.once("error", () => {
          esquecerAoSair();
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

  /**
   * Onde o identificador não sobrevive à saída do processo (Windows), só sinaliza o que esta instância lançou e ainda
   * não saiu: o PID de outra instância ou de um processo que já saiu pode ser de outro processo agora.
   */
  sinalizar({ ambiente_id, grupo_processo }: IdentificadorDoProcesso, sinal: NodeJS.Signals): Promise<void> {
    if (ambiente_id !== this.id) {
      return Promise.reject(
        new ErroDeRegra(
          `o processo é do ambiente ${ambiente_id}, não do ${this.id}`,
          "sinalize pelo ambiente que lançou o processo",
        ),
      );
    }
    const plataforma = this.#plataforma();
    if (plataforma.identificadorSinalizavelDepoisDeSair || this.#lancadosQueAindaNaoSairam.has(grupo_processo)) {
      plataforma.encerrarArvoreDeProcessos(grupo_processo, sinal);
    }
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
