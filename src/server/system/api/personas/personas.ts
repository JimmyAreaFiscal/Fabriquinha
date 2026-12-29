/**
 * As rotas das personas: listar por situação, criar, ver com o histórico, alterar por PATCH, deletar, restaurar e o rosto
 * ilustrado. A regra é do cadastro de Sessões e a das alocações é de Demandas; a rota só as junta numa transação.
 */
import { z } from "zod";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import {
  AlteracaoDaPersona,
  alterarPersona,
  criarPersona,
  deletarPersona,
  gerarOutroRostoDaPersona,
  lerPersona,
  listarPersonas,
  Modelo,
  NovaPersona,
  Persona,
  recusarPersonaDeletada,
  restaurarPersona,
  sementeDoRostoDaPersona,
  svgDoRostoDaPersona,
} from "../../../../modulos/sessoes/publico.ts";
import { ConsultaDasPersonas, DelecaoDaPersona, ListaDePersonas, PersonaComHistorico } from "../contrato/personas.ts";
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

function personasDaSituacao({ banco, demandas, query }: Pedido): ListaDePersonas {
  const { situacao } = responderCorpoInvalidoCom400(() =>
    ConsultaDasPersonas.parse({ situacao: query.get("situacao") ?? undefined }),
  );
  return listarPersonas(banco)
    .filter(({ deletada_em }) => (deletada_em !== undefined) === (situacao === "deletadas"))
    .map((persona) => ({ ...persona, padrao_de: demandas.etapasDeQueAPersonaEhPadrao(persona.id) }));
}

function deletarESubstituirNasAlocacoes({ banco, demandas, params, corpo, relogio }: Pedido): void {
  const id = IdDoCaminho.parse(params.id);
  const { substituta_id } = responderCorpoInvalidoCom400(() => DelecaoDaPersona.parse(corpo ?? {}));
  escrever(banco, () => {
    deletarPersona(banco, id, relogio.agora(), substituta_id);
    demandas.substituirPersona(id, substituta_id);
  });
}

function avisoDaDelecao({ banco, demandas, params }: Pedido): string {
  const id = IdDoCaminho.parse(params.id);
  const { nome } = lerPersona(banco, id);
  const onde = demandas
    .alocacoesDaPersona(id)
    .map(({ projeto, lugares }) => `projeto ${projeto} (${lugares.join(", ")})`)
    .join("; ");
  return `a persona ${nome} será deletada; ${onde ? `alocada em: ${onde}` : "não está alocada"}`;
}

export const ROTAS_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas",
    operacao: {
      nome: "persona listar",
      descricao: "Personas ativas ou deletadas, com as etapas de que cada uma é a padrão",
      consulta: ConsultaDasPersonas,
    },
    tratar: personasDaSituacao,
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
      const id = IdDoCaminho.parse(params.id);
      recusarPersonaDeletada(banco, id);
      await recusarModeloDoCorpoForaDoPi(banco, corpo);
      return responderCorpoInvalidoCom400(() => alterarPersona(banco, id, corpo, relogio.agora()));
    },
    resposta: Persona,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/deletar",
    operacao: {
      nome: "persona deletar",
      descricao: "Deleta a persona e passa as alocações dela à substituta",
      corpo: DelecaoDaPersona,
      confirmacao: avisoDaDelecao,
    },
    tratar: deletarESubstituirNasAlocacoes,
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/restaurar",
    operacao: { nome: "persona restaurar", descricao: "Restaura uma persona deletada" },
    tratar: ({ banco, params }) => {
      restaurarPersona(banco, IdDoCaminho.parse(params.id));
    },
    resposta: SemCorpoEmJson,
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
      const id = IdDoCaminho.parse(params.id);
      recusarPersonaDeletada(banco, id);
      gerarOutroRostoDaPersona(banco, id);
    },
    resposta: SemCorpoEmJson,
  },
];
