import { z } from "zod";
import {
  Decisao,
  RodadaDemanda,
  TicketDemanda,
  EstadoTicket,
  EstadoDemanda,
  EstadoRodada,
  EtapaTicket,
  type AcaoEsperada,
  type CondicaoDeRetomada,
  type FasePendencia,
  type TipoPendencia,
  Demanda,
  ProblemaDaDemanda,
  TipoDemanda,
  ComentarioDoPR,
} from "../../../../modulos/ciclo_de_vida/publico.ts";
import { Effort } from "../../../../modulos/sessoes/publico.ts";
import { Id, Instante, ItensDoBoardsDoPedido } from "../../../../shared/nucleo/primitivos.ts";

const TIPOS_DE_PENDENCIA = [
  "gate_humano",
  "item_bloqueado",
  "retomada_automatica",
  "dialogo_do_agente",
  "revisao_parada",
  "acao_externa",
  "resposta_a_comentario",
  "despacho_parado",
] as const satisfies readonly TipoPendencia[];
const ACOES_ESPERADAS = [
  "decidir_gate",
  "reabrir_com_instrucao",
  "responder",
  "integrar_na_plataforma",
  "executar",
] as const satisfies readonly AcaoEsperada[];
const FASES_DE_PENDENCIA = [
  "demanda",
  "planejamento",
  "desenvolvimento",
  "encerramento",
] as const satisfies readonly FasePendencia[];
export const CondicaoDaRetomada = z.enum([
  "proximo_ciclo",
  "proximo_ciclo_com_outro_provedor",
  "conjunto_do_docker",
  "despacho_religado",
] as const satisfies readonly CondicaoDeRetomada[]);

/**
 * Uma Pendência como as telas a mostram: `item` pelo endereço público, a demanda e a rodada (quando o item é de uma) que o
 * board e o cartão usam, o número de demandas que ela `destrava` (as dependentes não terminadas da demanda) e a `sessao` do chat quando é o diálogo do agente.
 */
export const PendenciaDoInicio = z.object({
  tipo: z.enum(TIPOS_DE_PENDENCIA),
  item: z.string(),
  motivo: z.string(),
  acao_esperada: z.enum(ACOES_ESPERADAS),
  fase: z.enum(FASES_DE_PENDENCIA),
  desde: Instante,
  volta_em: Instante.optional(),
  condicao: CondicaoDaRetomada.optional(),
  demanda: z.string(),
  rodada: z.string().optional(),
  projeto: z.string(),
  titulo: z.string(),
  destrava: z.number().int().min(0),
  sessao: z.string().optional(),
});
export type PendenciaDoInicio = z.infer<typeof PendenciaDoInicio>;

const PrDaRodada = z.object({ id: z.string(), url: z.string() });
/** Um ticket com a sessão do pi aberta: o `em_execucao` é o pi, não o sistema. */
export const PiAtivo = z.literal(true);
const Predecessora = z.object({ demanda_id: z.string(), estado: EstadoDemanda });

/** Quando a demanda encerra (quanto falta e o horário estimado) ou por que o fim está sem previsão. */
export const PrevisaoDoFim = z.union([
  z.object({ restante_ms: z.number().nonnegative(), chega_em: Instante }),
  z.object({ sem_previsao: z.string() }),
]);
export type PrevisaoDoFim = z.infer<typeof PrevisaoDoFim>;

/**
 * Quando a demanda chega ao próximo gate humano (`gate`, quanto falta e o horário estimado) e encerra, ou por que está sem
 * previsão; a demanda bloqueada traz também `inicia_em`, e a chegada ao gate conta a partir dele.
 */
export const PrevisaoAteOGate = z.union([
  z.object({
    gate: z.string(),
    restante_ms: z.number().nonnegative(),
    chega_em: Instante,
    inicia_em: Instante.optional(),
    fim: PrevisaoDoFim,
  }),
  z.object({ sem_previsao: z.string() }),
]);
export type PrevisaoAteOGate = z.infer<typeof PrevisaoAteOGate>;

/** `GET /api/demandas`: as demandas fora das arquivadas e, no total, o trabalho global ativo. */
export const BoardDeDemandas = z.object({
  demandas: z.array(
    z.object({
      id: z.string(),
      projeto: z.string(),
      titulo: z.string(),
      estado: EstadoDemanda,
      terminal: z.boolean(),
      rodadas: z.array(z.object({ ref: z.string(), estado: EstadoRodada, pr: PrDaRodada.optional() })),
      /** As predecessoras que ainda não satisfazem a dependência. */
      bloqueios: z.array(Predecessora),
      /** O que a demanda tem parado esperando o Auditor, como o servidor derivou. */
      pendencias: z.array(PendenciaDoInicio),
      /** Os tickets da demanda fora dos cancelados: os já executados (concluídos ou falhos) e os por fazer. */
      tickets: z.object({ executados: z.number().int().nonnegative(), por_fazer: z.number().int().nonnegative() }),
      custo: z.object({ conhecido: z.number().nonnegative(), media_do_projeto: z.number().nonnegative().optional() }),
    }),
  ),
  trabalho: z.array(
    z.object({ ref: z.string(), etapa: EtapaTicket, rodada: z.string().optional(), pi_ativo: PiAtivo.optional() }),
  ),
});
export type BoardDeDemandas = z.infer<typeof BoardDeDemandas>;

const LinhaDeUso = z.object({
  modelo: z.string(),
  tokens_entrada: z.number(),
  tokens_saida: z.number(),
  tokens_cache_leitura: z.number(),
  tokens_cache_escrita: z.number(),
  custo: z.number().nullable(),
  /** O custo foi estimado pelo catálogo de preços, porque o harness não o informou. */
  custo_estimado: z.literal(true).optional(),
  chamadas: z.number(),
});

const Anexo = z.object({
  nome: z.string(),
  classe: z.enum(["imagem", "video", "html", "texto", "outro"]),
  mime: z.string(),
  bytes: z.number(),
  link: z.string(),
});

/** A persona que fez o trabalho; `null` no que é anterior à atribuição por persona ou não foi de um agente. */
const PersonaDoTrabalho = z.object({ id: Id, nome: z.string() }).nullable();

const OrigemDaFerramenta = z.object({ ferramenta: z.string(), sessao: z.string() });

/** O início do trabalho e, quando terminou, o fim; sem `fim`, segue em andamento ou o fim não foi registrado. */
const TempoDoTrabalho = z.object({ inicio: Instante, fim: Instante.optional() });

/** `GET /api/demandas/:id`: a página da demanda. */
export const PaginaDaDemanda = z.object({
  /** O que a demanda tem parado esperando o Auditor, como o servidor derivou. */
  pendencias: z.array(PendenciaDoInicio),
  /** O achado da avaliação que originou a demanda. */
  origem: z.object({ avaliacao: z.string(), achado: z.number(), titulo: z.string() }).optional(),
  demanda: z.object({
    id: z.string(),
    projeto: z.string(),
    titulo: z.string(),
    tipo: TipoDemanda,
    descricao: z.string(),
    objetivo: z.string().optional(),
    itens_do_boards: ItensDoBoardsDoPedido.optional(),
    estado: EstadoDemanda,
    terminal: z.boolean(),
    arquivavel: z.boolean(),
  }),
  /** O Uso da demanda; o custo já vem em texto (`textoDoCusto`), com ≥ e o aviso quando falta custo ou ele foi estimado. */
  uso: z.object({
    modelos: z.array(LinhaDeUso),
    custo: z.object({ conhecido: z.number(), trabalhosSemCusto: z.number(), trabalhosComCustoEstimado: z.number() }),
    textoDoCusto: z.string(),
  }),
  rodadas: z.array(
    z.object({
      ref: z.string(),
      titulo: z.string(),
      estado: EstadoRodada,
      pr: PrDaRodada.optional(),
      /** O endereço do ticket atual de cada etapa que a rodada já teve. */
      ticket_atual_por_etapa: z.partialRecord(EtapaTicket, z.string()),
      /** Do primeiro início ao último fim dos tickets da rodada; ausente sem nenhuma Tentativa. */
      tempo: TempoDoTrabalho.optional(),
    }),
  ),
  tickets: z.array(
    z.object({
      ref: z.string(),
      etapa: EtapaTicket,
      estado: EstadoTicket,
      satisfaz_dependencia: z.boolean(),
      elegivel: z.boolean(),
      sessao: z.string().optional(),
      pi_ativo: PiAtivo.optional(),
      /** O ticket que ocupa a vez do e2e do projeto enquanto este ticket espera por ela. */
      aguardando_e2e: z.string().optional(),
      rodada: z.string().optional(),
      titulo: z.string().optional(),
      instrucao: z.string().optional(),
      motivo: z.string().optional(),
      /** Do início da primeira Tentativa ao fim da última (só terminal); ausente sem Tentativa. */
      tempo: TempoDoTrabalho.optional(),
    }),
  ),
  /** A soma início→fim dos tickets terminados de cada Etapa, na ordem das Etapas; a Etapa sem ticket terminado não consta. */
  tempo_por_etapa: z.array(z.object({ etapa: EtapaTicket, duracao_ms: z.number().nonnegative() })),
  /** Ausente quando a demanda está parada num gate humano ou terminou: não há o que prever. */
  previsao: PrevisaoAteOGate.optional(),
  acoes_externas: z
    .array(
      z.object({
        acao: z.enum(["cancelar", "reabrir", "arquivar"]),
        ticket: z.string().optional(),
        ...OrigemDaFerramenta.shape,
        em: Instante,
      }),
    )
    .optional(),
  decisoes: z.array(
    z.object({
      ticket: z.string(),
      gate: z.string(),
      resultado: z.enum(["aprovado", "reprovado"]),
      nota: z.number().optional(),
      motivo: z.string().optional(),
      defeitos: Decisao.shape.defeitos,
      conferencia: Decisao.shape.conferencia,
      /** O tipo do Ator: a tela mostra o texto. */
      por: z.string(),
      via: OrigemDaFerramenta.optional(),
      persona: PersonaDoTrabalho,
      em: Instante,
    }),
  ),
  /** As execuções dos tickets, com a persona e o modelo e o effort com que rodaram. */
  execucoes: z.array(
    z.object({
      id: z.string(),
      ticket: z.string(),
      inicio: Instante,
      fim: Instante.optional(),
      falha: z.boolean(),
      modelo: z.object({ provedor: z.string(), nome: z.string() }).optional(),
      effort: Effort.optional(),
      persona: PersonaDoTrabalho,
    }),
  ),
  /** Os commits dos tickets, com a persona que fez cada um. */
  commits: z.array(z.object({ sha: z.string(), ticket: z.string(), em: Instante, persona: PersonaDoTrabalho })),
  /** As respostas do Auditor automático aos agentes, com a persona que respondeu. */
  respostas_automaticas: z.array(
    z.object({
      ticket: z.string(),
      execucao: z.string(),
      pergunta: z.string(),
      resposta: z.string(),
      persona: PersonaDoTrabalho,
      em: Instante,
    }),
  ),
  /** Os reprocessamentos da memória que o encerramento da demanda disparou, com a persona e o resultado; a falha traz o `motivo`. */
  reprocessamentos: z.array(
    z.object({
      id: z.number(),
      persona: z.object({ id: z.number(), nome: z.string() }),
      resultado: z.enum(["sucesso", "falha"]),
      motivo: z.string().optional(),
      em: Instante,
    }),
  ),
  /** Os problemas registrados no encerramento, do mais antigo ao mais novo, com a origem, o passo e a descrição. */
  problemas: z.array(
    z.object({
      numero: z.number(),
      origem: ProblemaDaDemanda.shape.origem,
      passo: ProblemaDaDemanda.shape.passo,
      descricao: z.string(),
      em: Instante,
    }),
  ),
  /** Os comentários dos PRs da demanda que voltaram ao desenvolvimento, com a resposta proposta a cada um. */
  comentarios_do_pr: z.array(
    ComentarioDoPR.omit({ demanda_id: true, problema: true, rodada_id: true, ticket_id: true }).extend({
      rodada: z.string().optional(),
    }),
  ),
  evidencias: z.array(
    z.object({
      tipo: z.string(),
      rodada: z.string().optional(),
      ticket: z.string().optional(),
      em: Instante,
      dados: z.unknown(),
      persona: PersonaDoTrabalho,
      no_formato: z.boolean().optional(),
      anexos: z.array(Anexo),
    }),
  ),
  encerramento: z.object({
    passos: z.array(z.object({ passo: z.enum(["verificacao", "pr", "integracao"]), feito: z.boolean() })),
    limpeza_pendente: z.array(z.string()),
    falha: z.object({ etapa: z.enum(["check_final", "integracao", "limpeza"]), motivo: z.string() }).optional(),
    aguardando_merge: z.object({ url: z.string(), ticket: z.string() }).optional(),
    pr: z.object({ numero: z.number(), url: z.string() }).optional(),
  }),
  /** Os PRs finais integrados antes de um problema reabrir a demanda, do mais antigo ao mais novo, com o SHA do merge. */
  encerramentos_anteriores: z.array(z.object({ pr: z.number(), url: z.string(), sha: z.string() })),
  dependencias: z.array(Predecessora),
  /** As que o cancelamento leva junto (diretas e indiretas, ainda não terminadas). */
  dependentes: z.array(z.object({ demanda_id: z.string(), titulo: z.string(), estado: EstadoDemanda })),
});
export type PaginaDaDemanda = z.infer<typeof PaginaDaDemanda>;

/** O corpo de `POST /api/demandas/tickets/:ref/reabrir`: a instrução vira a do ticket reaberto. */
export const ReaberturaDoTicket = z.object({
  instrucao: z
    .string({ error: "informe o motivo da reabertura, como instrução para o ticket" })
    .trim()
    .min(1, "informe o motivo da reabertura, como instrução para o ticket"),
});

/** A resposta de `POST /api/demandas/tickets/:ref/reabrir`. */
export const TicketReaberto = z.object({ ticket: TicketDemanda });

/** O corpo de `POST /api/demandas/:id/problemas`: a descrição do problema do encerramento. */
export const RegistroDoProblema = z.object({
  descricao: z.string({ error: "descreva o problema" }).trim().min(1, "descreva o problema"),
});

/** O corpo de `POST .../comentarios/:pr/:thread/concordar`: a resposta que o Auditor viu ao concordar. */
export const ConcordanciaComAResposta = z.object({ resposta: z.string() });

const IndicacaoDoAuditor = z
  .string({ error: "a indicação é obrigatória" })
  .trim()
  .min(1, "a indicação é obrigatória")
  .max(2000, "a indicação passa de 2.000 caracteres");

/** O corpo de `POST .../comentarios/:pr/:thread/reescrever`: o que o agente deve mudar no texto. */
export const ReescritaDaResposta = z.object({ indicacao: IndicacaoDoAuditor });

/** O corpo de `POST .../comentarios/:pr/:thread/reprovar`: a indicação que vira problema da demanda ou correção da rodada. */
export const ReprovacaoDaResposta = z.object({ motivo: IndicacaoDoAuditor });

/** A resposta de `POST /api/demandas/:id/problemas`. */
export const ProblemaRegistrado = z.object({ problema: ProblemaDaDemanda });

/**
 * A demanda como as ações a devolvem: o agregado em JSON. O contrato cobre o que as telas e o CLI leem; o resto (as
 * `tentativas`, os planos) segue no corpo sem schema, porque seus Endereços saem em texto e o schema do núcleo os quer como objeto.
 */
export const DemandaEmJson = z.looseObject({
  demanda: Demanda,
  tickets: z.array(TicketDemanda),
  decisoes: z.array(Decisao),
  rodadas: z.array(RodadaDemanda),
});

/** A resposta de `POST /api/demandas/:id/decisao` e de `.../cancelar`: a demanda e as que o gate ou o cancelamento levou junto. */
export const DemandaComCanceladas = z.object({ demanda: DemandaEmJson, canceladas: z.array(z.string()) });

/** A resposta de `POST /api/demandas/rodadas/:ref/pr`: a demanda decidida, ou a `sessao` de ajustes quando o PR é reprovado. */
export const DecisaoDoPR = z.union([DemandaEmJson, z.object({ sessao: z.string() })]);

/** A resposta de `POST /api/demandas/:id/arquivar`. */
export const DemandaArquivada = z.object({ demanda: DemandaEmJson });
