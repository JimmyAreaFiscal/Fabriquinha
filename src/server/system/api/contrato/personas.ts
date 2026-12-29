import { z } from "zod";
import { Id } from "../../../../shared/nucleo/primitivos.ts";
import { OrigemDaMemoria, Persona } from "../../../../modulos/sessoes/publico.ts";

const AlteracaoDaPersonaRegistrada = z.object({
  campo: z.enum(["papel", "autor_git", "prompt_base", "modelo", "effort"]),
  valor_anterior: z.string(),
  valor_novo: z.string(),
  alterada_em: z.string(),
});

export const ListaDePersonas = z.array(Persona.extend({ padrao_de: z.array(z.string()) }));
export type ListaDePersonas = z.infer<typeof ListaDePersonas>;

export const ConsultaDasPersonas = z.object({ situacao: z.enum(["ativas", "deletadas"]).default("ativas") });

export const DelecaoDaPersona = z.strictObject({ substituta_id: Id.optional() });

export const PersonaComHistorico = Persona.extend({ historico: z.array(AlteracaoDaPersonaRegistrada) });
export type PersonaComHistorico = z.infer<typeof PersonaComHistorico>;

export const VersaoDoArquivoDaMemoria = z.object({
  persona_id: z.number(),
  arquivo: z.string(),
  versao: z.number(),
  conteudo: z.string().optional(),
  origem: OrigemDaMemoria,
  referencia: z.string().optional(),
  em: z.string(),
});
export type VersaoDoArquivoDaMemoria = z.infer<typeof VersaoDoArquivoDaMemoria>;

export const ListaDaMemoriaDaPersona = z.array(VersaoDoArquivoDaMemoria);
export type ListaDaMemoriaDaPersona = z.infer<typeof ListaDaMemoriaDaPersona>;

export const HistoricoDoArquivoDaMemoria = z.array(VersaoDoArquivoDaMemoria);
export type HistoricoDoArquivoDaMemoria = z.infer<typeof HistoricoDoArquivoDaMemoria>;

export const EdicaoDoArquivoDaMemoria = z.object({ conteudo: z.string() });

export const ReversaoDoArquivoDaMemoria = z.object({ versao: z.number().int() });

export const EntradaDaMemoriaDaPersona = z.object({
  id: z.number(),
  persona_id: z.number(),
  fonte: z.enum(["reprovacao_gate", "reprovacao_tecnica", "aprendizado", "feedback"]),
  texto: z.string(),
  demanda_id: z.string(),
  rodada_id: z.number().optional(),
  ticket_id: z.number().optional(),
  execucao_id: z.string().optional(),
  artefato_tipo: z.enum(["commit", "decisao", "evidencia", "resposta"]).optional(),
  artefato_id: z.string().optional(),
  em: z.string(),
  reprocessamento_id: z.number().optional(),
});

export const ListaDeEntradasDaMemoria = z.array(EntradaDaMemoriaDaPersona);
export type ListaDeEntradasDaMemoria = z.infer<typeof ListaDeEntradasDaMemoria>;

const ReprocessamentoDaMemoriaDaPersona = z.object({
  id: z.number(),
  persona_id: z.number(),
  demanda_id: z.string(),
  execucao_id: z.string().optional(),
  resultado: z.enum(["sucesso", "falha"]),
  motivo: z.string().optional(),
  em: z.string(),
});

export const ListaDeReprocessamentosDaMemoria = z.array(ReprocessamentoDaMemoriaDaPersona);
export type ListaDeReprocessamentosDaMemoria = z.infer<typeof ListaDeReprocessamentosDaMemoria>;

const AprendizadoDaPersona = z.object({
  tipo: z.literal("aprender"),
  id: z.number(),
  versao: z.number(),
  aprendizado: z.string(),
  justificativa: z.string(),
  demanda_id: z.string().optional(),
  sessao_da_conversa: z.string().optional(),
  ticket_id: z.number().optional(),
  execucao_id: z.string().optional(),
  em: z.string(),
  conteudo: z.string().optional(),
  conteudo_anterior: z.string().optional(),
});

const ReflexaoDaPersona = z.object({
  tipo: z.literal("refletir"),
  id: z.number(),
  fato: z.string(),
  resultado: z.string(),
  conclusao: z.string(),
  justificativa: z.string(),
  demanda_id: z.string().optional(),
  sessao_da_conversa: z.string().optional(),
  ticket_id: z.number().optional(),
  execucao_id: z.string().optional(),
  em: z.string(),
  arquivado_por: z.string().optional(),
  lembrancas: z.number(),
});

export const PaginaDeAprendizadosDaPersona = z.object({
  itens: z.array(z.discriminatedUnion("tipo", [AprendizadoDaPersona, ReflexaoDaPersona])),
  pagina: z.number().int().nonnegative(),
  tem_mais: z.boolean(),
});
export type PaginaDeAprendizadosDaPersona = z.infer<typeof PaginaDeAprendizadosDaPersona>;
export const PaginaDeAprendizados = z.coerce.number().int().nonnegative().default(0);

export const NovoFeedbackDaPersona = z.object({
  demanda_id: z.string(),
  artefato_tipo: z.enum(["commit", "decisao", "evidencia", "resposta"]),
  artefato_id: z.string(),
  texto: z.string(),
});
export type NovoFeedbackDaPersona = z.infer<typeof NovoFeedbackDaPersona>;

export const EdicaoDoFeedbackDaPersona = z.object({ texto: z.string() });

/** `POST /api/personas/:id/conversas`: a sessão nova da conversa com a persona, que o chat abre em `/sessions/:sessao_id`. */
export const ConversaComPersonaAberta = z.object({ sessao_id: z.string() });
export type ConversaComPersonaAberta = z.infer<typeof ConversaComPersonaAberta>;
