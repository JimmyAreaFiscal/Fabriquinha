import { z } from "zod";

/** Adicionado, modificado, removido ou renomeado (F5 §7). */
export const StatusArquivo = z.enum(["A", "M", "D", "R"]);
export type StatusArquivo = z.infer<typeof StatusArquivo>;

export interface ArquivoCommit {
  caminho: string;
  /** Só em renomeação. */
  caminhoAnterior?: string;
  status: StatusArquivo;
  /** `null` em arquivo binário. */
  adicionadas: number | null;
  removidas: number | null;
}

/** O autor Git do commit do ticket: a persona que fez o trabalho. */
export interface AutorDoCommit {
  nome: string;
  email: string;
}

export interface Commit {
  sha: string;
  mensagem: string;
  em: string;
  arquivos: ArquivoCommit[];
  /** A persona que fez o ticket; ausente nos commits anteriores à atribuição por persona. */
  persona_id?: number;
}
