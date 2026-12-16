/**
 * As sessões (`trabalho_agentico`) e as execuções delas (`processo_do_trabalho`). As funções puras de
 * nucleo/sessao.ts operam sobre o que foi lido; a gravação é por upsert do que foi carregado, nunca apaga.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { z } from "zod";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { ConfiguracaoDoModelo, Modelo } from "../../modelos/publico.ts";
import {
  type ContextoDaConversa,
  type ContextoDaSessao,
  type ContextoDeTicketOuDeConversa,
  Execucao,
  type IdDaExecucao,
  type IdDaSessao,
  Sessao,
  SessaoDeTicketOuDeConversa,
  type SessaoDoContexto,
} from "../nucleo/sessao.ts";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import { apagarUsoDasExecucoes, apagarUsoDeclaradoDasDemandas } from "../../metricas_de_execucao/publico.ts";

/** O contexto de uma leitura: o ticket, ou a demanda inteira com `ticket_id` nulo. */
export interface ContextoDaLeitura {
  demanda_id: string;
  ticket_id: number | null;
}

export interface SessoesEExecucoes<S extends SessaoDeTicketOuDeConversa = Sessao> {
  sessoes: S[];
  execucoes: Execucao[];
}

type Linha = Record<string, SQLInputValue>;

/** No banco o ausente é NULL; no domínio, campo opcional sem a chave. */
const semNulos = (linha: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(linha).filter(([, valor]) => valor !== null));

/** As colunas planas `modelo_provedor`, `modelo_nome` e `effort` da execução; o ausente é NULL. */
const colunasDaConfiguracao = (configuracao: ConfiguracaoDoModelo | undefined) => ({
  modelo_provedor: configuracao?.modelo?.provedor ?? null,
  modelo_nome: configuracao?.modelo?.nome ?? null,
  effort: configuracao?.effort ?? null,
});

/** A linha lida sem as três colunas e com `configuracao_agente`, que só existe se alguma tinha valor. */
function linhaComConfiguracao({ modelo_provedor: provedor, modelo_nome: nome, effort, ...resto }: Linha) {
  const configuracao = {
    ...(provedor !== null && { modelo: { provedor, nome } }),
    ...(effort !== null && { effort }),
  };
  return { ...resto, ...(Object.keys(configuracao).length > 0 && { configuracao_agente: configuracao }) };
}

/** A linha de `processo_do_trabalho` como a Execução a lê. */
const execucaoDaLinha = (linha: Linha) => ({
  ...semNulos(linhaComConfiguracao(linha)),
  fim: linha.fim,
  falha: linha.falha === 1,
});

const SESSAO_COM_PERSONA = `SELECT trabalho_agentico.*, conversa_com_persona.persona_id FROM trabalho_agentico
  LEFT JOIN conversa_com_persona ON conversa_com_persona.trabalho_id = trabalho_agentico.id`;

const DO_TICKET = "demanda_id = $demanda_id AND ($ticket_id IS NULL OR ticket_id = $ticket_id)";

const DA_CONVERSA = "id IN (SELECT trabalho_id FROM conversa_com_persona WHERE persona_id = $persona_id)";

/** As sessões do contexto e as execuções delas, na ordem em que foram criadas. */
export function lerSessoesEExecucoes<C extends ContextoDaLeitura | ContextoDaConversa>(
  banco: DatabaseSync,
  contexto: C,
): SessoesEExecucoes<SessaoDoContexto<C>> {
  const conversa = "persona_id" in contexto;
  const DO_CONTEXTO = conversa ? DA_CONVERSA : DO_TICKET;
  const filtro: Record<string, SQLInputValue> = conversa
    ? { persona_id: contexto.persona_id }
    : { demanda_id: contexto.demanda_id, ticket_id: contexto.ticket_id };
  const ler = (sql: string) => banco.prepare(sql).all(filtro);
  return {
    sessoes: z
      .array(SessaoDeTicketOuDeConversa)
      .parse(
        ler(`${SESSAO_COM_PERSONA} WHERE ${DO_CONTEXTO} ORDER BY trabalho_agentico.rowid`).map(semNulos),
      ) as SessaoDoContexto<C>[],
    execucoes: z
      .array(Execucao)
      .parse(
        ler(
          `SELECT * FROM processo_do_trabalho WHERE trabalho_id IN (SELECT id FROM trabalho_agentico WHERE ${DO_CONTEXTO}) ORDER BY rowid`,
        ).map(execucaoDaLinha),
      ),
  };
}

/** Linha já carregada (chave em `existentes`) é atualizada; linha nova é INSERT simples, então id de outro contexto falha por PK. */
function gravarPorId(
  banco: DatabaseSync,
  tabela: string,
  linhas: (Linha & { id: string })[],
  existentes: ReadonlySet<string>,
): void {
  for (const linha of linhas) {
    const colunas = Object.keys(linha);
    const insert = `INSERT INTO ${tabela} (${colunas.join(", ")}) VALUES (${colunas.map((c) => "$" + c).join(", ")})`;
    const sets = colunas.filter((c) => c !== "id").map((c) => `${c} = excluded.${c}`);
    banco
      .prepare(existentes.has(linha.id) ? `${insert} ON CONFLICT (id) DO UPDATE SET ${sets.join(", ")}` : insert)
      .run(linha);
  }
}

const colunasDaSessao = (sessao: SessaoDeTicketOuDeConversa) =>
  "persona_id" in sessao
    ? {
        id: sessao.id,
        demanda_id: null,
        ticket_id: null,
        modo: sessao.modo,
        conversa_referencia: sessao.conversa_referencia,
      }
    : sessao;

/** Grava `depois` sobre o que foi lido em `antes`; quem chama roda dentro da unidade de trabalho. */
export function gravarSessoesEExecucoes(
  banco: DatabaseSync,
  antes: SessoesEExecucoes<SessaoDeTicketOuDeConversa>,
  depois: SessoesEExecucoes<SessaoDeTicketOuDeConversa>,
): void {
  const ids = (linhas: readonly { id: string }[]) => new Set(linhas.map(({ id }) => id));
  gravarPorId(banco, "trabalho_agentico", depois.sessoes.map(colunasDaSessao), ids(antes.sessoes));
  for (const sessao of depois.sessoes) {
    if ("persona_id" in sessao)
      banco
        .prepare("INSERT OR IGNORE INTO conversa_com_persona (trabalho_id, persona_id) VALUES (?, ?)")
        .run(sessao.id, sessao.persona_id);
  }
  gravarPorId(
    banco,
    "processo_do_trabalho",
    depois.execucoes.map(({ configuracao_agente, ...execucao }) => ({
      ...execucao,
      fim: execucao.fim ?? null,
      falha: Number(execucao.falha),
      grupo_processo: execucao.grupo_processo ?? null,
      persona_id: execucao.persona_id ?? null,
      ...colunasDaConfiguracao(configuracao_agente),
    })),
    ids(antes.execucoes),
  );
}

/** O que escolhe as execuções em lote; os filtros se somam, e o período `[inicio, fim)` é o do início da execução. */
export interface FiltroDasExecucoes {
  sessoes?: readonly IdDaSessao[];
  contexto?: { demanda_id: string; ticket_id?: number };
  /** Os contextos de várias demandas de uma vez (as Métricas pedem as de um projeto ou de todos). */
  demandas?: readonly string[];
  periodo?: { inicio?: string; fim?: string };
}

/**
 * O FROM e o WHERE do filtro e os parâmetros deles. Só entra a restrição do filtro presente: um `$x IS NULL OR` impediria
 * o SQLite de partir da sessão, da demanda ou do período pelo índice.
 */
function sqlDoFiltro(filtro: FiltroDasExecucoes): { sql: string; parametros: Record<string, SQLInputValue> } {
  const condicoes: string[] = [];
  const parametros: Record<string, SQLInputValue> = {};
  const restringir = (condicao: string, nome: string, valor: SQLInputValue | undefined) => {
    if (valor === undefined) return;
    condicoes.push(condicao);
    parametros[nome] = valor;
  };
  const emJson = (lista: readonly string[] | undefined) => (lista === undefined ? undefined : JSON.stringify(lista));
  restringir("s.id IN (SELECT value FROM json_each($sessoes))", "sessoes", emJson(filtro.sessoes));
  restringir("s.demanda_id IN (SELECT value FROM json_each($demandas))", "demandas", emJson(filtro.demandas));
  restringir("s.demanda_id = $demanda_id", "demanda_id", filtro.contexto?.demanda_id);
  restringir("s.ticket_id = $ticket_id", "ticket_id", filtro.contexto?.ticket_id);
  restringir("e.inicio >= $inicio", "inicio", filtro.periodo?.inicio);
  restringir("e.inicio < $fim", "fim", filtro.periodo?.fim);
  const onde = condicoes.length > 0 ? condicoes.join(" AND ") : "1";
  return {
    sql: `FROM processo_do_trabalho e JOIN trabalho_agentico s ON s.id = e.trabalho_id WHERE ${onde}`,
    parametros,
  };
}

/** As execuções do filtro, para o Uso em lote, na ordem em que foram criadas. */
export function execucoesDoFiltro(banco: DatabaseSync, filtro: FiltroDasExecucoes): IdDaExecucao[] {
  const { sql, parametros } = sqlDoFiltro(filtro);
  return instrucaoPreparada(banco, `SELECT e.id ${sql} ORDER BY e.rowid`)
    .all(parametros)
    .map(({ id }) => String(id));
}

/** Uma execução lida em lote, com o contexto da sessão dela e quanto durou. */
interface ExecucaoDoLote extends ContextoDaSessao {
  id: IdDaExecucao;
  sessao: IdDaSessao;
  inicio: string;
  falha: boolean;
  /** `null` na execução anterior à atribuição por persona. */
  persona_id: number | null;
  /** 0 enquanto não terminou; um relógio que volta não deixa negativa. */
  duracaoMs: number;
}

/** As execuções do filtro com o contexto e a duração, sem ler conversa nem Uso, na ordem do início. */
export function execucoesEmLote(banco: DatabaseSync, filtro: FiltroDasExecucoes): ExecucaoDoLote[] {
  const { sql, parametros } = sqlDoFiltro(filtro);
  return instrucaoPreparada(
    banco,
    `SELECT e.id, e.trabalho_id, s.demanda_id, s.ticket_id, e.inicio, e.falha, e.persona_id,
         MAX(0, ROUND((julianday(COALESCE(e.fim, e.inicio)) - julianday(e.inicio)) * 86400000)) AS duracao_ms
       ${sql} ORDER BY e.inicio, e.id`,
  )
    .all(parametros)
    .map((linha) => ({
      id: String(linha.id),
      sessao: String(linha.trabalho_id),
      demanda_id: String(linha.demanda_id),
      ticket_id: Number(linha.ticket_id),
      inicio: String(linha.inicio),
      falha: linha.falha === 1,
      persona_id: linha.persona_id === null ? null : Number(linha.persona_id),
      duracaoMs: Number(linha.duracao_ms),
    }));
}

/** O modelo e o início de cada execução de `execucoes` que rodou com modelo conhecido, na ordem em que foram criadas. */
export const modelosDasExecucoes = (
  banco: DatabaseSync,
  execucoes: readonly IdDaExecucao[],
): { id: IdDaExecucao; modelo: Modelo; inicio: string }[] =>
  instrucaoPreparada(
    banco,
    `SELECT id, modelo_provedor, modelo_nome, inicio FROM processo_do_trabalho
       WHERE modelo_nome IS NOT NULL AND id IN (SELECT value FROM json_each(?)) ORDER BY rowid`,
  )
    .all(JSON.stringify(execucoes))
    .map((linha) => ({
      id: String(linha.id),
      modelo: { provedor: String(linha.modelo_provedor), nome: String(linha.modelo_nome) },
      inicio: String(linha.inicio),
    }));

/** O contexto de uma linha com `demanda_id`, `ticket_id` e `persona_id`: o da conversa quando há persona. */
const contextoDaLinha = ({
  demanda_id,
  ticket_id,
  persona_id,
}: Record<string, unknown>): ContextoDeTicketOuDeConversa =>
  persona_id === null ? ({ demanda_id, ticket_id } as ContextoDaSessao) : { persona_id: Number(persona_id) };

/** Uma execução sem fim, com o contexto da sessão dela, o grupo do harness e o Ambiente que a lançou. */
type ExecucaoAberta = ContextoDeTicketOuDeConversa & {
  id: IdDaExecucao;
  trabalho_id: IdDaSessao;
  grupo_processo: number | null;
  ambiente_id: string;
};

/** As execuções sem fim de qualquer contexto: no reinício do serviço, todas são de uma instância anterior. */
export const execucoesAbertas = (banco: DatabaseSync): ExecucaoAberta[] =>
  banco
    .prepare(
      `SELECT e.id, e.trabalho_id, s.demanda_id, s.ticket_id, c.persona_id, e.grupo_processo, e.ambiente_id
         FROM processo_do_trabalho e JOIN trabalho_agentico s ON s.id = e.trabalho_id
         LEFT JOIN conversa_com_persona c ON c.trabalho_id = s.id WHERE e.fim IS NULL ORDER BY e.rowid`,
    )
    .all()
    .map(
      (linha) =>
        ({
          id: linha.id,
          trabalho_id: linha.trabalho_id,
          grupo_processo: linha.grupo_processo,
          ambiente_id: linha.ambiente_id,
          ...contextoDaLinha(linha),
        }) as unknown as ExecucaoAberta,
    );

/** O Ambiente que lançou a execução, para a recuperação da subida sinalizá-la pelo mesmo Ambiente depois de um reinício. */
export const gravarAmbienteDaExecucao = (banco: DatabaseSync, execucao: IdDaExecucao, ambienteId: string): void => {
  banco.prepare("UPDATE processo_do_trabalho SET ambiente_id = ? WHERE id = ?").run(ambienteId, execucao);
};

/** O contexto da sessão da execução, ou `undefined` se a execução não existe. */
export const contextoDaExecucao = (
  banco: DatabaseSync,
  execucao: IdDaExecucao,
): ContextoDeTicketOuDeConversa | undefined => {
  const linha = banco
    .prepare(
      `SELECT s.demanda_id, s.ticket_id, c.persona_id FROM processo_do_trabalho e JOIN trabalho_agentico s ON s.id = e.trabalho_id
         LEFT JOIN conversa_com_persona c ON c.trabalho_id = s.id WHERE e.id = ?`,
    )
    .get(execucao);
  return linha && contextoDaLinha(linha);
};

const hashDoToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** A execução de uma conversa com a persona: a sessão dela, a persona e se a execução já terminou. */
export interface ExecucaoDaConversa {
  execucao: IdDaExecucao;
  sessao: IdDaSessao;
  persona_id: number;
  terminada: boolean;
}

/** A execução de conversa com a persona pelo id dela ou pelo `token`; `undefined` se não é de uma conversa. */
export function execucaoDaConversaComPersona(
  banco: DatabaseSync,
  filtro: { execucao: IdDaExecucao } | { token: string },
): ExecucaoDaConversa | undefined {
  const [coluna, valor] = "token" in filtro ? ["hash_do_token", hashDoToken(filtro.token)] : ["id", filtro.execucao];
  const linha = banco
    .prepare(
      `SELECT e.id, e.trabalho_id, e.fim, c.persona_id FROM processo_do_trabalho e
         JOIN conversa_com_persona c ON c.trabalho_id = e.trabalho_id WHERE e.${coluna} = ?`,
    )
    .get(valor);
  return (
    linha && {
      execucao: String(linha.id),
      sessao: String(linha.trabalho_id),
      persona_id: Number(linha.persona_id),
      terminada: linha.fim !== null,
    }
  );
}

/** Grava só o hash do token da execução aberta; execução inexistente ou já encerrada não recebe token. */
export function gravarTokenDaExecucao(banco: DatabaseSync, execucao: IdDaExecucao, token: string): void {
  const { changes } = banco
    .prepare("UPDATE processo_do_trabalho SET hash_do_token = ? WHERE id = ? AND fim IS NULL")
    .run(hashDoToken(token), execucao);
  if (changes === 0) throw new ErroDeRegra(`processo ${execucao} não existe ou já terminou, e não recebe token`);
}

/** A sessão sem a conversa: o registro e as execuções dela. */
export type ResumoDaSessao = Sessao & { execucoes: Execucao[] };

/** A conversa com a persona sem a conversa em si: o registro e as execuções dela. */
export type ResumoDaConversaComPersona = SessaoDoContexto<ContextoDaConversa> & { execucoes: Execucao[] };

/** O resumo da sessão `id` se ela é uma conversa com a persona; `undefined` se não é. */
export function resumoDaConversaComPersona(
  banco: DatabaseSync,
  id: IdDaSessao,
): ResumoDaConversaComPersona | undefined {
  const linha = banco
    .prepare(`${SESSAO_COM_PERSONA} WHERE trabalho_agentico.id = ? AND conversa_com_persona.persona_id IS NOT NULL`)
    .get(id);
  if (!linha) return undefined;
  const execucoes = z
    .array(Execucao)
    .parse(
      banco
        .prepare("SELECT * FROM processo_do_trabalho WHERE trabalho_id = ? ORDER BY rowid")
        .all(id)
        .map(execucaoDaLinha),
    );
  return { ...(SessaoDeTicketOuDeConversa.parse(semNulos(linha)) as SessaoDoContexto<ContextoDaConversa>), execucoes };
}

/**
 * Quais sessões ler: as de `sessoes`, as das `demandas`, as das `execucoes`, a da execução aberta que tem o `token` do
 * agente, só as que têm execução aberta; os filtros se somam, e sem nenhum vêm todas as sessões de ticket: a conversa com
 * a persona não entra aqui.
 */
export interface FiltroDeSessoes {
  sessoes?: readonly IdDaSessao[];
  demandas?: readonly string[];
  execucoes?: readonly IdDaExecucao[];
  token?: string;
  abertas?: true;
}

/**
 * O resumo de cada sessão do filtro, na ordem em que foram criadas, sem carregar a conversa (regra 8): numa leitura das
 * sessões e outra das execuções, sem uma por sessão. Só os filtros pedidos entram no SQL, além da restrição às sessões de
 * ticket.
 */
export function resumosDasSessoesEmLote(banco: DatabaseSync, filtro: FiltroDeSessoes = {}): ResumoDaSessao[] {
  const condicoes = [
    "demanda_id IS NOT NULL",
    ...(filtro.sessoes === undefined ? [] : ["id IN (SELECT value FROM json_each($sessoes))"]),
    ...(filtro.demandas === undefined ? [] : ["demanda_id IN (SELECT value FROM json_each($demandas))"]),
    ...(filtro.execucoes === undefined
      ? []
      : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE id IN (SELECT value FROM json_each($execucoes)))"]),
    ...(filtro.token === undefined
      ? []
      : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE hash_do_token = $token AND fim IS NULL)"]),
    ...(filtro.abertas === undefined ? [] : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE fim IS NULL)"]),
  ];
  const parametros = {
    ...(filtro.sessoes !== undefined && { sessoes: JSON.stringify(filtro.sessoes) }),
    ...(filtro.demandas !== undefined && { demandas: JSON.stringify(filtro.demandas) }),
    ...(filtro.execucoes !== undefined && { execucoes: JSON.stringify(filtro.execucoes) }),
    ...(filtro.token !== undefined && { token: hashDoToken(filtro.token) }),
  };
  const DO_FILTRO = condicoes.join(" AND ");
  const sessoes = z
    .array(Sessao)
    .parse(
      instrucaoPreparada(banco, `SELECT * FROM trabalho_agentico WHERE ${DO_FILTRO} ORDER BY rowid`).all(parametros),
    );
  const execucoes = instrucaoPreparada(
    banco,
    `SELECT * FROM processo_do_trabalho
        WHERE trabalho_id IN (SELECT id FROM trabalho_agentico WHERE ${DO_FILTRO}) ORDER BY rowid`,
  ).all(parametros);
  const execucoesDaSessao = Map.groupBy(z.array(Execucao).parse(execucoes.map(execucaoDaLinha)), (e) => e.trabalho_id);
  return sessoes.map((sessao) => ({ ...sessao, execucoes: execucoesDaSessao.get(sessao.id) ?? [] }));
}

/**
 * Na remoção do projeto: as sessões das `demandas`, as execuções delas e o Uso medido e declarado, na ordem das chaves
 * estrangeiras. Devolve o que sobra para apagar no disco: as execuções, as conversas das sessões e as imagens que elas
 * citavam em `arquivos/`.
 */
export function apagarSessoesDasDemandas(
  banco: DatabaseSync,
  demandas: readonly string[],
): { execucoes: string[]; sessoes: string[]; imagens: string[] } {
  const dasDemandas = JSON.stringify(demandas);
  const sessoesDasDemandas = "SELECT id FROM trabalho_agentico WHERE demanda_id IN (SELECT value FROM json_each(?))";
  const execucoes = banco
    .prepare(`SELECT id FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDasDemandas})`)
    .all(dasDemandas)
    .map((linha) => String(linha.id));
  const sessoes = banco
    .prepare(`SELECT conversa_referencia FROM trabalho_agentico WHERE id IN (${sessoesDasDemandas})`)
    .all(dasDemandas)
    .map((linha) => String(linha.conversa_referencia));
  const imagens = apagarImagensDasConversas(banco, sessoes);
  apagarUsoDasExecucoes(banco, execucoes);
  banco
    .prepare(
      `DELETE FROM resposta_automatica WHERE processo_id IN (SELECT id FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDasDemandas}))`,
    )
    .run(dasDemandas);
  banco.prepare(`DELETE FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDasDemandas})`).run(dasDemandas);
  banco.prepare("DELETE FROM trabalho_agentico WHERE demanda_id IN (SELECT value FROM json_each(?))").run(dasDemandas);
  apagarUsoDeclaradoDasDemandas(banco, demandas);
  return { execucoes, sessoes, imagens };
}

/** Registra que a conversa da `sessao` cita a imagem guardada em `arquivos/` com esse `sha256`; repetir não duplica. */
export function registrarImagemDaConversa(banco: DatabaseSync, sessao: string, sha256: string): void {
  banco.prepare("INSERT OR IGNORE INTO imagem_da_conversa (sessao, sha256) VALUES (?, ?)").run(sessao, sha256);
}

/** Apaga o registro das imagens das `sessoes`; devolve os SHA-256 que elas citavam. */
function apagarImagensDasConversas(banco: DatabaseSync, sessoes: readonly string[]): string[] {
  const dasSessoes = JSON.stringify(sessoes);
  const doRegistro = "sessao IN (SELECT value FROM json_each(?))";
  const imagens = banco
    .prepare(`SELECT DISTINCT sha256 FROM imagem_da_conversa WHERE ${doRegistro}`)
    .all(dasSessoes)
    .map((linha) => String(linha.sha256));
  banco.prepare(`DELETE FROM imagem_da_conversa WHERE ${doRegistro}`).run(dasSessoes);
  return imagens;
}

/** Dos `sha256s`, os que alguma conversa ainda cita em `imagem_da_conversa`. */
export const imagensCitadasPorConversas = (banco: DatabaseSync, sha256s: readonly string[]): Set<string> =>
  new Set(
    banco
      .prepare("SELECT sha256 FROM imagem_da_conversa WHERE sha256 IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify(sha256s))
      .map((linha) => String(linha.sha256)),
  );
