/**
 * A entrada bruta da memória da persona: o que reprovou o trabalho dela ou o que ela aprendeu, guardado como aconteceu
 * até um reprocessamento o incorporar. Fonte única: o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { Id, Instante } from "../../../../shared/nucleo/primitivos.ts";

const FonteDaEntradaDaMemoria = z.enum(["reprovacao_gate", "reprovacao_tecnica", "aprendizado"]);

/** O que quem registra informa; o número da entrada e o reprocessamento que a incorpora nascem do armazenamento. */
export const NovaEntradaDaMemoria = z.object({
  persona_id: Id,
  fonte: FonteDaEntradaDaMemoria,
  texto: z.string().trim().min(1, "o texto da entrada da memória não pode ser vazio"),
  demanda_id: z.string().min(1),
  rodada_id: Id.optional(),
  ticket_id: Id.optional(),
  execucao_id: z.string().min(1).optional(),
  em: Instante,
});
export type NovaEntradaDaMemoria = z.infer<typeof NovaEntradaDaMemoria>;

/** Uma entrada gravada; `reprocessamento_id` ausente é a entrada pendente. */
export type EntradaDaMemoria = NovaEntradaDaMemoria & { id: number; reprocessamento_id?: number };

/** Um reprocessamento da memória da persona; a falha traz o motivo, e o sucesso não. */
export interface ReprocessamentoDaMemoria {
  id: number;
  persona_id: number;
  demanda_id: string;
  execucao_id?: string;
  resultado: "sucesso" | "falha";
  motivo?: string;
  em: string;
}
