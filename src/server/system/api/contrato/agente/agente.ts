import { z } from "zod";
import { ConfiguracaoAgente, EtapaTicket, TipoEvidencia } from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { Projeto } from "../../../../../modulos/demandas/publico.ts";

const EnderecoDoTicket = z.string().min(1);
const Veredito = z.enum(["atende", "nao_atende"]);

/**
 * `GET /api/agente/projeto`: o projeto da demanda do agente.
 */
export const RespostaProjetoVer = Projeto.omit({ etapas: true }).extend({
  etapas: z.array(
    z.strictObject({
      etapa: EtapaTicket,
      persona_id: z.number().int().positive().optional(),
      configuracao_agente: ConfiguracaoAgente.optional(),
    }),
  ),
});
export type RespostaProjetoVer = z.infer<typeof RespostaProjetoVer>;

/**
 * `GET /api/agente/demandas/:demanda`: a demanda (com a origem como o CLI a mostra), as rodadas, as decisões e os tickets.
 */
export const RespostaDemandaVer = z.object({
  demanda: z.record(z.string(), z.unknown()),
  rodadas: z.array(z.record(z.string(), z.unknown())),
  decisoes: z.array(z.record(z.string(), z.unknown())),
  tickets: z.array(z.record(z.string(), z.unknown())),
});
export type RespostaDemandaVer = z.infer<typeof RespostaDemandaVer>;

/**
 * `GET /api/agente/tickets/:ticket`: o próprio ticket, pelo endereço público, com o motivo quando falhou.
 */
export const RespostaTicketVer = z.looseObject({
  ticket: EnderecoDoTicket,
  rodada: z.string().optional(),
  motivo: z.string().optional(),
});
export type RespostaTicketVer = z.infer<typeof RespostaTicketVer>;

/**
 * `POST /api/agente/tickets`: o ticket corretivo na rodada do agente.
 */
export const PedidoTicketCriar = z.object({ rodada: z.string().min(1), titulo: z.string().optional() });
export type PedidoTicketCriar = z.infer<typeof PedidoTicketCriar>;

/**
 * Os tickets que nasceram do `PedidoTicketCriar`.
 */
export const RespostaTicketCriar = z.object({ rodada: z.string(), tickets: z.array(EnderecoDoTicket) });
export type RespostaTicketCriar = z.infer<typeof RespostaTicketCriar>;

/**
 * `POST /api/agente/revisoes`: o veredito do agente sobre o próprio ticket de revisão. `correcoes`, `plano`, `defeitos` e `conferencia` chegam já
 * lidos (o cliente lê o arquivo ou o stdin); só a presença conta na recusa de `aprovar` com opções a mais.
 */
export const PedidoRevisaoDecidir = z.object({
  ticket: EnderecoDoTicket,
  veredito: z.string(),
  motivo: z.string().optional(),
  correcoes: z.unknown().optional(),
  plano: z.unknown().optional(),
  defeitos: z.unknown().optional(),
  conferencia: z.unknown().optional(),
});
export type PedidoRevisaoDecidir = z.infer<typeof PedidoRevisaoDecidir>;

/**
 * A decisão registrada pelo `PedidoRevisaoDecidir`.
 */
export const RespostaRevisaoDecidir = z.object({
  ticket: EnderecoDoTicket,
  rodada: z.string().optional(),
  resultado: z.enum(["aprovado", "reprovado"]),
});
export type RespostaRevisaoDecidir = z.infer<typeof RespostaRevisaoDecidir>;

/**
 * `POST /api/agente/memoria/lembrar`: a situação em que a persona do agente está. A `situacao` é opcional no contrato
 * para a rota devolver a mensagem do serviço, que pede a situação, em vez de um erro do schema.
 */
export const PedidoMemoriaLembrar = z.object({ situacao: z.string().optional() });
export type PedidoMemoriaLembrar = z.infer<typeof PedidoMemoriaLembrar>;

/**
 * Os fatos ativos da persona mais parecidos com a situação do `PedidoMemoriaLembrar`, o mais parecido primeiro.
 */
export const RespostaMemoriaLembrar = z.object({
  fatos: z.array(z.object({ id: z.number(), fato: z.string(), resultado: z.string(), conclusao: z.string() })),
});
export type RespostaMemoriaLembrar = z.infer<typeof RespostaMemoriaLembrar>;

/**
 * `POST /api/agente/memoria/refletir`: o fato que a persona viveu, o resultado, a conclusão que tirou e por que guardá-lo,
 * com os fatos semelhantes que o novo compila (`substitui`) ou dos quais é distinto (`distinto_de`).
 */
export const PedidoMemoriaRefletir = z.object({
  fato: z.string(),
  resultado: z.string(),
  conclusao: z.string(),
  justificativa: z.string(),
  substitui: z.array(z.number()).optional(),
  distinto_de: z.array(z.number()).optional(),
});
export type PedidoMemoriaRefletir = z.infer<typeof PedidoMemoriaRefletir>;

/** O número do fato gravado pelo `PedidoMemoriaRefletir`. */
export const RespostaMemoriaRefletir = z.object({ fato_id: z.number() });
export type RespostaMemoriaRefletir = z.infer<typeof RespostaMemoriaRefletir>;

/**
 * `POST /api/agente/memoria/aprender`: o aprendizado, a justificativa e o texto inteiro do novo `memoria.md`, que o
 * comando já leu do arquivo.
 */
export const PedidoMemoriaAprender = z.object({
  aprendizado: z.string(),
  justificativa: z.string(),
  texto: z.string(),
});
export type PedidoMemoriaAprender = z.infer<typeof PedidoMemoriaAprender>;

/** O número da versão do `memoria.md` gravada pelo `PedidoMemoriaAprender`. */
export const RespostaMemoriaAprender = z.object({ versao: z.number() });
export type RespostaMemoriaAprender = z.infer<typeof RespostaMemoriaAprender>;

/**
 * `GET /api/agente/evidencias/:tipo/schema`: o schema JSON dos dados do tipo e a regra dos arquivos.
 */
export const RespostaEvidenciaSchema = z.object({ dados: z.record(z.string(), z.unknown()), arquivos: z.unknown() });
export type RespostaEvidenciaSchema = z.infer<typeof RespostaEvidenciaSchema>;

/** Um anexo já enviado: o caminho no Ambiente do agente e o SHA-256 dos bytes, que `POST /api/agente/anexos` conferiu. */
const AnexoDoPedido = z.object({
  caminho: z.string().min(1),
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
});

/**
 * `POST /api/agente/anexos?caminho=<caminho no Ambiente>&sha256=<hex>`: o corpo é o arquivo, em `application/octet-stream`.
 * O serviço lê em blocos e só aceita se o SHA-256 dos bytes for o declarado.
 */
export const ParametrosDoAnexoEnviado = AnexoDoPedido;
export type ParametrosDoAnexoEnviado = z.infer<typeof ParametrosDoAnexoEnviado>;

/** O anexo que o serviço conferiu: o `PedidoEvidenciaAdd` o cita pelo mesmo caminho e SHA-256. */
export const RespostaAnexoEnviado = AnexoDoPedido;
export type RespostaAnexoEnviado = z.infer<typeof RespostaAnexoEnviado>;

/**
 * `POST /api/agente/evidencias`: a evidência do próprio ticket; `dados` chega já lido e cada anexo cita um já enviado.
 */
export const PedidoEvidenciaAdd = z.object({
  ticket: EnderecoDoTicket,
  tipo: z.string(),
  dados: z.unknown().optional(),
  anexos: z.array(AnexoDoPedido).default([]),
});
export type PedidoEvidenciaAdd = z.infer<typeof PedidoEvidenciaAdd>;

/**
 * A evidência gravada pelo `PedidoEvidenciaAdd`.
 */
export const RespostaEvidenciaAdd = z.object({
  ticket: EnderecoDoTicket,
  tipo: TipoEvidencia,
  veredito: Veredito.optional(),
});
export type RespostaEvidenciaAdd = z.infer<typeof RespostaEvidenciaAdd>;

/**
 * `POST /api/agente/e2e/vez`: pede a vez do e2e do projeto do agente, ou renova a que ele já tem; sem corpo. `ocupante` é o
 * endereço do ticket que está com a vez (o do próprio agente quando `tem_a_vez`).
 */
export const RespostaVezDoE2E = z.object({ tem_a_vez: z.boolean(), ocupante: EnderecoDoTicket });
export type RespostaVezDoE2E = z.infer<typeof RespostaVezDoE2E>;

/** `POST /api/agente/e2e/vez/liberar`: o agente devolve a vez do e2e; sem corpo. */
export const RespostaVezDoE2ELiberada = z.object({ liberada: z.literal(true) });
export type RespostaVezDoE2ELiberada = z.infer<typeof RespostaVezDoE2ELiberada>;

/**
 * O erro de qualquer endpoint: a `mensagem` é o que o CLI imprime no stderr (já com a orientação entre parênteses),
 * `orientacao` é essa orientação à parte e `codigo_de_saida` o código do CLI (1 erro, 2 uso inválido).
 */
export const ErroDaApiDoAgente = z.object({
  mensagem: z.string(),
  orientacao: z.string().optional(),
  codigo_de_saida: z.union([z.literal(1), z.literal(2)]),
});
export type ErroDaApiDoAgente = z.infer<typeof ErroDaApiDoAgente>;
