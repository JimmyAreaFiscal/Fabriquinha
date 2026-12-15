import { z } from "zod";
import {
  arquivarFatoPeloUsuario,
  desfazerAprendizadoDaPersona,
  listarAprendizadosDaPersona,
} from "../../../../modulos/sessoes/publico.ts";
import { PaginaDeAprendizados, PaginaDeAprendizadosDaPersona } from "../contrato/personas.ts";
import { ErroHttp } from "../erros.ts";
import { IdDoCaminho, type Rota, SemCorpoEmJson } from "../rotas.ts";

function paginaDaConsulta(valor: string | null): number {
  const resultado = PaginaDeAprendizados.safeParse(valor ?? undefined);
  if (!resultado.success) throw new ErroHttp(400, z.prettifyError(resultado.error));
  return resultado.data;
}

export const ROTAS_DOS_APRENDIZADOS_DAS_PERSONAS: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/personas/:id/aprendizados",
    tratar: ({ banco, params, query }) =>
      listarAprendizadosDaPersona(banco, IdDoCaminho.parse(params.id), paginaDaConsulta(query.get("pagina"))),
    resposta: PaginaDeAprendizadosDaPersona,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/fatos/:fato/arquivar",
    tratar: ({ banco, params, relogio }) => {
      arquivarFatoPeloUsuario(banco, IdDoCaminho.parse(params.id), IdDoCaminho.parse(params.fato), relogio.agora());
    },
    resposta: SemCorpoEmJson,
  },
  {
    metodo: "POST",
    caminho: "/api/personas/:id/aprendizados/:versao/desfazer",
    tratar: ({ banco, params, relogio }) => {
      desfazerAprendizadoDaPersona(
        banco,
        IdDoCaminho.parse(params.id),
        IdDoCaminho.parse(params.versao),
        relogio.agora(),
      );
    },
    resposta: SemCorpoEmJson,
  },
];
