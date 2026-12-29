/**
 * Rotas da página do projeto (F7 §4.2): as demandas do projeto com as rodadas e os tickets, o arquivamento das
 * concluídas e o heatmap do projeto.
 */
import { consultarHeatmapDoProjeto } from "./heatmap.ts";
import { montarRepositorio } from "../../../../modulos/repositorio/publico.ts";
import { consultarProjeto, idsDasDemandasDoProjeto, ORIENTACAO_PROJETO_INEXISTENTE } from "./consulta_projeto.ts";
import { DemandasArquivadas, FiltroDoProjeto, Heatmap, ListaDoProjeto } from "../contrato/projeto.ts";
import type { Rota } from "../rotas.ts";
import { auditorDoPedido } from "../demandas/demandas_acoes.ts";

export const ROTAS_DO_PROJETO: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/projetos/:nome/demandas",
    operacao: { nome: "projeto demandas", descricao: "Demandas de um projeto", consulta: FiltroDoProjeto },
    tratar: ({ banco, cicloDeVida, demandas, params, query, relogio }) =>
      consultarProjeto(
        banco,
        cicloDeVida,
        demandas,
        String(params.nome),
        FiltroDoProjeto.parse(Object.fromEntries(query)),
        relogio,
      ),
    resposta: ListaDoProjeto,
  },
  {
    metodo: "POST",
    caminho: "/api/projetos/:nome/arquivar",
    operacao: {
      nome: "projeto arquivar-concluidas",
      descricao: "Arquiva as demandas concluídas do projeto",
      confirmacao: ({ cicloDeVida, demandas, params }) => {
        const { nome } = demandas.projeto(String(params.nome), ORIENTACAO_PROJETO_INEXISTENTE);
        const concluidas = [...cicloDeVida.estados(idsDasDemandasDoProjeto(demandas, nome))]
          .filter(([, { estado }]) => estado === "concluida")
          .map(([id]) => id);
        return `serão arquivadas as concluídas do projeto ${nome}: ${concluidas.join(", ") || "nenhuma"}`;
      },
    },
    tratar: (pedido) => {
      const { cicloDeVida, demandas, params } = pedido;
      const { nome } = demandas.projeto(String(params.nome), ORIENTACAO_PROJETO_INEXISTENTE);
      const autor = auditorDoPedido(pedido);
      const arquivadas = cicloDeVida.arquivar(idsDasDemandasDoProjeto(demandas, nome), autor, { soAsConcluidas: true });
      return { arquivadas: arquivadas.length };
    },
    resposta: DemandasArquivadas,
  },
  {
    metodo: "GET",
    caminho: "/api/projetos/:nome/heatmap",
    operacao: { nome: "projeto heatmap", descricao: "Heatmap dos arquivos alterados no projeto" },
    tratar: ({ banco, demandas, params, relogio }) =>
      consultarHeatmapDoProjeto(montarRepositorio({ banco }), demandas, String(params.nome), relogio),
    resposta: Heatmap,
  },
];
