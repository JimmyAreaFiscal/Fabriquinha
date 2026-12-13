/**
 * A entrega da memória da persona ao agente: a pasta `memoria/` da execução é recriada a cada execução com a versão
 * atual de cada arquivo, e o que o agente alterou nela na execução anterior não volta.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { listarMemoriaDaPersona } from "./memoria_da_persona.ts";

/** Um arquivo entregue: o nome e a primeira linha não vazia do conteúdo. */
interface EntradaDoIndiceDaMemoria {
  nome: string;
  primeiraLinha: string;
}

const primeiraLinhaNaoVazia = (conteudo: string): string =>
  conteudo
    .split("\n")
    .map((linha) => linha.trim())
    .find((linha) => linha !== "") ?? "";

/**
 * Recria `<pastaDaExecucao>/memoria/` com os arquivos atuais da persona e devolve o índice deles; sem arquivos, a pasta
 * não existe e o índice é vazio.
 */
export function entregarMemoriaDaPersona(
  banco: DatabaseSync,
  personaId: number,
  pastaDaExecucao: string,
): EntradaDoIndiceDaMemoria[] {
  const pastaDaMemoria = join(pastaDaExecucao, "memoria");
  rmSync(pastaDaMemoria, { recursive: true, force: true });
  const arquivos = listarMemoriaDaPersona(banco, personaId);
  if (arquivos.length === 0) return [];
  mkdirSync(pastaDaMemoria, { recursive: true });
  return arquivos.map(({ arquivo, conteudo }) => {
    writeFileSync(join(pastaDaMemoria, arquivo), conteudo);
    return { nome: arquivo, primeiraLinha: primeiraLinhaNaoVazia(conteudo) };
  });
}
