import { z } from "zod";
import { TipoEvidencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import {
  CLASSES_DE_ARTEFATO,
  PAGINAS_VISITAVEIS,
  problemaNaVisitaDeTela,
  problemaNoEventoDeArtefato,
  TIPO_DE_ARTEFATO_PR,
  TIPOS_DE_ELEMENTO_CLICADO,
} from "../../../../modulos/interacao/publico.ts";

const Texto = z.string().min(1);

/**
 * A abertura ou o fim do artefato que o Auditor abriu na página da demanda. O projeto e o instante são do servidor; o
 * artefato inválido (PR com fim, anexo onde não cabe) é recusado com 422.
 */
const NovoEventoDeArtefato = z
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

const ContextoDaVisita = { visita: Texto, projeto: Texto.optional(), demanda: Texto.optional() };

/**
 * A visita à página, o clique num elemento interativo e o fim da visita, ligados pelo id da visita que o cliente gera. O
 * clique guarda só o tipo do elemento, nunca o texto. O instante é do servidor; a demanda traz o projeto dela, e a visita
 * que contradiz a página (global com projeto, demanda sem demanda) é recusada com 422.
 */
const EventosDeVisita = [
  z
    .strictObject({ tipo: z.literal("visita_de_tela"), pagina: z.enum(PAGINAS_VISITAVEIS), ...ContextoDaVisita })
    .check((contexto) => {
      const message = problemaNaVisitaDeTela(contexto.value);
      if (message !== undefined) contexto.issues.push({ code: "custom", message, input: contexto.value });
    }),
  z.strictObject({
    tipo: z.literal("clique_na_visita"),
    elemento: z.enum(TIPOS_DE_ELEMENTO_CLICADO),
    ...ContextoDaVisita,
  }),
  z.strictObject({ tipo: z.literal("fim_da_visita"), ...ContextoDaVisita }),
] as const;

/** O corpo de `POST /api/interacao/eventos`: um evento de artefato ou de visita. */
export const NovoEventoDeInteracao = z.discriminatedUnion("tipo", [NovoEventoDeArtefato, ...EventosDeVisita]);
export type NovoEventoDeInteracao = z.infer<typeof NovoEventoDeInteracao>;
