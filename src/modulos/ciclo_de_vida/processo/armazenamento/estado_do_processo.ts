/**
 * As tabelas do Processo (MELHORIAS §5.1): as Tentativas, as Decisões dos gates, o progresso do encerramento e as
 * históricas da iteração e da proposta. Este é o único arquivo que fala SQL com elas; o agregado da demanda as carrega e
 * grava por aqui, depois dos itens de Planejamento e do PR final, de que dependem.
 */
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { type Ator, Endereco, type NomeGate, type ResultadoDaTentativa } from "../../etapas/publico.ts";
import {
  agruparColunasDoCampo,
  apagarLinhasQueSumiram,
  gravarLinhasNovasEMudadas,
  type LinhaDaTabela,
  semNulos,
  type TabelaDoAgregado,
} from "../../../../shared/armazenamento/linhas/diferenca_do_agregado.ts";
import type { AgregadoDemanda, EncerramentoAnterior, ProblemaDaDemanda } from "../nucleo/agregado/agregado_demanda.ts";
import type { Decisao } from "../nucleo/gate.ts";
import type { ProgressoEncerramento } from "../nucleo/progresso_do_encerramento.ts";
import { Tentativa } from "../nucleo/tentativa.ts";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import type { LinhasDoAgregado } from "../../../../shared/armazenamento/linhas/linhas_do_agregado.ts";

/** O estado do desenvolvimento que o Processo grava, como o agregado da demanda o guarda. */
interface EstadoDoProcesso {
  readonly tentativas: readonly Tentativa[];
  readonly decisoes: readonly Decisao[];
  readonly encerramento?: ProgressoEncerramento;
  readonly problemas: readonly ProblemaDaDemanda[];
  readonly encerramentos_anteriores: readonly EncerramentoAnterior[];
  readonly acoes_externas?: AgregadoDemanda["acoes_externas"];
}

/** Um grupo de colunas opcionais que existe por inteiro ou não existe (`integracao`, `falha`, ...). */
const grupo = (campos: Record<string, unknown>) => (Object.values(campos).includes(null) ? null : campos);

const bit = (valor: boolean) => Number(valor);

/** O Ator nas colunas `<prefixo>_tipo` e `<prefixo>_trabalho_id`; a ferramenta e a sessão ficam fora delas. */
const colunasDoAtor = (prefixo: string, ator: Ator): LinhaDaTabela => ({
  [`${prefixo}_tipo`]: ator.tipo,
  [`${prefixo}_trabalho_id`]: ator.tipo === "agente" ? ator.trabalho_id : null,
});

/**
 * O resultado da Tentativa nas colunas `resultado_tipo`, `causa` e `motivo`. A `causa` é a da falha de infraestrutura
 * ou, em `interrompida`, o tipo do Ator que interrompeu.
 */
function colunasDoResultado(resultado: ResultadoDaTentativa | undefined): LinhaDaTabela {
  return {
    resultado_tipo: resultado?.tipo ?? null,
    causa:
      resultado?.tipo === "falha_infraestrutura"
        ? resultado.causa
        : resultado?.tipo === "interrompida"
          ? resultado.por.tipo
          : null,
    motivo: resultado && "motivo" in resultado ? (resultado.motivo ?? null) : null,
  };
}

/** O inverso de `colunasDoResultado`, para o domínio validar. */
function resultadoDaLinha({ resultado_tipo, causa, motivo }: Record<string, unknown>): unknown {
  if (resultado_tipo === null) return null;
  const semCausa = semNulos({ tipo: resultado_tipo, motivo });
  if (resultado_tipo === "interrompida") return { ...semCausa, por: { tipo: causa } };
  return causa === null ? semCausa : { ...semCausa, causa };
}

/** A linha de `tentativa` como o domínio a lê: o endereço do ticket e o resultado montados das colunas. */
const tentativaDaLinha = (linha: Record<string, unknown>) => ({
  ...semNulos({
    numero: linha.numero,
    processo_id: linha.processo_id,
    inicio: linha.inicio,
    fim: linha.fim,
    instrucao: linha.instrucao,
    migrada: linha.migrada === 1 || null,
    resultado: resultadoDaLinha(linha),
  }),
  ticket: Endereco.doTicket(String(linha.demanda_id), Number(linha.ticket_id)),
});

const lerJsonDaColuna = (valor: unknown): unknown => (typeof valor === "string" ? JSON.parse(valor) : null);

/** Decisão do Agente gravada antes da migração 37, sem execução: o `trabalho_id` não existe, mas o Ator exige um. */
const TRABALHO_ANTERIOR_A_MIGRACAO = "anterior-a-migracao-37";

/**
 * As tabelas, dos pais para os filhos: insere e atualiza nessa ordem e apaga na inversa (as FKs são RESTRICT). Todas
 * dependem da demanda e dos tickets, e a integração do encerramento, do PR final.
 */
const TABELAS_DO_PROCESSO: readonly TabelaDoAgregado<EstadoDoProcesso>[] = [
  {
    nome: "tentativa",
    chave: ["demanda_id", "ticket_id", "numero"],
    linhas: (estado) =>
      estado.tentativas.map(({ ticket, resultado, ...tentativa }) => ({
        demanda_id: ticket.demanda_id,
        ticket_id: Number(ticket.ticket_id),
        numero: tentativa.numero,
        processo_id: tentativa.processo_id ?? null,
        inicio: tentativa.inicio,
        fim: tentativa.fim ?? null,
        ...colunasDoResultado(resultado),
        instrucao: tentativa.instrucao ?? null,
        migrada: bit(tentativa.migrada === true),
      })),
  },
  {
    nome: "encerramento_demanda",
    chave: ["demanda_id"],
    linhas: ({ encerramento: e }) =>
      e
        ? [
            {
              demanda_id: e.demanda_id,
              branch: e.branch,
              base: e.base,
              sha_verificado: e.sha_verificado ?? null,
              aguardando_merge_humano: bit(e.aguardando_merge_humano === true),
              integracao_sha: e.integracao?.sha ?? null,
              conflito_ticket_id: e.conflito_pendente?.ticket_id ?? null,
              falha_etapa: e.falha?.etapa ?? null,
              falha_motivo: e.falha?.motivo ?? null,
            },
          ]
        : [],
  },
  {
    nome: "encerramento_anterior_demanda",
    chave: ["demanda_id", "numero"],
    linhas: (estado) =>
      estado.encerramentos_anteriores.map(({ demanda_id, numero, base, integracao, pr }) => ({
        demanda_id,
        numero,
        base,
        integracao_sha: integracao.sha,
        pr_numero: pr.numero,
        pr_url: pr.url,
        pr_head: pr.head,
        pr_estado: pr.estado,
        pr_atualizado_em: pr.atualizado_em,
      })),
  },
  {
    nome: "limpeza_pendente_encerramento",
    chave: ["demanda_id", "limpeza_pendente"],
    linhas: ({ encerramento: e }) =>
      e?.limpeza_pendente.map((limpeza_pendente) => ({ demanda_id: e.demanda_id, limpeza_pendente })) ?? [],
  },
  {
    nome: "decisao_ticket",
    chave: ["demanda_id", "ticket_id", "decisao_id"],
    linhas: (estado) =>
      estado.decisoes.map(({ por, ...decisao }) => ({
        ...decisao,
        ...colunasDoAtor("por", por),
        por_ferramenta: (por.tipo === "auditor" && por.via?.ferramenta) || null,
        por_sessao: (por.tipo === "auditor" && por.via?.sessao) || null,
        nota: decisao.nota ?? null,
        motivo: decisao.motivo ?? null,
        defeitos: decisao.defeitos === undefined ? null : JSON.stringify(decisao.defeitos),
        conferencia: decisao.conferencia === undefined ? null : JSON.stringify(decisao.conferencia),
      })),
  },
  {
    nome: "problema_demanda",
    chave: ["demanda_id", "numero"],
    linhas: (estado) =>
      estado.problemas.map((problema) => ({
        ...problema,
        checks_falhos: problema.checks_falhos === undefined ? null : JSON.stringify(problema.checks_falhos),
        comentarios_abertos: problema.comentarios_abertos ?? null,
      })),
  },
  {
    nome: "acao_externa_demanda",
    chave: ["demanda_id", "numero"],
    linhas: (estado) => estado.acoes_externas?.map((acao) => ({ ...acao, ticket_id: acao.ticket_id ?? null })) ?? [],
  },
];

/** Apaga o estado que sumiu entre `antes` e `depois`; vem antes de apagar os PRs e os itens de Planejamento. */
export const apagarEstadoQueSumiu = (
  banco: DatabaseSync,
  antes: EstadoDoProcesso | undefined,
  depois: EstadoDoProcesso,
): void => {
  apagarLinhasQueSumiram(banco, TABELAS_DO_PROCESSO, antes, depois);
};

/** Insere o estado novo e atualiza o que mudou; vem depois de gravar os itens de Planejamento e os PRs. */
export const gravarEstadoNovoEMudado = (
  banco: DatabaseSync,
  antes: EstadoDoProcesso | undefined,
  depois: EstadoDoProcesso,
): void => {
  gravarLinhasNovasEMudadas(banco, TABELAS_DO_PROCESSO, antes, depois);
};

/** Os encerramentos que a demanda guardou ao ser reaberta, como estão no banco, para o agregado validar. */
export const carregarEncerramentosAnteriores = (linhasDaDemanda: LinhasDoAgregado) =>
  linhasDaDemanda("encerramento_anterior_demanda").map((linha) => ({
    demanda_id: linha.demanda_id,
    numero: linha.numero,
    base: linha.base,
    integracao: { sha: linha.integracao_sha },
    pr: {
      numero: linha.pr_numero,
      url: linha.pr_url,
      head: linha.pr_head,
      estado: linha.pr_estado,
      atualizado_em: linha.pr_atualizado_em,
    },
  }));

/** O estado do Processo da demanda, como está no banco, para o agregado validar. */
export function carregarEstadoDoProcesso(linhasDaDemanda: LinhasDoAgregado, demandaId: string) {
  const [encerramento] = linhasDaDemanda("encerramento_demanda");
  const acoesExternas = linhasDaDemanda("acao_externa_demanda");
  return {
    ...(acoesExternas.length > 0 && { acoes_externas: acoesExternas.map(semNulos) }),
    ...(encerramento && {
      encerramento: semNulos({
        demanda_id: demandaId,
        branch: encerramento.branch,
        base: encerramento.base,
        sha_verificado: encerramento.sha_verificado,
        aguardando_merge_humano: encerramento.aguardando_merge_humano === 1 || null,
        integracao: grupo({ sha: encerramento.integracao_sha }),
        limpeza_pendente: linhasDaDemanda("limpeza_pendente_encerramento").map((limpeza) => limpeza.limpeza_pendente),
        conflito_pendente: grupo({ ticket_id: encerramento.conflito_ticket_id }),
        falha: grupo({ etapa: encerramento.falha_etapa, motivo: encerramento.falha_motivo }),
      }),
    }),
    problemas: linhasDaDemanda("problema_demanda").map((problema) =>
      semNulos({ ...problema, checks_falhos: lerJsonDaColuna(problema.checks_falhos) }),
    ),
    tentativas: linhasDaDemanda("tentativa").map(tentativaDaLinha),
    decisoes: linhasDaDemanda("decisao_ticket").map(({ por_ferramenta, por_sessao, ...decisao }) =>
      semNulos(
        agruparColunasDoCampo(
          {
            ...decisao,
            por_via: grupo({ ferramenta: por_ferramenta, sessao: por_sessao }),
            por_trabalho_id:
              decisao.por_tipo === "agente" ? (decisao.por_trabalho_id ?? TRABALHO_ANTERIOR_A_MIGRACAO) : null,
            defeitos: lerJsonDaColuna(decisao.defeitos),
            conferencia: lerJsonDaColuna(decisao.conferencia),
          },
          "por",
        ),
      ),
    ),
  };
}

/**
 * As Tentativas das demandas, em lote e sem carregar o agregado: na ordem em que aconteceram, cada uma com o endereço
 * do ticket dela.
 */
export const lerTentativasDasDemandas = (banco: DatabaseSync, demandaIds: readonly string[]): Tentativa[] =>
  z
    .array(Tentativa)
    .parse(
      banco
        .prepare("SELECT * FROM tentativa WHERE demanda_id IN (SELECT value FROM json_each(?)) ORDER BY rowid")
        .all(JSON.stringify(demandaIds))
        .map(tentativaDaLinha),
    );

/** Uma Decisão de gate lida em lote: o ticket dela, o resultado, a nota (`null` sem nota) e quando foi tomada. */
interface ResumoDaDecisao {
  demanda_id: string;
  ticket_id: number;
  resultado: "aprovado" | "reprovado";
  nota: number | null;
  em: string;
}

/** As Decisões das demandas, em lote e sem carregar o agregado; com `periodo`, só as tomadas em `[inicio, fim)`. */
export const decisoesEmLote = (
  banco: DatabaseSync,
  filtro: { demandas: readonly string[]; periodo?: { inicio?: string; fim?: string } },
): ResumoDaDecisao[] =>
  instrucaoPreparada(
    banco,
    `SELECT demanda_id, ticket_id, resultado, nota, em FROM decisao_ticket
       WHERE demanda_id IN (SELECT value FROM json_each($demandas))
         AND ($inicio IS NULL OR em >= $inicio) AND ($fim IS NULL OR em < $fim)
       ORDER BY rowid`,
  )
    .all({
      demandas: JSON.stringify(filtro.demandas),
      inicio: filtro.periodo?.inicio ?? null,
      fim: filtro.periodo?.fim ?? null,
    })
    .map((linha) => ({
      demanda_id: linha.demanda_id as string,
      ticket_id: linha.ticket_id as number,
      resultado: linha.resultado as ResumoDaDecisao["resultado"],
      nota: linha.nota as number | null,
      em: linha.em as string,
    }));

/**
 * As demandas de `demandaIds` com uma Decisão aprovada do `gate`, lidas em lote sem carregar o agregado; a aprovação
 * anterior ao último problema registrado da demanda não conta.
 */
export const demandasComDecisaoAprovadaDoGate = (
  banco: DatabaseSync,
  gate: NomeGate,
  demandaIds: readonly string[],
): Set<string> =>
  new Set(
    instrucaoPreparada(
      banco,
      `SELECT DISTINCT demanda_id FROM decisao_ticket
         WHERE gate = $gate AND resultado = 'aprovado' AND demanda_id IN (SELECT value FROM json_each($demandas))
           AND ticket_id >= COALESCE(
             (SELECT MAX(p.ticket_id) FROM problema_demanda p WHERE p.demanda_id = decisao_ticket.demanda_id), 0)`,
    )
      .all({ gate, demandas: JSON.stringify(demandaIds) })
      .map((linha) => linha.demanda_id as string),
  );

/** As Tentativas reprovadas das demandas, em lote, só com o ticket e o início; com `periodo`, as iniciadas em `[inicio, fim)`. */
export const tentativasReprovadasEmLote = (
  banco: DatabaseSync,
  filtro: { demandas: readonly string[]; periodo?: { inicio?: string; fim?: string } },
): { demanda_id: string; ticket_id: number; inicio: string }[] =>
  instrucaoPreparada(
    banco,
    `SELECT demanda_id, ticket_id, inicio FROM tentativa
       WHERE resultado_tipo = 'reprovacao' AND demanda_id IN (SELECT value FROM json_each($demandas))
         AND ($inicio IS NULL OR inicio >= $inicio) AND ($fim IS NULL OR inicio < $fim)
       ORDER BY rowid`,
  )
    .all({
      demandas: JSON.stringify(filtro.demandas),
      inicio: filtro.periodo?.inicio ?? null,
      fim: filtro.periodo?.fim ?? null,
    })
    .map((linha) => ({
      demanda_id: linha.demanda_id as string,
      ticket_id: linha.ticket_id as number,
      inicio: linha.inicio as string,
    }));

/**
 * Apaga todo o estado do Processo das demandas (a remoção do projeto), antes dos itens de Planejamento e das próprias
 * demandas; a proposta sai também quando foi ela que criou uma das demandas.
 */
export function apagarEstadoDoProcessoDasDemandas(banco: DatabaseSync, demandaIds: readonly string[]): void {
  const dasDemandas = "(SELECT value FROM json_each($demandas))";
  const apagar = (tabela: string, onde = `demanda_id IN ${dasDemandas}`) =>
    banco.prepare(`DELETE FROM ${tabela} WHERE ${onde}`).run({ demandas: JSON.stringify(demandaIds) });
  apagar("acao_externa_demanda");
  apagar("problema_demanda");
  apagar("encerramento_anterior_demanda");
  apagar("iteracao_demanda");
  apagar("proposta_demanda", `demanda_id IN ${dasDemandas} OR demanda_criada_id IN ${dasDemandas}`);
  apagar("decisao_ticket");
  apagar("limpeza_pendente_encerramento");
  apagar("encerramento_demanda");
  apagar("tentativa");
}
