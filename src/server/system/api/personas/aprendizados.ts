import { z } from "zod";
import {
  arquivarFatoPeloUsuario,
  desfazerAprendizadoDaPersona,
  listarAprendizadosDaPersona,
  recusarPersonaDeletada,
} from "../../../../modulos/sessoes/publico.ts";
import { PaginaDeAprendizados, PaginaDeAprendizadosDaPersona } from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Rota, SemCorpoEmJson } from "../rotas.ts";

const ConsultaDosAprendizados = z.object({ pagina: PaginaDeAprendizados });

function paginaDaConsulta(valor: string | null): number {
  const resultado = PaginaDeAprendizados.safeParse(valor ?? undefined);
  if (!resultado.success) throw new ErroHttp(400, z.prettifyError(resultado.error));
  return resultado.data;
}

export const ROTAS_DOS_APRENDIZADOS_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas/:id/aprendizados",
    operacao: {
      nome: "persona aprendizados",
      descricao: "Aprendizados da persona, por página",
      consulta: ConsultaDosAprendizados,
    },
    tratar: ({ banco, params, query }) =>
      listarAprendizadosDaPersona(banco, IdDoCaminho.parse(params.id), paginaDaConsulta(query.get("pagina"))),
    resposta: PaginaDeAprendizadosDaPersona,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/fatos/:fato/arquivar",
    operacao: {
      nome: "persona arquivar-fato",
      descricao: "Arquiva um fato da memória da persona",
      confirmacao: ({ params }) => `o fato ${String(params.fato)} da persona ${String(params.id)} será arquivado`,
    },
    tratar: ({ banco, params, relogio }) => {
      const id = IdDoCaminho.parse(params.id);
      recusarPersonaDeletada(banco, id);
      arquivarFatoPeloUsuario(banco, id, IdDoCaminho.parse(params.fato), relogio.agora());
    },
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/aprendizados/:versao/desfazer",
    operacao: { nome: "persona desfazer-aprendizado", descricao: "Desfaz o aprendizado mais recente da persona" },
    tratar: ({ banco, params, relogio }) => {
      const id = IdDoCaminho.parse(params.id);
      recusarPersonaDeletada(banco, id);
      desfazerAprendizadoDaPersona(banco, id, IdDoCaminho.parse(params.versao), relogio.agora());
    },
    resposta: SemCorpoEmJson,
  },
];
