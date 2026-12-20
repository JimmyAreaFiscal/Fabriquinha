import { z } from "zod";
import { Mes } from "../../../../shared/nucleo/periodo.ts";
import {
  type TipoMetrica,
  EtapaTicket,
  PAGINAS_VISITAVEIS,
  ProdutorDaEvidencia,
  TipoEvidencia,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import { Instante, Slug } from "../../../../shared/nucleo/primitivos.ts";

/** Sem `projeto`, todos; sem `ate`, o mês corrente; sem `de`, os 11 meses antes de `ate`. */
export const FiltroDeMetricas = z.object({ projeto: Slug.optional(), de: Mes.optional(), ate: Mes.optional() });
export type FiltroDeMetricas = z.infer<typeof FiltroDeMetricas>;

const Texto = z.string();
const Contagem = z.number().int().nonnegative();
const Numero = z.number();
/**
 * Custo ausente não é zero: `trabalhosSemCusto > 0` avisa que `conhecido` soma só o que foi informado ou estimado, e
 * `trabalhosComCustoEstimado > 0`, que parte dele foi estimada pelo catálogo de preços.
 */
const Custo = z.object({ conhecido: Numero, trabalhosSemCusto: Contagem, trabalhosComCustoEstimado: Contagem });

const LinhaDeUso = z.object({
  modelo: Texto,
  tokens_entrada: Contagem,
  tokens_saida: Contagem,
  tokens_cache_leitura: Contagem,
  tokens_cache_escrita: Contagem,
  custo: Numero.nullable(),
  /** O custo foi estimado pelo catálogo de preços, porque o harness não o informou. */
  custo_estimado: z.literal(true).optional(),
  chamadas: Contagem,
});

/** O Uso somado de um grupo, com o custo como todas as telas o mostram (`textoDoCusto`). */
const SomaDeUso = z.object({
  execucoes: Contagem,
  falhas: Contagem,
  duracaoMs: Numero,
  tokens: z.object({
    entrada: Contagem,
    saida: Contagem,
    cacheLeitura: Contagem,
    cacheEscrita: Contagem,
    total: Contagem,
  }),
  custo: Custo,
  textoDoCusto: Texto,
});

/** Uma Métrica de Sucesso com a definição que a tela mostra e o valor que o seu tipo declara. */
const metrica = <const Tipo extends string, Valor extends z.ZodType>(tipo: Tipo, valor: Valor) =>
  z.object({ definicao: z.object({ tipo: z.literal(tipo), rotulo: Texto, fonte: Texto }), valor });

const ValorDaMetrica = z.union([
  metrica(
    "uso",
    SomaDeUso.extend({
      modelos: z.array(LinhaDeUso),
      /** A parte do custo vinda das sessões externas declaradas, já somada em `custo`. */
      custoExterno: Custo.extend({ sessoes: Contagem }),
    }),
  ),
  metrica("aprovacoes_e_reprovacoes", z.object({ aprovacoes: Contagem, reprovacoes: Contagem })),
  metrica(
    "conformidade_com_o_plano",
    z.object({
      /** O Jaccard de todas as rodadas do recorte juntas; `null` sem rodada com plano e commit. */
      percentual: Numero.nullable(),
      comuns: Contagem,
      uniao: Contagem,
      rodadas: z.array(
        z.object({
          demandaId: Texto,
          rodadaId: Contagem,
          percentual: Numero,
          comuns: Contagem,
          uniao: Contagem,
          ausentes: z.array(Texto),
          extras: z.array(Texto),
        }),
      ),
    }),
  ),
  metrica("alteracoes_posteriores", z.object({ adicionadas: Contagem, alteradasPorHumanos: Contagem })),
  metrica("exigencias_de_alteracao", z.object({ reprovacoes: Contagem })),
  metrica("bugs_nos_arquivos_revisados", z.object({ alteradasPorHumanos: Contagem })),
  metrica("nota_humana", z.object({ soma: Numero, quantidade: Contagem, media: Numero.nullable() })),
]);

/** O valor que a Métrica de Sucesso do tipo `Tipo` carrega. */
export type ValorDaMetricaDoTipo<Tipo extends TipoMetrica> = Extract<
  z.infer<typeof ValorDaMetrica>,
  { definicao: { tipo: Tipo } }
>["valor"];

/** As Métricas de um mês, de todos os projetos ou de um. */
export const MetricasDoMes = z.object({
  mes: Mes,
  /** `null` = todos os projetos. */
  projeto: Texto.nullable(),
  /** Todas as Etapas, na ordem do fluxo. */
  etapas: z.array(z.object({ etapa: EtapaTicket, metricas: z.array(ValorDaMetrica) })),
  /** O Uso de todas as Etapas somado. */
  total: SomaDeUso.extend({ modelos: z.array(LinhaDeUso) }),
  /** A soma dos grupos de cada nível, que é sempre o `total`. */
  niveis: z.array(
    z.object({
      nivel: z.enum(["execucao", "sessao", "ticket", "rodada", "demanda", "projeto"]),
      grupos: Contagem,
      total: SomaDeUso,
    }),
  ),
  demandas: z.object({ registradas: Contagem, concluidas: Contagem }),
  tickets: z.object({ criados: Contagem, concluidos: Contagem }),
  prs: z.object({ abertos: Contagem, mergeados: Contagem }),
  problemas_pos_encerramento: z.object({
    problemas: Contagem,
    demandas: Contagem,
    demandasEncerradas: Contagem,
    taxa: Numero.min(0).max(100).nullable(),
    causas: z.object({ check_final: Contagem, integracao: Contagem, limpeza: Contagem, manual: Contagem }),
  }),
});

export type MetricasDoMes = z.infer<typeof MetricasDoMes>;

/** Uma entrada por mês do período, do mais antigo ao mais recente. */
export const MetricasDosMeses = z.array(MetricasDoMes);

/** As demandas com execução no período e o Uso somado de todas, que é o rodapé da tabela. */
export const MetricasDasDemandas = z.object({
  demandas: z.array(
    SomaDeUso.extend({
      demanda: Texto,
      projeto: Texto,
      titulo: Texto,
      estado: Texto,
      /** As Reprovações do Gate da demanda e as exigências de alteração das revisões. */
      reprovacoes: Contagem,
      /** O Jaccard do plano × arquivos alterados, de 0 a 100; `null` sem rodada com plano e commit. */
      conformidade: Numero.nullable(),
      /** Média da nota humana dada no período; `null` sem nota. */
      nota: Numero.nullable(),
    }),
  ),
  total: SomaDeUso.extend({ conformidade: Numero.nullable(), nota: Numero.nullable() }),
});
export type MetricasDasDemandas = z.infer<typeof MetricasDasDemandas>;

/** Uma linha por persona cadastrada, no período; quem não atuou traz zeros e `null` na média. */
export const MetricasPorPersona = z.array(
  z.object({
    persona_id: Contagem,
    nome: Texto,
    papel: Texto,
    /** A média das notas dos PRs aprovados das rodadas em que a persona atuou; `null` sem nota. */
    media_das_notas_do_pr: Numero.nullable(),
    prs_reprovados: Contagem,
    reprovacoes_no_planejamento: Contagem,
    reprovacoes_tecnicas: Contagem,
    devolucoes_do_auditor: Contagem,
    uso: SomaDeUso,
  }),
);
export type MetricasPorPersona = z.infer<typeof MetricasPorPersona>;

const PercentualDeInteracao = Numero.min(0).max(100).nullable();
const MudancasDaInteracao = z.object({
  reprovacao: Contagem,
  ajuste_na_conversa: Contagem,
  resposta_fora_da_recomendada: Contagem,
  nota_abaixo_de_5: Contagem,
});
const ArtefatoDaEtapa = z.object({
  tipo: z.union([TipoEvidencia, z.literal("pr")]),
  produtor: ProdutorDaEvidencia,
  gerados: Contagem,
  abertos: Contagem,
  lidosAteOFim: Contagem.nullable(),
  taxaDeAbertura: PercentualDeInteracao,
  taxaDeLeituraAteOFim: PercentualDeInteracao,
  /** Os tokens que o agente gastou para escrever os artefatos, estimados pelo tamanho do texto deles. */
  tokensEscritos: Contagem,
  /** Os tokens escritos pelo preço de saída do modelo da execução que os escreveu, em dólares. */
  custoDeEscrita: Numero.min(0),
  /** Quantos artefatos ficaram fora de `custoDeEscrita` por o modelo que os escreveu não ter preço no catálogo. */
  escritosSemPreco: Contagem,
});
/**
 * O que o Auditor abriu, leu, visitou e decidiu no período, e o fluxo: de cada Etapa, quanto ela custou e os artefatos
 * que entregou. Tudo conta de `periodoMedido.inicio` em diante: o começo do período pedido ou, se veio depois, o da medição.
 */
export const InteracaoDoAuditor = z.object({
  periodoMedido: z.object({ inicio: Instante, fim: Instante }),
  fluxo: z.array(
    z.object({
      etapa: EtapaTicket,
      execucoes: Contagem,
      sessoesExternas: Contagem,
      custo: Custo,
      artefatos: z.array(ArtefatoDaEtapa),
    }),
  ),
  etapas: z.array(
    z.object({ etapa: EtapaTicket, total: Contagem, recomendadas: Contagem, percentual: PercentualDeInteracao }),
  ),
  gates: z.array(
    z.object({
      gate: z.enum(["gate_demanda", "gate_planejamento", "gate_pr"]),
      total: Contagem,
      aprovadoSemMudanca: PercentualDeInteracao,
      semMudanca: Contagem,
      mudancas: MudancasDaInteracao,
    }),
  ),
  telas: z.array(
    z.object({
      pagina: z.enum(PAGINAS_VISITAVEIS),
      visitas: Contagem,
      cliques: Contagem,
      roladas: Contagem,
      cliquesPorVisita: Numero.min(0).nullable(),
      taxaDeRolagemAteOFim: PercentualDeInteracao,
    }),
  ),
});
export type InteracaoDoAuditor = z.infer<typeof InteracaoDoAuditor>;
