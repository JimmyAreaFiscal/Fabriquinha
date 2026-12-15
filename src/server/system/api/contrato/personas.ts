/**
 * O contrato de `/api/personas`: a persona como a API a lê e o histórico das trocas dela. Só tipos e schemas.
 */
import { z } from "zod";
import { OrigemDaMemoria, Persona } from "../../../../modulos/sessoes/publico.ts";

const AlteracaoDaPersonaRegistrada = z.object({
  campo: z.enum(["papel", "autor_git", "prompt_base", "modelo", "effort"]),
  valor_anterior: z.string(),
  valor_novo: z.string(),
  alterada_em: z.string(),
});

/** `GET /api/personas`: as personas na ordem em que foram cadastradas. */
export const ListaDePersonas = z.array(Persona);
export type ListaDePersonas = z.infer<typeof ListaDePersonas>;

/** `GET /api/personas/:id`: a persona com as trocas dela, da mais antiga à mais recente. */
export const PersonaComHistorico = Persona.extend({ historico: z.array(AlteracaoDaPersonaRegistrada) });
export type PersonaComHistorico = z.infer<typeof PersonaComHistorico>;

/** Uma versão de um arquivo da memória da persona; sem `conteudo`, é o apagamento. */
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

/** `GET /api/personas/:id/memoria`: os arquivos atuais da persona, por nome, sem os apagados. */
export const ListaDaMemoriaDaPersona = z.array(VersaoDoArquivoDaMemoria);
export type ListaDaMemoriaDaPersona = z.infer<typeof ListaDaMemoriaDaPersona>;

/** `GET /api/personas/:id/memoria/:arquivo/historico`: todas as versões do arquivo, da mais antiga à mais recente. */
export const HistoricoDoArquivoDaMemoria = z.array(VersaoDoArquivoDaMemoria);
export type HistoricoDoArquivoDaMemoria = z.infer<typeof HistoricoDoArquivoDaMemoria>;

/** `PUT /api/personas/:id/memoria/:arquivo`: o corpo que troca o conteúdo do arquivo. */
export const EdicaoDoArquivoDaMemoria = z.object({ conteudo: z.string() });

/** `POST /api/personas/:id/memoria/:arquivo/reverter`: a versão cujo conteúdo volta numa versão nova. */
export const ReversaoDoArquivoDaMemoria = z.object({ versao: z.number().int() });

/**
 * Uma entrada bruta da memória da persona; sem `reprocessamento_id`, ela está pendente. O feedback traz o tipo e o id
 * do artefato: o sha do commit, ou `<ticket>@<em>` da decisão, `<tipo>@<em>` da evidência e `<execucao>@<em>` da
 * resposta automática, como a página da demanda os lista.
 */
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

/** `GET /api/personas/:id/memoria/entradas`: as entradas da persona, da mais antiga à mais recente. */
export const ListaDeEntradasDaMemoria = z.array(EntradaDaMemoriaDaPersona);
export type ListaDeEntradasDaMemoria = z.infer<typeof ListaDeEntradasDaMemoria>;

/** Um reprocessamento da memória; a falha traz o `motivo`. */
const ReprocessamentoDaMemoriaDaPersona = z.object({
  id: z.number(),
  persona_id: z.number(),
  demanda_id: z.string(),
  execucao_id: z.string().optional(),
  resultado: z.enum(["sucesso", "falha"]),
  motivo: z.string().optional(),
  em: z.string(),
});

/** `GET /api/personas/:id/memoria/reprocessamentos`: os reprocessamentos da persona, do mais antigo ao mais recente. */
export const ListaDeReprocessamentosDaMemoria = z.array(ReprocessamentoDaMemoriaDaPersona);
export type ListaDeReprocessamentosDaMemoria = z.infer<typeof ListaDeReprocessamentosDaMemoria>;

/** `POST /api/personas/feedback`: o feedback ao artefato da demanda, que vai para a memória da persona autora. */
export const NovoFeedbackDaPersona = z.object({
  demanda_id: z.string(),
  artefato_tipo: z.enum(["commit", "decisao", "evidencia", "resposta"]),
  artefato_id: z.string(),
  texto: z.string(),
});
export type NovoFeedbackDaPersona = z.infer<typeof NovoFeedbackDaPersona>;

/** `PATCH /api/personas/feedback/:id`: o corpo que troca o texto do feedback pendente. */
export const EdicaoDoFeedbackDaPersona = z.object({ texto: z.string() });

/** `POST /api/personas/:id/conversas`: a sessão nova da conversa com a persona, que o chat abre em `/sessions/:sessao_id`. */
export const ConversaComPersonaAberta = z.object({ sessao_id: z.string() });
export type ConversaComPersonaAberta = z.infer<typeof ConversaComPersonaAberta>;
