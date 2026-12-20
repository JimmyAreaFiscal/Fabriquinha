/**
 * O contrato das rotas da Configuração (F7 §4.2): o que cada resposta e cada formulário carregam. Só tipos e schemas.
 */
import { z } from "zod";
import { ConfiguracaoAgente, EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { Modelo } from "../../../../modulos/sessoes/publico.ts";
import { ComandosDePreparacao, Projeto } from "../../../../modulos/demandas/publico.ts";
import { Hospedagem } from "../../../../modulos/repositorio/publico.ts";
import { Id } from "../../../../shared/nucleo/primitivos.ts";
import { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";

/** `GET` e `POST /api/configuracao`: a configuração do F4 §3 e a próxima busca do agendador, só ligado. */
export const EstadoDaConfiguracao = z.strictObject({
  agendadorAtivo: z.boolean(),
  intervaloMin: z.number(),
  timeoutMin: z.number(),
  ociosidadeMin: z.number(),
  proximaBusca: z.string().nullable(),
});
export type EstadoDaConfiguracao = z.infer<typeof EstadoDaConfiguracao>;

const AmbienteDoConjunto = z.strictObject({
  id: z.string(),
  container_id: z.string(),
  imagem: z.string(),
  slot: z.number().nullable(),
  /** A instalação do harness do host com que o container nasceu; a tela não a mostra. */
  instalacao_do_harness: z.string().nullable(),
  estado: z.enum(["alocado", "sujo", "eliminado"]),
  alocado_para: z.string().nullable(),
  criado_em: z.string(),
  liberado_em: z.string().nullable(),
  /** O uso de CPU (em núcleos) e de memória medido agora; ausente no host local ou quando o docker não responde. */
  medido: z.strictObject({ cpus: z.number(), memoria_mb: z.number() }).optional(),
});

/** `GET` e `POST /api/ambiente`: o tipo e os limites gravados, e o conjunto de containers da Fabriquinha. */
export const EstadoDoAmbiente = z.strictObject({
  configuracao: ConfiguracaoDoAmbiente,
  conjunto: z.array(AmbienteDoConjunto),
});
export type EstadoDoAmbiente = z.infer<typeof EstadoDoAmbiente>;

/** A persona alocada e a sobreposição do effort e do modelo dela; o campo ausente vale a persona padrão, o effort e o modelo da persona. */
const AlocacaoDaPersona = z.strictObject({
  persona_id: Id.optional(),
  effort: ConfiguracaoAgente.shape.effort,
  modelo: Modelo.optional(),
});

/** A alocação de cada etapa; a etapa ausente usa a persona padrão. */
const ConfiguracoesPorEtapa = z.partialRecord(EtapaTicket, AlocacaoDaPersona);

/** `GET /api/projetos`, `GET /api/projetos/:nome` e os `POST`: o projeto com a persona e o effort de cada etapa. */
export const ProjetoCadastrado = Projeto.extend({ configuracoes: ConfiguracoesPorEtapa });
export type ProjetoCadastrado = z.infer<typeof ProjetoCadastrado>;
export const ProjetosCadastrados = z.array(ProjetoCadastrado);

/** `GET /api/modelos`: todos os pares que o pi conhece. */
export const ModelosDoPi = z.array(Modelo);

/** `DELETE /api/projetos/:nome`: o que sobrou no disco depois que o banco foi limpo. */
export const ProjetoRemovido = z.strictObject({ avisos: z.array(z.string()) });

/** O projeto como o formulário manda: a hospedagem, que ele só mostra, é ignorada; o F5 a deduz do remoto. */
export const FormularioDoProjeto = Projeto.pick({
  nome: true,
  raiz_git: true,
  branch_base: true,
  harness: true,
  arquivos_de_dependencias: true,
}).extend({
  hospedagem: Hospedagem.optional(),
  preparacao: ComandosDePreparacao,
  instalacao: ComandosDePreparacao,
  configuracoes: ConfiguracoesPorEtapa,
  auditor_automatico: AlocacaoDaPersona.optional(),
});

/** O nome é a chave e não muda (C19): o do caminho vale, e o do corpo é ignorado. */
export const FormularioDeEdicaoDoProjeto = FormularioDoProjeto.extend({ nome: z.unknown() });
