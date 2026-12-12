import { z } from "zod";
import { TipoEvidencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import {
  CLASSES_DE_ARTEFATO,
  problemaNoEventoDeArtefato,
  TIPO_DE_ARTEFATO_PR,
} from "../../../../modulos/interacao/publico.ts";

const Texto = z.string().min(1);

/**
 * O corpo de `POST /api/interacao/eventos`: a abertura ou o fim do artefato que o Auditor abriu na página da demanda. O
 * projeto e o instante são do servidor; o artefato inválido (PR com fim, anexo onde não cabe) é recusado com 422.
 */
export const NovoEventoDeArtefato = z
  .strictObject({
    tipo: z.enum(["abertura_de_artefato", "fim_de_artefato"]),
    demanda: Texto,
    tipoDeArtefato: z.union([TipoEvidencia, z.literal(TIPO_DE_ARTEFATO_PR)]),
    ticket: Texto.optional(),
    rodada: Texto.optional(),
    anexo: Texto.optional(),
    classe: z.enum(CLASSES_DE_ARTEFATO),
  })
  .check((contexto) => {
    const message = problemaNoEventoDeArtefato(contexto.value);
    if (message !== undefined) contexto.issues.push({ code: "custom", message, input: contexto.value });
  });
export type NovoEventoDeArtefato = z.infer<typeof NovoEventoDeArtefato>;
