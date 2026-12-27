/**
 * Extensão `protecoes_dos_subagentes` do pacote `pi-fabriquinha`: o carregador de cada subagente só descobre as extensões
 * da configuração do Auditor, e as que a Fabriquinha passa por `-e` ficam de fora. Os subagentes rodam no processo do
 * agente principal e usam a mesma classe `DefaultResourceLoader` do pi, então a extensão soma a `guarda` e o
 * `tempo_limite` ao que ela carrega, também no subagente que restringe as próprias extensões. Se alguma não carregar, o
 * subagente não nasce: é melhor o agente receber o erro do que delegar a quem roda sem proteção.
 */

import { fileURLToPath } from "node:url";

const PACOTE_DO_PI = ["@earendil-works", "pi-coding-agent"].join("/");

export const PROTECOES: readonly string[] = ["guarda.ts", "tempo_limite.ts"].map((arquivo) =>
  fileURLToPath(new URL(arquivo, import.meta.url)),
);

interface ExtensoesCarregadas {
  extensions: { path: string }[];
}

/** O pedaço do `DefaultResourceLoader` do pi que a extensão usa. */
export interface CarregadorDeExtensoes {
  additionalExtensionPaths: string[];
  extensionsOverride?: ((carregadas: ExtensoesCarregadas) => ExtensoesCarregadas) | undefined;
  getExtensions(): ExtensoesCarregadas;
  reload: (this: CarregadorDeExtensoes, opcoes?: unknown) => Promise<void>;
}

const ehProtecao = ({ path }: { path: string }): boolean => PROTECOES.includes(path);

/** O `filtro` do subagente, sem poder tirar as proteções. */
const filtroQueMantemAsProtecoes =
  (filtro: (carregadas: ExtensoesCarregadas) => ExtensoesCarregadas) =>
  (carregadas: ExtensoesCarregadas): ExtensoesCarregadas => {
    const filtradas = filtro(carregadas);
    return {
      ...filtradas,
      extensions: [
        ...carregadas.extensions.filter(ehProtecao),
        ...filtradas.extensions.filter((extensao) => !ehProtecao(extensao)),
      ],
    };
  };

/** Faz todo carregador criado a partir de agora incluir as proteções e falhar se alguma não carregar. */
export function incluirProtecoesNosCarregadores(prototipo: CarregadorDeExtensoes): void {
  const recarregarSemProtecoes = prototipo.reload;
  prototipo.reload = async function (this: CarregadorDeExtensoes, opcoes?: unknown): Promise<void> {
    this.additionalExtensionPaths = [...PROTECOES, ...this.additionalExtensionPaths];
    if (this.extensionsOverride) this.extensionsOverride = filtroQueMantemAsProtecoes(this.extensionsOverride);
    await recarregarSemProtecoes.call(this, opcoes);
    const caminhosCarregados = this.getExtensions().extensions.map(({ path }) => path);
    const ausentes = PROTECOES.filter((protecao) => !caminhosCarregados.includes(protecao));
    if (ausentes.length > 0)
      throw new Error(
        `o subagente não pode rodar sem as proteções da Fabriquinha (${ausentes.join(", ")}); faça o trabalho sem subagente`,
      );
  };
}

export default async function protecoesDosSubagentes(): Promise<void> {
  const { DefaultResourceLoader } = (await import(PACOTE_DO_PI)) as {
    DefaultResourceLoader: { prototype: CarregadorDeExtensoes };
  };
  incluirProtecoesNosCarregadores(DefaultResourceLoader.prototype);
}
