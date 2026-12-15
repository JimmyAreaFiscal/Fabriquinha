/**
 * A entrega da memória da persona ao agente: a pasta `memoria/` da execução é recriada a cada execução com a versão
 * atual de cada arquivo e, havendo entradas pendentes, o `pendentes.md` com elas; o que o agente alterou nela na
 * execução anterior não volta.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { ItemEntregue } from "../../harness/publico.ts";
import { buscarPersona } from "../../personas/publico.ts";
import type { EntradaDaMemoria } from "../nucleo/entrada.ts";
import { ARQUIVO_DA_MEMORIA, modeloVazioDaMemoria } from "../nucleo/memoria.ts";
import { listarMemoriaDaPersona } from "./memoria_da_persona.ts";
import { listarEntradasDaPersona } from "./registro_de_entradas.ts";

export const ARQUIVO_DAS_PENDENTES = "pendentes.md";
const TITULO_DAS_PENDENTES = "# Entradas pendentes de reprocessamento";

/** Um arquivo entregue: o nome e a primeira linha não vazia do conteúdo. */
interface EntradaDoIndiceDaMemoria extends ItemEntregue {
  primeiraLinha: string;
}

const primeiraLinhaNaoVazia = (conteudo: string): string =>
  conteudo
    .split("\n")
    .map((linha) => linha.trim())
    .find((linha) => linha !== "") ?? "";

const enderecoDaEntrada = ({ demanda_id, rodada_id, ticket_id }: EntradaDaMemoria): string =>
  ticket_id === undefined
    ? rodada_id === undefined
      ? demanda_id
      : `${demanda_id}.R${String(rodada_id)}`
    : `${demanda_id}.T${String(ticket_id)}`;

const conteudoDasPendentes = (pendentes: readonly EntradaDaMemoria[]): string =>
  [
    TITULO_DAS_PENDENTES,
    "",
    ...pendentes.map((entrada) => `- ${entrada.fonte} em ${enderecoDaEntrada(entrada)}: ${entrada.texto}`),
    "",
  ].join("\n");

/**
 * Recria `<pastaDaExecucao>/memoria/` com os arquivos atuais da persona e devolve o índice deles; sem arquivos, a pasta
 * não existe e o índice é vazio. Com `comModeloVazio`, a memória sem arquivos recebe o `memoria.md` modelo. As entradas
 * pendentes da persona entram em `pendentes.md`, depois dos arquivos.
 */
export function entregarMemoriaDaPersona(
  banco: DatabaseSync,
  personaId: number,
  pastaDaExecucao: string,
  comModeloVazio = false,
): EntradaDoIndiceDaMemoria[] {
  const pastaDaMemoria = join(pastaDaExecucao, "memoria");
  rmSync(pastaDaMemoria, { recursive: true, force: true });
  const arquivos = listarMemoriaDaPersona(banco, personaId).map(({ arquivo, conteudo }) => ({ arquivo, conteudo }));
  const persona = comModeloVazio && arquivos.length === 0 ? buscarPersona(banco, personaId) : undefined;
  if (persona !== undefined)
    arquivos.push({ arquivo: ARQUIVO_DA_MEMORIA, conteudo: modeloVazioDaMemoria(persona.nome) });
  const pendentes = listarEntradasDaPersona(banco, personaId).filter(
    (entrada) => entrada.reprocessamento_id === undefined,
  );
  if (pendentes.length > 0)
    arquivos.push({ arquivo: ARQUIVO_DAS_PENDENTES, conteudo: conteudoDasPendentes(pendentes) });
  if (arquivos.length === 0) return [];
  mkdirSync(pastaDaMemoria, { recursive: true });
  return arquivos.map(({ arquivo, conteudo }) => {
    writeFileSync(join(pastaDaMemoria, arquivo), conteudo);
    return { nome: arquivo, primeiraLinha: primeiraLinhaNaoVazia(conteudo) };
  });
}
