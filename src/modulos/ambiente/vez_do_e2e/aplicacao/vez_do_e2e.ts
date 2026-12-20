import type { DatabaseSync } from "node:sqlite";
import { setTimeout as esperar } from "node:timers/promises";
import { type Relogio, instanteAntes, relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { entrarNaFilaOuRenovar, lerFila, type OcupanteDaVez, sairDaFila } from "../armazenamento/fila_do_e2e.ts";

/** A vez sem renovação há mais que isso é de uma execução que morreu e passa ao próximo da fila. */
const VALIDADE_DA_VEZ_MS = 2 * 60 * 1000;

interface TemposDaVez {
  /** De quanto em quanto tempo quem espera pergunta de novo, o que também renova a posição dele na fila. */
  esperaMs: number;
  /** De quanto em quanto tempo quem usa a vez a renova. */
  renovacaoMs: number;
}

const TEMPOS_PADRAO: TemposDaVez = { esperaMs: 2000, renovacaoMs: 30_000 };

interface RespostaDaVez {
  temAVez: boolean;
  /** Quem está com a vez; é quem pediu quando `temAVez`. */
  ocupante: OcupanteDaVez;
}

export class VezDoE2E {
  readonly #banco: DatabaseSync;
  readonly #relogio: Relogio;

  constructor(banco: DatabaseSync, relogio: Relogio = relogioDoSistema) {
    this.#banco = banco;
    this.#relogio = relogio;
  }

  /** Entra na fila do projeto na primeira chamada e renova a posição nas seguintes. */
  pedir(projeto: string, quem: OcupanteDaVez): RespostaDaVez {
    const agora = this.#relogio.agora();
    const ocupante = entrarNaFilaOuRenovar(this.#banco, projeto, quem, agora, instanteAntes(agora, VALIDADE_DA_VEZ_MS));
    return { temAVez: ocupante.ocupante === quem.ocupante && ocupante.origem === quem.origem, ocupante };
  }

  /** Para cada ticket que espera a vez do projeto, o ticket que a ocupa; só lê, sem entrar na fila. */
  quemOcupaAVezDeQuemEspera(projeto: string): Map<string, string> {
    const agora = this.#relogio.agora();
    const fila = lerFila(this.#banco, projeto, instanteAntes(agora, VALIDADE_DA_VEZ_MS));
    const [aFrente] = fila;
    if (aFrente === undefined) return new Map();
    return new Map(
      fila.filter(({ ocupante }) => ocupante !== aFrente.ocupante).map(({ ocupante }) => [ocupante, aFrente.ocupante]),
    );
  }

  liberar(projeto: string, quem: OcupanteDaVez): void {
    sairDaFila(this.#banco, projeto, quem);
  }
}

/** Espera a vez do e2e do projeto, roda `trabalho` renovando a vez e a libera ao fim, passe, falhe ou estoure. */
export async function comAVezDoE2E<T>(
  vez: VezDoE2E,
  projeto: string,
  quem: OcupanteDaVez,
  trabalho: () => Promise<T>,
  tempos: TemposDaVez = TEMPOS_PADRAO,
): Promise<T> {
  let renovador: NodeJS.Timeout | undefined;
  try {
    while (!vez.pedir(projeto, quem).temAVez) await esperar(tempos.esperaMs);
    renovador = setInterval(() => vez.pedir(projeto, quem), tempos.renovacaoMs);
    return await trabalho();
  } finally {
    clearInterval(renovador);
    vez.liberar(projeto, quem);
  }
}
