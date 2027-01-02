import { readdirSync } from "node:fs";
import { join } from "node:path";
import { PACOTE } from "../../../../../shared/infra/isolamento_do_ambiente.ts";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";

const PASTA_DAS_EXTENSOES = join(PACOTE, "extensions");

/** As proteções e o Uso dos subagentes: toda sessão as carrega, e quem a pede não as desliga. */
const EXTENSOES_SEMPRE_LIGADAS: readonly string[] = [
  "guarda.ts",
  "tempo_limite.ts",
  "protecoes_dos_subagentes.ts",
  "uso_dos_subagentes.ts",
];

/** Os arquivos das extensões que a sessão carrega: as sempre ligadas e, sem repetir, as que quem pediu declarou. */
export const arquivosDasExtensoes = (declaradas: readonly string[]): string[] =>
  [...new Set([...EXTENSOES_SEMPRE_LIGADAS, ...declaradas])].map((nome) => join(PASTA_DAS_EXTENSOES, nome));

/** Recusa a extensão que não está no pacote do pi: o agente subiria sem o que quem pediu a sessão conta que ele tenha. */
export function exigirExtensoesDoPacote(declaradas: readonly string[]): void {
  const disponiveis = readdirSync(PASTA_DAS_EXTENSOES).filter((arquivo) => !arquivo.endsWith(".test.ts"));
  const desconhecida = declaradas.find((nome) => !disponiveis.includes(nome));
  if (desconhecida !== undefined)
    throw new ErroDeRegra(
      `a extensão "${desconhecida}" não existe no pacote do pi`,
      `declare uma destas: ${disponiveis.join(", ")}`,
    );
}
