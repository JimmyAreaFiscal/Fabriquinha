/**
 * A entrada bruta da memória da persona: o que reprovou o trabalho dela, o que ela aprendeu ou o feedback que o usuário
 * deu a um artefato dela, guardado como aconteceu
 * até um reprocessamento o incorporar. Fonte única: o schema gera o tipo e valida em runtime (D2).
 */
import { z } from "zod";
import { Id, Instante } from "../../../../shared/nucleo/primitivos.ts";

const FonteDaEntradaDaMemoria = z.enum(["reprovacao_gate", "reprovacao_tecnica", "aprendizado", "feedback"]);

/** O que o feedback do usuário pode apontar: o commit do ticket, a decisão do agente, a evidência do agente ou a resposta automática. */
const TipoDeArtefatoDoFeedback = z.enum(["commit", "decisao", "evidencia", "resposta"]);

export const TextoDaEntradaDaMemoria = z.string().trim().min(1, "o texto da entrada da memória não pode ser vazio");

/**
 * O que quem registra informa; o número da entrada e o reprocessamento que a incorpora nascem do armazenamento. Só a
 * entrada de feedback tem o artefato de origem, e ela sempre o tem.
 */
export const NovaEntradaDaMemoria = z
  .object({
    persona_id: Id,
    fonte: FonteDaEntradaDaMemoria,
    texto: TextoDaEntradaDaMemoria,
    demanda_id: z.string().min(1),
    rodada_id: Id.optional(),
    ticket_id: Id.optional(),
    execucao_id: z.string().min(1).optional(),
    artefato_tipo: TipoDeArtefatoDoFeedback.optional(),
    artefato_id: z.string().min(1).optional(),
    em: Instante,
  })
  .refine(
    ({ fonte, artefato_tipo, artefato_id }) =>
      (fonte === "feedback") === (artefato_tipo !== undefined) &&
      (artefato_tipo === undefined) === (artefato_id === undefined),
    "só a entrada de feedback leva o tipo e o id do artefato, e ela leva os dois",
  );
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
