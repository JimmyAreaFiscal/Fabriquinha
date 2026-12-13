import type { RegrasDoDominio } from "../motor.ts";

const CAMADAS_DO_SHARED = new Set(["nucleo", "armazenamento", "infra"]);

export function moduloDoArquivoDoShared(caminhoEmShared: string): string {
  const [primeiro, ...resto] = caminhoEmShared.split("/");
  return primeiro !== undefined && CAMADAS_DO_SHARED.has(primeiro) && resto.length > 0 ? primeiro : "";
}

/** O relógio: `new Date(` só nele (e na composição). */
export const ARQUIVO_DO_RELOGIO = "shared/nucleo/relogio.ts";
/** O executor de comandos no host. */
export const ARQUIVO_DO_PROCESSO = "shared/infra/processo.ts";
const ARQUIVO_DO_WINDOWS = "shared/infra/plataforma/windows.ts";
const ARQUIVO_DO_POSIX = "shared/infra/plataforma/posix.ts";
/** As migrações congeladas: guardam o esquema do passado de todas as tabelas, fora da posse e da catraca de nomes de Etapa. */
export const PASTA_DO_HISTORICO_DO_ESQUEMA = "shared/armazenamento/migracoes/";
/**
 * As migrações dos domínios: como o histórico do esquema, citam a tabela mãe na chave estrangeira, os estados nos CHECK e
 * levam, uma vez, os dados de uma tabela antiga de outro dono à tabela nova.
 */
export const MIGRACOES_DOS_DOMINIOS = ["shared/armazenamento/configuracao_do_ambiente.ts"];

export const REGRAS_DO_SHARED: RegrasDoDominio = {
  dependeDe: [],
  subdominios: {},
  processoDoHost: {
    pastasLiberadas: [],
    importamChildProcess: [ARQUIVO_DO_PROCESSO, ARQUIVO_DO_POSIX, ARQUIVO_DO_WINDOWS],
    chamadoresDiretos: [],
  },
};
