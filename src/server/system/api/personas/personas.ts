/**
 * As rotas das personas: listar, criar, ver com o histórico, alterar por PATCH e o rosto ilustrado. A regra é do cadastro de Sessões; a
 * rota só traduz o corpo inválido em 400.
 */
import { z } from "zod";
import {
  alterarPersona,
  criarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  listarPersonas,
  Modelo,
  Persona,
  sementeDoRostoDaPersona,
  svgDoRostoDaPersona,
} from "../../../../modulos/sessoes/publico.ts";
import { ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { recusarModeloForaDoPi } from "../modelo_do_pi.ts";
import { IdDoCaminho, type Pedido, type Rota, SemCorpoEmJson } from "../rotas.ts";

export function responderCorpoInvalidoCom400<T>(funcaoQueValidaOCorpo: () => T): T {
  try {
    return funcaoQueValidaOCorpo();
  } catch (erro) {
    if (erro instanceof z.ZodError) throw new ErroHttp(400, z.prettifyError(erro));
    throw erro;
  }
}

const CorpoComModelo = z.object({ modelo: Modelo.optional() });

const recusarModeloDoCorpoForaDoPi = (banco: Pedido["banco"], corpo: unknown): Promise<void> =>
  recusarModeloForaDoPi(banco, [responderCorpoInvalidoCom400(() => CorpoComModelo.parse(corpo)).modelo]);

/** `GET /api/personas/:id/rosto.svg`: o rosto da persona; o ETag é a semente, então a troca de rosto invalida a cópia. */
function rostoDaPersona({ banco, params, cabecalhos, resposta }: Parameters<Rota["tratar"]>[0]): void {
  const semente = sementeDoRostoDaPersona(banco, IdDoCaminho.parse(params.id));
  const etag = `"${semente}"`;
  const cabecalhosDoRosto = { ETag: etag, "Cache-Control": "no-cache" };
  if (cabecalhos["if-none-match"] === etag) resposta.writeHead(304, cabecalhosDoRosto).end();
  else
    resposta
      .writeHead(200, { ...cabecalhosDoRosto, "Content-Type": "image/svg+xml" })
      .end(svgDoRostoDaPersona(semente));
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
    tratar: async ({ banco, corpo }) => {
      await recusarModeloDoCorpoForaDoPi(banco, corpo);
      return responderCorpoInvalidoCom400(() => criarPersona(banco, corpo));
    },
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
    tratar: async ({ banco, params, corpo, relogio }) => {
      await recusarModeloDoCorpoForaDoPi(banco, corpo);
      return responderCorpoInvalidoCom400(() =>
        alterarPersona(banco, IdDoCaminho.parse(params.id), corpo, relogio.agora()),
      );
    },
    resposta: Persona,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id/rosto.svg",
    tratar: rostoDaPersona,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/rosto",
    tratar: ({ banco, params }) => {
      gerarOutroRostoDaPersona(banco, IdDoCaminho.parse(params.id));
    },
    resposta: SemCorpoEmJson,
  },
];
