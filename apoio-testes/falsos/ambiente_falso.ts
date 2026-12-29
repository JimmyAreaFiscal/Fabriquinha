/**
 * O apoio de teste do Ambiente: o Ambiente falso, que registra cada comando recebido e o repassa ao host local, para o
 * git, o shell e o pi seguirem reais; a gestão de Ambientes que só usa um Ambiente, ligada aos módulos que a pedem; e os
 * adapters e o SQL do inventário com que os testes de fora do módulo montam cenário. `espiarProcessosForaDoAmbiente`
 * conta os processos lançados sem passar por um Ambiente.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { spawn } from "node:child_process";
import { createRequire, syncBuiltinESMExports } from "node:module";
import type { DatabaseSync } from "node:sqlite";
import type { TestContext } from "node:test";
import {
  type Ambiente,
  type ComandoNoAmbiente,
  type GestaoDeAmbientes,
  type IdentificadorDoProcesso,
  type MontagemDaGestaoDeAmbientes,
  montarGestaoDeAmbientes,
  type ProcessoNoAmbiente,
  type SaidaDoComando,
} from "../../src/modulos/ambiente/publico.ts";
import { noLog } from "../../src/shared/infra/registro.ts";
import { AmbienteHostLocal } from "../../src/modulos/ambiente/execucao/infra/host_local/ambiente_host_local.ts";
import { montarRepositorio } from "../../src/modulos/repositorio/publico.ts";
import { montarSessoesDeAgente, registrarEntradaDaMemoria } from "../../src/modulos/sessoes/publico.ts";
import type { CicloDeVida, ModulosDoCiclo } from "../ciclo_de_vida/ciclo_de_vida_internos.ts";
import type { Relogio } from "../../src/shared/nucleo/relogio.ts";
import { montarCicloDeVidaDoBanco } from "../../src/server/system/banco_da_fabriquinha.ts";
import { modeloFalso } from "./modelo_falso.ts";

export { AmbienteHostLocal };
export { AmbienteMicrovm } from "../../src/modulos/ambiente/execucao/infra/microvm/ambiente_microvm.ts";
export {
  inserirAmbienteAlocado,
  lerNomeDaInstancia,
  liberarAmbiente,
  listarAmbientes,
} from "../../src/modulos/ambiente/sandboxes/armazenamento/ambientes.ts";

/** A gestão que roda tudo em `ambiente`: aloca e devolve sempre ele, não tem conjunto e não limpa nem elimina nada. */
export const gestaoQueSoUsa = (ambiente: Ambiente): GestaoDeAmbientes => ({
  listar: () => Promise.resolve([]),
  alocar: () => Promise.resolve(ambiente),
  conjuntoConferidoComODocker: () => true,
  ocupantesNaFilaDeEspera: () => [],
  ambienteDo: () => ambiente,
  limpar: () => Promise.resolve(),
  deletar: () => Promise.resolve(),
  parar: () => Promise.resolve(),
});

/** A gestão dos testes, sem montagem: o host local, como a do serviço no `host_local`. */
const GESTAO_DOS_TESTES = gestaoQueSoUsa(new AmbienteHostLocal());

/** A gestão que os módulos montados nos testes recebem, como a da composição. */
let gestaoLigadaNosTestes = GESTAO_DOS_TESTES;

/**
 * Liga `gestao` aos módulos que pedem Ambiente (os de `modulosDoCicloDeTeste`), como a composição faz; sem ela, a
 * gestão dos testes. O harness dos testes liga a dos testes antes de cada arquivo.
 */
export function ligarGestaoDeAmbientesNosModulos(gestao: GestaoDeAmbientes = GESTAO_DOS_TESTES): void {
  gestaoLigadaNosTestes = gestao;
}

/** A gestão ligada agora: a que a composição daria às Sessões montadas na subida. */
export const gestaoLigadaNosModulos = (): GestaoDeAmbientes => gestaoLigadaNosTestes;

/**
 * Os módulos que a condução do Ciclo de Vida recebe da composição, montados sobre `banco` com a gestão ligada agora; as
 * Sessões falam com o motor do banco, o mesmo de toda montagem sobre ele.
 */
export function modulosDoCicloDeTeste(banco: DatabaseSync): ModulosDoCiclo {
  const ambientes = gestaoLigadaNosTestes;
  return {
    banco,
    ambientes,
    repositorio: montarRepositorio({ banco, ambientes }),
    sessoes: montarSessoesDeAgente({ banco, ambientes }),
    registrarEntradaDaMemoria: (entrada) => {
      registrarEntradaDaMemoria(banco, entrada);
    },
    emParada: () => false,
    modelo: modeloFalso(),
  };
}

/** O Ciclo de Vida sobre `banco` com os módulos de {@link modulosDoCicloDeTeste} e o `relogio` do teste. */
export function cicloDeVidaDeTeste(banco: DatabaseSync, relogio?: Relogio): CicloDeVida {
  const { ambientes, repositorio, sessoes, modelo } = modulosDoCicloDeTeste(banco);
  return montarCicloDeVidaDoBanco(banco, { ambientes, repositorio, sessoes, modelo, ...(relogio && { relogio }) });
}

export interface ComandoRegistrado {
  via: "executar" | "lancar";
  comando: ComandoNoAmbiente;
}

/** Marca o que roda dentro de um Ambiente, para o espião não o contar como chamada direta. */
const dentroDeUmAmbiente = new AsyncLocalStorage<true>();

export class AmbienteFalso implements Ambiente {
  readonly registro: ComandoRegistrado[] = [];
  /** O teste liga para o sandbox "não responder": `sandboxCaiu()` passa a ser `true`. */
  sandboxCaido = false;
  private readonly hostLocal = new AmbienteHostLocal();
  readonly id = this.hostLocal.id;
  readonly processosMorremComOServico = this.hostLocal.processosMorremComOServico;
  readonly isolaAsVariaveisDoServico = this.hostLocal.isolaAsVariaveisDoServico;
  readonly escreveEmTodoOGitDoClone = this.hostLocal.escreveEmTodoOGitDoClone;
  readonly trazDependenciasInstaladas = this.hostLocal.trazDependenciasInstaladas;
  readonly temDockerProprio = this.hostLocal.temDockerProprio;

  executar(comando: ComandoNoAmbiente): Promise<SaidaDoComando> {
    this.registro.push({ via: "executar", comando });
    return dentroDeUmAmbiente.run(true, () => this.hostLocal.executar(comando));
  }

  lancar(comando: ComandoNoAmbiente): ProcessoNoAmbiente {
    this.registro.push({ via: "lancar", comando });
    return dentroDeUmAmbiente.run(true, () => this.hostLocal.lancar(comando));
  }

  sinalizar(identificador: IdentificadorDoProcesso, sinal: NodeJS.Signals): Promise<void> {
    return this.hostLocal.sinalizar(identificador, sinal);
  }

  sandboxCaiu(): Promise<boolean> {
    return this.sandboxCaido ? Promise.resolve(true) : this.hostLocal.sandboxCaiu();
  }

  caminhoNoAmbiente(caminhoNoHost: string): string {
    return this.hostLocal.caminhoNoAmbiente(caminhoNoHost);
  }

  abrigarProcesso(): void {
    this.hostLocal.abrigarProcesso();
  }
}

/**
 * O host local fazendo de Ambiente que já traz as dependências instaladas (a microvm da imagem por hash): o
 * `/dependencias` dos comandos é, aqui, a pasta dada.
 */
export class AmbienteComDependencias extends AmbienteHostLocal {
  override readonly trazDependenciasInstaladas = true;
  readonly #pastaDasDependencias: string;
  constructor(pastaDasDependencias: string) {
    super();
    this.#pastaDasDependencias = pastaDasDependencias;
  }
  override executar(comando: ComandoNoAmbiente): Promise<SaidaDoComando> {
    return super.executar({
      ...comando,
      programa: comando.programa.replaceAll("/dependencias", this.#pastaDasDependencias),
    });
  }
}

export class AmbienteComDockerProprio extends AmbienteHostLocal {
  override readonly temDockerProprio = true;
}

export interface ProcessoForaDoAmbiente {
  programa: string;
  argumentos: readonly string[];
  cwd: string | undefined;
}

/**
 * Passa a registrar cada `spawn` que não vem de um `AmbienteFalso`: é o que `infra/processo.ts` faz quando um chamador
 * o usa direto. `parar` devolve o `spawn` original.
 */
export function espiarProcessosForaDoAmbiente(): { chamadas: ProcessoForaDoAmbiente[]; parar(): void } {
  const moduloChildProcess = createRequire(import.meta.url)("node:child_process") as { spawn: typeof spawn };
  const spawnOriginal = moduloChildProcess.spawn;
  const chamadas: ProcessoForaDoAmbiente[] = [];
  moduloChildProcess.spawn = ((programa: string, argumentos: readonly string[], opcoes?: { cwd?: string }) => {
    if (!dentroDeUmAmbiente.getStore()) chamadas.push({ programa, argumentos, cwd: opcoes?.cwd });
    return (spawnOriginal as (...entrada: unknown[]) => unknown)(programa, argumentos, opcoes);
  }) as typeof spawn;
  syncBuiltinESMExports();
  return {
    chamadas,
    parar() {
      moduloChildProcess.spawn = spawnOriginal;
      syncBuiltinESMExports();
    },
  };
}

/**
 * Monta a gestão de Ambientes de verdade (com a conferência da subida, se a Configuração for `microvm`) e a liga aos
 * módulos até o fim do teste, que a para e volta à gestão dos testes.
 */
export async function ligarGestaoDeAmbientesDoTeste(
  t: TestContext,
  montagem: Omit<MontagemDaGestaoDeAmbientes, "registrarErro">,
): Promise<GestaoDeAmbientes> {
  const gestao = await montarGestaoDeAmbientes({ ...montagem, registrarErro: noLog });
  ligarGestaoDeAmbientesNosModulos(gestao);
  t.after(async () => {
    ligarGestaoDeAmbientesNosModulos();
    await gestao.parar();
  });
  return gestao;
}
