/**
 * As métricas por persona do período: a média das notas do PR, os PRs reprovados, as reprovações do planejamento, as
 * reprovações técnicas, as devoluções do Auditor e o Uso. Uma linha por persona cadastrada, também a que não atuou.
 */
import type { DatabaseSync } from "node:sqlite";
import { intervalo } from "../../../../shared/nucleo/periodo.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import type { Relogio } from "../../../../shared/nucleo/relogio.ts";
import { type CicloDeVida, type MetricasDaPersona } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { GestaoDeDemandas } from "../../../../modulos/demandas/publico.ts";
import { montarRepositorio } from "../../../../modulos/repositorio/publico.ts";
import { listarPersonas, Uso } from "../../../../modulos/sessoes/publico.ts";
import { FiltroDeMetricas, MetricasPorPersona } from "../contrato/metricas.ts";
import { lerPedidosDasMetricas } from "../demandas/leituras/pedidos_das_metricas.ts";
import type { Rota } from "../rotas.ts";
import { periodoDoFiltro } from "./consulta_metricas.ts";
import { textoDoCusto } from "./metrica_de_uso.ts";

const SEM_ATUACAO: Omit<MetricasDaPersona, "persona_id"> = {
  media_das_notas_do_pr: null,
  prs_reprovados: 0,
  reprovacoes_no_planejamento: 0,
  reprovacoes_tecnicas: 0,
  devolucoes_do_auditor: 0,
  execucoes: 0,
  falhas: 0,
  duracaoMs: 0,
  uso: Uso.vazio(),
};

function somaDoUsoDaPersona({ execucoes, falhas, duracaoMs, uso }: MetricasDaPersona) {
  const linhas = uso.porModelo();
  const tokensDe = (campo: "tokens_entrada" | "tokens_saida" | "tokens_cache_leitura" | "tokens_cache_escrita") =>
    linhas.reduce((total, linha) => total + linha[campo], 0);
  const [entrada, saida, cacheLeitura, cacheEscrita] = [
    tokensDe("tokens_entrada"),
    tokensDe("tokens_saida"),
    tokensDe("tokens_cache_leitura"),
    tokensDe("tokens_cache_escrita"),
  ];
  const custo = uso.custo();
  return {
    execucoes,
    falhas,
    duracaoMs,
    tokens: { entrada, saida, cacheLeitura, cacheEscrita, total: entrada + saida + cacheLeitura + cacheEscrita },
    custo,
    textoDoCusto: textoDoCusto(custo),
  };
}

/** As métricas de cada persona cadastrada no período do `filtro`, lidas num snapshot só. */
const consultarMetricasPorPersona = (
  banco: DatabaseSync,
  cicloDeVida: CicloDeVida,
  gestaoDeDemandas: GestaoDeDemandas,
  filtro: FiltroDeMetricas,
  relogio: Relogio,
): MetricasPorPersona =>
  lerEmSnapshot(banco, () => {
    const { projeto = null, de, ate } = periodoDoFiltro(filtro, relogio);
    const metricasPorId = new Map(
      cicloDeVida
        .metricasPorPersona(
          {
            banco,
            repositorio: montarRepositorio({ banco }),
            pedidos: lerPedidosDasMetricas(banco, cicloDeVida, gestaoDeDemandas),
          },
          { inicio: intervalo(de).inicio, fim: intervalo(ate).fim, projeto },
        )
        .map((metricas) => [metricas.persona_id, metricas]),
    );
    return listarPersonas(banco).map(({ id, nome, papel }) => {
      const metricas = metricasPorId.get(id) ?? { ...SEM_ATUACAO, persona_id: id };
      return {
        persona_id: id,
        nome,
        papel,
        media_das_notas_do_pr: metricas.media_das_notas_do_pr,
        prs_reprovados: metricas.prs_reprovados,
        reprovacoes_no_planejamento: metricas.reprovacoes_no_planejamento,
        reprovacoes_tecnicas: metricas.reprovacoes_tecnicas,
        devolucoes_do_auditor: metricas.devolucoes_do_auditor,
        uso: somaDoUsoDaPersona(metricas),
      };
    });
  });

export const ROTAS_DAS_METRICAS_POR_PERSONA: Rota[] = [
  {
    metodo: "GET",
    caminho: "/api/metricas/personas",
    operacao: { nome: "metricas personas", descricao: "Métricas de cada persona", consulta: FiltroDeMetricas },
    tratar: ({ banco, cicloDeVida, demandas, query, relogio }) =>
      consultarMetricasPorPersona(
        banco,
        cicloDeVida,
        demandas,
        FiltroDeMetricas.parse(Object.fromEntries(query)),
        relogio,
      ),
    resposta: MetricasPorPersona,
  },
];
