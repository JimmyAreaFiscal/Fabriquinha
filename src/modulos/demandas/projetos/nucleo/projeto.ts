/**
 * O único Projeto (CONCEITOS.md §13): o repositório, a hospedagem, o SonarQube, a alocação das personas por Etapa e as
 * Verificações. O formato é validado aqui; repositório, branch e remoto são conferidos antes da gravação (F5 §2). A
 * persona alocada, que traz o modelo, é conferida pelo cadastro: aqui ela só tem formato.
 */
import { isAbsolute } from "node:path";
import { z } from "zod";
import { Id, Slug } from "../../../../shared/nucleo/primitivos.ts";
import { ConfiguracaoAgente, type EtapaTicket } from "../../../ciclo_de_vida/publico.ts";
import { Hospedagem } from "../../../repositorio/publico.ts";

const Comando = z.string().trim().min(1);
const Texto = z.string().min(1);
const CaminhoAbsoluto = z.string().refine(isAbsolute, "caminho absoluto");
const NomeDeBranch = Texto;

/** Relativo à raiz git: sem absoluto POSIX/Windows (`/x`, `\x`, `C:\x`) e sem segmento `..`. */
const CaminhoRelativo = z
  .string()
  .min(1)
  .refine((c) => !/^([/\\]|[A-Za-z]:)/.test(c), "use caminho relativo à raiz git")
  .refine((c) => !c.split(/[/\\]/).includes(".."), "travessia com .. não é permitida");

const Effort = ConfiguracaoAgente.shape.effort.unwrap();
const ModeloDoAgente = ConfiguracaoAgente.shape.modelo.unwrap();

/** As Etapas que lançam agente, em ordem alfabética: `encerrar_demanda` e `entender_e_desenhar` não rodam agente. */
export const ETAPAS_COM_AGENTE = [
  "ajustar_resultado",
  "encerrar_rodada",
  "implementar",
  "planejar",
  "resolver_conflito",
  "revisar_demanda",
  "revisar_rodada",
] as const satisfies readonly EtapaTicket[];
const EtapaComAgente = z.enum(ETAPAS_COM_AGENTE);
type EtapaComAgente = z.infer<typeof EtapaComAgente>;

/**
 * Os ids das personas padrão, que as migrações das personas criam nesta ordem.
 * A equipe padrão (Johnny Dev, Ruth Tech Lead, Amanda QA, Montesquieu Revisor e Fátima) é a alocação de partida das etapas.
 */
export const PERSONA_DESENVOLVIMENTO = 1;
const PERSONA_JOHNNY_DEV = 4;
const PERSONA_RUTH_TECH_LEAD = 5;
const PERSONA_AMANDA_QA = 6;
const PERSONA_MONTESQUIEU_REVISOR = 7;
const PERSONA_FATIMA = 8;

export const PERSONA_PADRAO_DA_ETAPA: Record<EtapaComAgente, number> = {
  ajustar_resultado: PERSONA_JOHNNY_DEV,
  encerrar_rodada: PERSONA_FATIMA,
  implementar: PERSONA_JOHNNY_DEV,
  planejar: PERSONA_RUTH_TECH_LEAD,
  resolver_conflito: PERSONA_JOHNNY_DEV,
  revisar_demanda: PERSONA_MONTESQUIEU_REVISOR,
  revisar_rodada: PERSONA_AMANDA_QA,
};

export const nomeDaEtapa = (etapa: string): string =>
  etapa.charAt(0).toUpperCase() + etapa.slice(1).replaceAll("_", " ");

export const etapasDeQueAPersonaEhPadrao = (personaId: number): string[] => [
  ...ETAPAS_COM_AGENTE.filter((etapa) => PERSONA_PADRAO_DA_ETAPA[etapa] === personaId),
  ...(personaId === PERSONA_DESENVOLVIMENTO ? ["auditor_automatico"] : []),
];

/** A persona alocada à Etapa, com a sobreposição do effort e do modelo dela; sem `effort` ou `modelo`, vale o da persona. */
const AlocacaoDaEtapa = z.strictObject({
  etapa: EtapaComAgente,
  persona_id: Id,
  effort: Effort.optional(),
  modelo: ModeloDoAgente.optional(),
});
type AlocacaoDaEtapa = z.infer<typeof AlocacaoDaEtapa>;

const FitnessFunctionProjeto = z.strictObject({
  nome: Slug,
  comando: Comando,
  descricao: z.string().trim().min(1).max(300),
});

const LinguagemProjeto = z.strictObject({
  caminho: CaminhoRelativo,
  linguagem: Texto,
  comando_teste: Comando,
});

const ConfiguracaoE2E = z.strictObject({
  caminho_linguagem: CaminhoRelativo,
  comando_build: Comando,
  comando_execucao: Comando,
  codigo_falha: z.number().int().min(1).max(255),
});

const GlobE2E = z.strictObject({ caminho_linguagem: CaminhoRelativo, glob: CaminhoRelativo });

const repetido = (chaves: string[]): boolean => new Set(chaves).size !== chaves.length;

/** Toda Etapa com agente tem persona: a que não veio alocada recebe a padrão, e a lista sai na ordem de `ETAPAS_COM_AGENTE`. */
const completarComAsPersonasPadrao = (alocadas: AlocacaoDaEtapa[]): AlocacaoDaEtapa[] =>
  ETAPAS_COM_AGENTE.map(
    (etapa) =>
      alocadas.find((alocada) => alocada.etapa === etapa) ?? { etapa, persona_id: PERSONA_PADRAO_DA_ETAPA[etapa] },
  );

const Etapas = z
  .array(AlocacaoDaEtapa)
  .refine((etapas) => !repetido(etapas.map((e) => e.etapa)), "etapa repetida")
  .default([])
  .transform(completarComAsPersonasPadrao);

/** Lista obrigatória e não vazia, ou opcional e vazia por padrão. */
const lista = <Item extends z.ZodType>(item: Item, obrigatoria: boolean) =>
  obrigatoria ? z.array(item).min(1) : z.array(item).default([]);

/** Os comandos que rodam, em ordem, ao criar a worktree. */
export const ComandosDePreparacao = z.array(Comando).default([]);

/** `obrigatoria`: a configuração SDLC exige ao menos uma fitness function e uma linguagem; sem ela, vale o projeto recém-cadastrado. */
const verificacoesComSdlc = (obrigatoria: boolean) =>
  z
    .strictObject({
      preparacao: ComandosDePreparacao,
      instalacao: ComandosDePreparacao,
      fitness: lista(FitnessFunctionProjeto, obrigatoria),
      linguagens: lista(LinguagemProjeto, obrigatoria),
      e2e: z.array(ConfiguracaoE2E).default([]),
      globs: z.array(GlobE2E).default([]),
    })
    .superRefine((v, ctx) => {
      const erro = (path: string, message: string) => {
        ctx.addIssue({ code: "custom", path: [path], message });
      };
      if (repetido(v.fitness.map((f) => f.nome))) erro("fitness", "nome de fitness function repetido");
      if (repetido(v.linguagens.map((l) => l.caminho))) erro("linguagens", "caminho de linguagem repetido");
      if (repetido(v.e2e.map((e) => e.caminho_linguagem))) erro("e2e", "E2E repetido para o mesmo caminho");
      if (repetido(v.globs.map((g) => JSON.stringify([g.caminho_linguagem, g.glob])))) erro("globs", "glob repetido");

      const caminhos = new Set(v.linguagens.map((l) => l.caminho));
      const comE2E = new Set(v.e2e.map((e) => e.caminho_linguagem));
      if (v.e2e.some((e) => !caminhos.has(e.caminho_linguagem))) erro("e2e", "E2E para linguagem/caminho inexistente");
      if (v.globs.some((g) => !comE2E.has(g.caminho_linguagem))) erro("globs", "glob sem E2E correspondente");
      if ([...comE2E].some((c) => !v.globs.some((g) => g.caminho_linguagem === c)))
        erro("e2e", "E2E exige ao menos um glob");
    });

const SEM_VERIFICACOES = { preparacao: [], instalacao: [], fitness: [], linguagens: [], e2e: [], globs: [] };

const CAMPOS_DO_PROJETO = {
  nome: Slug,
  raiz_git: CaminhoAbsoluto,
  branch_base: NomeDeBranch,
  hospedagem: Hospedagem,
  chave_sonarqube: Texto,
  harness: z.enum(["pi", "claude-code"]).default("pi"),
  etapas: Etapas,
  persona_auditor_automatico: Id.default(PERSONA_DESENVOLVIMENTO),
  effort_auditor_automatico: Effort.optional(),
  modelo_auditor_automatico: ModeloDoAgente.optional(),
  arquivos_de_dependencias: z.array(CaminhoRelativo).min(1).optional(),
};

export const Projeto = z.strictObject({
  ...CAMPOS_DO_PROJETO,
  verificacoes: verificacoesComSdlc(false).default(SEM_VERIFICACOES),
});

/** O projeto com a configuração SDLC completa: o que a rota da configuração SDLC grava. */
export const ProjetoConfigurado = z.strictObject({
  ...CAMPOS_DO_PROJETO,
  verificacoes: verificacoesComSdlc(true),
});

export type Projeto = z.infer<typeof Projeto>;
