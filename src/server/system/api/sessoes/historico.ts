/**
 * Rota das sessões (F7 §4.2): as ativas, para a navegação, e as terminadas do Histórico, das tabelas da demanda
 * (comparacao-sdlc-implementacao.md §9.1). A prévia lê a sessão pela rota do chat.
 */
import { consultarHistorico } from "./consulta_historico.ts";
import { FiltroDeSessoes, SessaoDeDemanda } from "../contrato/sessoes/historico.ts";
import type { Rota } from "../rotas.ts";

export type { Resultado, SessaoDeDemanda } from "./historico_demanda.ts";

export const ROTAS_DO_HISTORICO: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/sessoes",
    operacao: { nome: "sessao listar", descricao: "Sessões ativas ou terminadas", consulta: FiltroDeSessoes },
    tratar: ({ banco, cicloDeVida, demandas, query }) =>
      consultarHistorico(banco, cicloDeVida, demandas, FiltroDeSessoes.parse(Object.fromEntries(query))),
    resposta: SessaoDeDemanda.array(),
  },
];
