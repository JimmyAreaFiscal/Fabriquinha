import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import protecoesDosSubagentes, {
  type CarregadorDeExtensoes,
  incluirProtecoesNosCarregadores,
  PROTECOES,
} from "./protecoes_dos_subagentes.ts";

type Carregadas = ReturnType<CarregadorDeExtensoes["getExtensions"]>;

const DO_AUDITOR = "/home/auditor/.pi/agent/extensions/context.ts";

function classeDoCarregador(naoCarrega: readonly string[] = []) {
  return class Carregador implements CarregadorDeExtensoes {
    additionalExtensionPaths: string[] = [];
    extensionsOverride: CarregadorDeExtensoes["extensionsOverride"];
    opcoesRecebidas: unknown;
    #carregadas: Carregadas = { extensions: [] };

    constructor(filtro?: (carregadas: Carregadas) => Carregadas) {
      this.extensionsOverride = filtro;
    }

    getExtensions(): Carregadas {
      return this.#carregadas;
    }

    reload(opcoes?: unknown): Promise<void> {
      this.opcoesRecebidas = opcoes;
      const extensions = [...this.additionalExtensionPaths, DO_AUDITOR]
        .filter((path) => !naoCarrega.includes(path))
        .map((path) => ({ path }));
      this.#carregadas = this.extensionsOverride?.({ extensions }) ?? { extensions };
      return Promise.resolve();
    }
  };
}

const caminhosDe = (carregador: CarregadorDeExtensoes): string[] =>
  carregador.getExtensions().extensions.map(({ path }) => path);

test("o carregador do subagente ganha a guarda e o tempo_limite, e mantém as extensões do Auditor", async () => {
  const Carregador = classeDoCarregador();
  incluirProtecoesNosCarregadores(Carregador.prototype);
  const carregador = new Carregador();
  await carregador.reload({ motivo: "teste" });
  assert.deepEqual(
    PROTECOES.map((caminho) => caminho.split(/[\\/]/).at(-1)),
    ["guarda.ts", "tempo_limite.ts"],
  );
  assert.deepEqual(caminhosDe(carregador), [...PROTECOES, DO_AUDITOR]);
  assert.deepEqual(carregador.opcoesRecebidas, { motivo: "teste" });
});

test("o subagente que restringe as próprias extensões não tira as proteções nem as repete", async () => {
  const Carregador = classeDoCarregador();
  incluirProtecoesNosCarregadores(Carregador.prototype);
  const semNenhuma = new Carregador(() => ({ extensions: [] }));
  const comTodas = new Carregador((carregadas) => carregadas);
  await semNenhuma.reload();
  await comTodas.reload();
  assert.deepEqual(caminhosDe(semNenhuma), PROTECOES);
  assert.deepEqual(caminhosDe(comTodas), [...PROTECOES, DO_AUDITOR]);
});

test("sem uma das proteções, o subagente não nasce e o agente sabe o que fazer", async () => {
  const [guarda = ""] = PROTECOES;
  const Carregador = classeDoCarregador([guarda]);
  incluirProtecoesNosCarregadores(Carregador.prototype);
  await assert.rejects(new Carregador().reload(), {
    message: `o subagente não pode rodar sem as proteções da Fabriquinha (${guarda}); faça o trabalho sem subagente`,
  });
});

test("a extensão protege a classe de carregador que o pi exporta", async () => {
  const Carregador = classeDoCarregador();
  Object.assign(globalThis, { CarregadorDoPiFalso: Carregador });
  const ganchos = registerHooks({
    resolve: (especificador, contexto, proximo) =>
      especificador === "@earendil-works/pi-coding-agent"
        ? {
            url: "data:text/javascript,export const DefaultResourceLoader = globalThis.CarregadorDoPiFalso;",
            shortCircuit: true,
          }
        : proximo(especificador, contexto),
  });
  try {
    await protecoesDosSubagentes();
  } finally {
    ganchos.deregister();
    Reflect.deleteProperty(globalThis, "CarregadorDoPiFalso");
  }
  const carregador = new Carregador();
  await carregador.reload();
  assert.deepEqual(caminhosDe(carregador), [...PROTECOES, DO_AUDITOR]);
});
