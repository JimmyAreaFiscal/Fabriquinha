/**
 * As rotas das personas: listar, criar, ver com o histórico, alterar por PATCH e o rosto ilustrado. A regra é do cadastro de Sessões; a
 * rota só traduz o corpo inválido em 400.
 */
import { z } from "zod";
import {
  AlteracaoDaPersona,
  alterarPersona,
  criarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  listarPersonas,
  Modelo,
  NovaPersona,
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
    operacao: { nome: "persona listar", descricao: "Personas cadastradas" },
    tratar: ({ banco }) => listarPersonas(banco),
    resposta: ListaDePersonas,
  },
  {
    metodo: "POST",
    caminho: "/api/personas",
    operacao: { nome: "persona criar", descricao: "Cria uma persona", corpo: NovaPersona },
    tratar: async ({ banco, corpo }) => {
      await recusarModeloDoCorpoForaDoPi(banco, corpo);
      return responderCorpoInvalidoCom400(() => criarPersona(banco, corpo));
    },
    resposta: Persona,
  },
  {
    metodo: "GET",
    caminho: "/api/personas/:id",
    operacao: { nome: "persona ver", descricao: "Uma persona com o histórico" },
    tratar: ({ banco, params }) => lerPersona(banco, IdDoCaminho.parse(params.id)),
    resposta: PersonaComHistorico,
  },
  {
    metodo: "PATCH",
    caminho: "/api/personas/:id",
    operacao: {
      nome: "persona alterar",
      descricao: "Altera os campos informados de uma persona",
      corpo: AlteracaoDaPersona,
    },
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
    operacao: { nome: "persona rosto", descricao: "Rosto ilustrado da persona em SVG" },
    tratar: rostoDaPersona,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/rosto",
    operacao: { nome: "persona trocar-rosto", descricao: "Gera outro rosto para a persona" },
    tratar: ({ banco, params }) => {
      gerarOutroRostoDaPersona(banco, IdDoCaminho.parse(params.id));
    },
    resposta: SemCorpoEmJson,
  },
];
