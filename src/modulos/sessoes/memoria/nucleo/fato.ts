/**
 * O fato da memória da persona: o que aconteceu, o resultado, a conclusão que a persona tirou e a justificativa, com a
 * origem (persona, demanda, ticket, execução e instante). Fonte única: o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { Id, Instante } from "../../../../shared/nucleo/primitivos.ts";

export const LIMITE_DE_FATOS_LEMBRADOS = 5;

const TextoDoFato = z.string().trim().min(1, "o texto do fato não pode ser vazio");

/** O que quem grava informa; o número do fato nasce do armazenamento e o fato nasce ativo. */
export const NovoFato = z.object({
  persona_id: Id,
  fato: TextoDoFato,
  resultado: TextoDoFato,
  conclusao: TextoDoFato,
  justificativa: TextoDoFato,
  demanda_id: z.string().min(1),
  ticket_id: Id.optional(),
  execucao_id: z.string().min(1).optional(),
  em: Instante,
});
export type NovoFato = z.infer<typeof NovoFato>;

/** O que a persona decidiu sobre os fatos semelhantes ao novo. */
export const EscolhaSobreSemelhantes = z.object({
  substitui: z.array(Id).default([]),
  distinto_de: z.array(Id).default([]),
});
export type EscolhaSobreSemelhantes = z.input<typeof EscolhaSobreSemelhantes>;

/** O que a consulta devolve de cada fato parecido com a situação. */
export interface FatoLembrado {
  id: number;
  fato: string;
  resultado: string;
  conclusao: string;
}

/** A lembrança: o fato devolvido por uma consulta, na demanda e na execução que o usaram. */
export interface LembrancaDoFato {
  fato_id: number;
  demanda_id: string;
  execucao_id: string;
  da_reflexao: boolean;
  em: string;
}

export const textoComparavelDoFato = ({ fato, conclusao }: Pick<FatoLembrado, "fato" | "conclusao">): string =>
  `${fato} ${conclusao}`;
