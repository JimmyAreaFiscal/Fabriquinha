/**
 * O contrato de `/api/personas`: a persona como a API a lê e o histórico das trocas dela. Só tipos e schemas.
 */
import { z } from "zod";
import { Persona } from "../../../../modulos/sessoes/publico.ts";

const AlteracaoDaPersonaRegistrada = z.object({
  campo: z.enum(["papel", "autor_git", "prompt_base", "modelo", "effort"]),
  valor_anterior: z.string(),
  valor_novo: z.string(),
  alterada_em: z.string(),
});

/** `GET /api/personas`: as personas na ordem em que foram cadastradas. */
export const ListaDePersonas = z.array(Persona);
export type ListaDePersonas = z.infer<typeof ListaDePersonas>;

/** `GET /api/personas/:id`: a persona com as trocas dela, da mais antiga à mais recente. */
export const PersonaComHistorico = Persona.extend({ historico: z.array(AlteracaoDaPersonaRegistrada) });
export type PersonaComHistorico = z.infer<typeof PersonaComHistorico>;
