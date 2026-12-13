/**
 * As rotas das personas: listar, criar, ver com o histórico e alterar por PATCH. A regra é do cadastro de Sessões; a
 * rota só traduz o corpo inválido em 400.
 */
import { z } from "zod";
import {
  alterarPersona,
  criarPersona,
  lerPersona,
  listarPersonas,
  Persona,
} from "../../../../modulos/sessoes/publico.ts";
import { ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Rota } from "../rotas.ts";

export function responderCorpoInvalidoCom400<T>(funcaoQueValidaOCorpo: () => T): T {
  try {
    return funcaoQueValidaOCorpo();
  } catch (erro) {
    if (erro instanceof z.ZodError) throw new ErroHttp(400, z.prettifyError(erro));
    throw erro;
  }
}

export const ROTAS_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas",
    tratar: ({ banco }) => listarPersonas(banco),
    resposta: ListaDePersonas,
  },
  {
    metodo: "POST",
    caminho: "/api/personas",
    tratar: ({ banco, corpo }) => responderCorpoInvalidoCom400(() => criarPersona(banco, corpo)),
    resposta: Persona,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id",
    tratar: ({ banco, params }) => lerPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: PersonaComHistorico,
  },
  {
    metodo: "PATCH",
    caminho: "/api/personas/:id",
    tratar: ({ banco, params, corpo, relogio }) =>
      responderCorpoInvalidoCom400(() => alterarPersona(banco, IdDoCaminho.parse(params.id), corpo, relogio.agora())),
    resposta: Persona,
  },
];
