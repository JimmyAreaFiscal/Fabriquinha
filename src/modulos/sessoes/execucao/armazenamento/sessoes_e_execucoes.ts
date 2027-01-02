/**
 * As sessões (`trabalho_agentico`) e as execuções delas (`processo_do_trabalho`). As funções puras de
 * nucleo/sessao.ts operam sobre o que foi lido; a gravação é por upsert do que foi carregado, nunca apaga.
 */
import { createHash } from "node:crypto";
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { z } from "zod";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { ConfiguracaoDoModelo, Modelo } from "../../modelos/publico.ts";
import { DonoDaSessao, Execucao, type IdDaExecucao, type IdDaSessao, Sessao } from "../nucleo/sessao.ts";
import { instrucaoPreparada } from "../../../../shared/armazenamento/banco.ts";
import { apagarUsoDasExecucoes, apagarUsoDeclaradoDasDemandas } from "../../metricas_de_execucao/publico.ts";

/** O que identifica o dono: o grupo dele não entra na comparação. */
export type IdentidadeDoDono = Pick<DonoDaSessao, "tipo" | "id">;

export interface SessoesEExecucoes {
  sessoes: Sessao[];
  execucoes: Execucao[];
}

/** Os donos das sessões a ler; os campos se somam, e o ausente não restringe. */
export interface FiltroDeDonos {
  tipo?: string;
  ids?: readonly string[];
  grupos?: readonly string[];
}

type Linha = Record<string, SQLInputValue>;

/** As condições do filtro de donos sobre a tabela `sessao` (o nome ou o apelido dela na consulta) e os parâmetros delas. */
export function condicoesDosDonos(
  { tipo, ids, grupos }: FiltroDeDonos,
  sessao: string,
): { condicoes: string[]; parametros: Linha } {
  return {
    condicoes: [
      ...(tipo === undefined ? [] : [`${sessao}.dono_tipo = $dono_tipo`]),
      ...(ids === undefined ? [] : [`${sessao}.dono_id IN (SELECT value FROM json_each($dono_ids))`]),
      ...(grupos === undefined ? [] : [`${sessao}.dono_grupo IN (SELECT value FROM json_each($dono_grupos))`]),
    ],
    parametros: {
      ...(tipo !== undefined && { dono_tipo: tipo }),
      ...(ids !== undefined && { dono_ids: JSON.stringify(ids) }),
      ...(grupos !== undefined && { dono_grupos: JSON.stringify(grupos) }),
    },
  };
}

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

/** O dono nas colunas `dono_tipo`, `dono_id` e `dono_grupo` de uma linha. */
export const donoDaLinha = ({ dono_tipo, dono_id, dono_grupo }: Linha): DonoDaSessao =>
  DonoDaSessao.parse(semNulos({ tipo: dono_tipo, id: dono_id, grupo: dono_grupo }));

/** A linha de `trabalho_agentico` como a Sessão a lê. */
const sessaoDaLinha = (linha: Linha): Sessao =>
  Sessao.parse({
    id: linha.id,
    dono: donoDaLinha(linha),
    modo: linha.modo,
    conversa_referencia: linha.conversa_referencia,
  });

/** As sessões do dono e as execuções delas, na ordem em que foram criadas. */
export function lerSessoesEExecucoes(banco: DatabaseSync, { tipo, id }: IdentidadeDoDono): SessoesEExecucoes {
  const DO_DONO = "dono_tipo = $tipo AND dono_id = $id";
  const ler = (sql: string) => banco.prepare(sql).all({ tipo, id });
  return {
    sessoes: ler(`SELECT * FROM trabalho_agentico WHERE ${DO_DONO} ORDER BY rowid`).map(sessaoDaLinha),
    execucoes: z
      .array(Execucao)
      .parse(
        ler(
          `SELECT * FROM processo_do_trabalho WHERE trabalho_id IN (SELECT id FROM trabalho_agentico WHERE ${DO_DONO}) ORDER BY rowid`,
        ).map(execucaoDaLinha),
      ),
  };
}

/** Linha já carregada (chave em `existentes`) é atualizada; linha nova é INSERT simples, então id de outro dono falha por PK. */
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

const colunasDaSessao = ({ id, dono, modo, conversa_referencia }: Sessao) => ({
  id,
  dono_tipo: dono.tipo,
  dono_id: dono.id,
  dono_grupo: dono.grupo ?? null,
  modo,
  conversa_referencia,
});

/** Grava `depois` sobre o que foi lido em `antes`; quem chama roda dentro da unidade de trabalho. */
export function gravarSessoesEExecucoes(
  banco: DatabaseSync,
  antes: SessoesEExecucoes,
  depois: SessoesEExecucoes,
): void {
  const ids = (linhas: readonly { id: string }[]) => new Set(linhas.map(({ id }) => id));
  gravarPorId(banco, "trabalho_agentico", depois.sessoes.map(colunasDaSessao), ids(antes.sessoes));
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
  donos?: FiltroDeDonos;
  periodo?: { inicio?: string; fim?: string };
}

/**
 * O FROM e o WHERE do filtro e os parâmetros deles. Só entra a restrição do filtro presente: um `$x IS NULL OR` impediria
 * o SQLite de partir da sessão, do dono ou do período pelo índice.
 */
function sqlDoFiltro(filtro: FiltroDasExecucoes): { sql: string; parametros: Record<string, SQLInputValue> } {
  const { condicoes, parametros } = condicoesDosDonos(filtro.donos ?? {}, "s");
  const restringir = (condicao: string, nome: string, valor: SQLInputValue | undefined) => {
    if (valor === undefined) return;
    condicoes.push(condicao);
    parametros[nome] = valor;
  };
  const emJson = (lista: readonly string[] | undefined) => (lista === undefined ? undefined : JSON.stringify(lista));
  restringir("s.id IN (SELECT value FROM json_each($sessoes))", "sessoes", emJson(filtro.sessoes));
  restringir("e.inicio >= $inicio", "inicio", filtro.periodo?.inicio);
  restringir("e.inicio < $fim", "fim", filtro.periodo?.fim);
  const onde = ["1", ...condicoes].join(" AND ");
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

/** Uma execução lida em lote, com o dono da sessão dela e quanto durou. */
interface ExecucaoDoLote {
  id: IdDaExecucao;
  dono: DonoDaSessao;
  sessao: IdDaSessao;
  inicio: string;
  falha: boolean;
  /** `null` na execução anterior à atribuição por persona. */
  persona_id: number | null;
  /** 0 enquanto não terminou; um relógio que volta não deixa negativa. */
  duracaoMs: number;
}

/** As execuções do filtro com o dono e a duração, sem ler conversa nem Uso, na ordem do início. */
export function execucoesEmLote(banco: DatabaseSync, filtro: FiltroDasExecucoes): ExecucaoDoLote[] {
  const { sql, parametros } = sqlDoFiltro(filtro);
  return instrucaoPreparada(
    banco,
    `SELECT e.id, e.trabalho_id, s.dono_tipo, s.dono_id, s.dono_grupo, e.inicio, e.falha, e.persona_id,
         MAX(0, ROUND((julianday(COALESCE(e.fim, e.inicio)) - julianday(e.inicio)) * 86400000)) AS duracao_ms
       ${sql} ORDER BY e.inicio, e.id`,
  )
    .all(parametros)
    .map((linha) => ({
      id: String(linha.id),
      dono: donoDaLinha(linha),
      sessao: String(linha.trabalho_id),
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

/** Uma execução sem fim, com o grupo do harness e o Ambiente que a lançou. */
interface ExecucaoAberta {
  id: IdDaExecucao;
  trabalho_id: IdDaSessao;
  grupo_processo: number | null;
  ambiente_id: string;
}

/** As execuções sem fim de qualquer dono: no reinício do serviço, todas são de uma instância anterior. */
export const execucoesAbertas = (banco: DatabaseSync): ExecucaoAberta[] =>
  banco
    .prepare(
      `SELECT id, trabalho_id, grupo_processo, ambiente_id FROM processo_do_trabalho WHERE fim IS NULL ORDER BY rowid`,
    )
    .all()
    .map((linha) => ({ ...linha }) as unknown as ExecucaoAberta);

/** O Ambiente que lançou a execução, para a recuperação da subida sinalizá-la pelo mesmo Ambiente depois de um reinício. */
export const gravarAmbienteDaExecucao = (banco: DatabaseSync, execucao: IdDaExecucao, ambienteId: string): void => {
  banco.prepare("UPDATE processo_do_trabalho SET ambiente_id = ? WHERE id = ?").run(ambienteId, execucao);
};

/** O dono da sessão da execução, ou `undefined` se a execução não existe. */
export const donoDaExecucao = (banco: DatabaseSync, execucao: IdDaExecucao): DonoDaSessao | undefined => {
  const linha = banco
    .prepare(
      `SELECT s.dono_tipo, s.dono_id, s.dono_grupo FROM processo_do_trabalho e
         JOIN trabalho_agentico s ON s.id = e.trabalho_id WHERE e.id = ?`,
    )
    .get(execucao);
  return linha && donoDaLinha(linha);
};

const hashDoToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** Grava só o hash do token da execução aberta; execução inexistente ou já encerrada não recebe token. */
export function gravarTokenDaExecucao(banco: DatabaseSync, execucao: IdDaExecucao, token: string): void {
  const { changes } = banco
    .prepare("UPDATE processo_do_trabalho SET hash_do_token = ? WHERE id = ? AND fim IS NULL")
    .run(hashDoToken(token), execucao);
  if (changes === 0) throw new ErroDeRegra(`processo ${execucao} não existe ou já terminou, e não recebe token`);
}

/** A sessão sem a conversa: o registro e as execuções dela. */
export type ResumoDaSessao = Sessao & { execucoes: Execucao[] };

/**
 * Quais sessões ler: as de `sessoes`, as dos `donos`, as das `execucoes`, a da execução aberta que tem o `token` do
 * agente, só as que têm execução aberta; os filtros se somam, e sem nenhum vêm todas as sessões, de qualquer dono.
 */
export interface FiltroDeSessoes {
  sessoes?: readonly IdDaSessao[];
  donos?: FiltroDeDonos;
  execucoes?: readonly IdDaExecucao[];
  token?: string;
  abertas?: true;
}

/**
 * O resumo de cada sessão do filtro, na ordem em que foram criadas, sem carregar a conversa (regra 8): numa leitura das
 * sessões e outra das execuções, sem uma por sessão. Só os filtros pedidos entram no SQL.
 */
export function resumosDasSessoesEmLote(banco: DatabaseSync, filtro: FiltroDeSessoes = {}): ResumoDaSessao[] {
  const dosDonos = condicoesDosDonos(filtro.donos ?? {}, "trabalho_agentico");
  const condicoes = [
    ...dosDonos.condicoes,
    ...(filtro.sessoes === undefined ? [] : ["id IN (SELECT value FROM json_each($sessoes))"]),
    ...(filtro.execucoes === undefined
      ? []
      : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE id IN (SELECT value FROM json_each($execucoes)))"]),
    ...(filtro.token === undefined
      ? []
      : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE hash_do_token = $token AND fim IS NULL)"]),
    ...(filtro.abertas === undefined ? [] : ["id IN (SELECT trabalho_id FROM processo_do_trabalho WHERE fim IS NULL)"]),
  ];
  const parametros = {
    ...dosDonos.parametros,
    ...(filtro.sessoes !== undefined && { sessoes: JSON.stringify(filtro.sessoes) }),
    ...(filtro.execucoes !== undefined && { execucoes: JSON.stringify(filtro.execucoes) }),
    ...(filtro.token !== undefined && { token: hashDoToken(filtro.token) }),
  };
  const DO_FILTRO = ["1", ...condicoes].join(" AND ");
  const sessoes = instrucaoPreparada(banco, `SELECT * FROM trabalho_agentico WHERE ${DO_FILTRO} ORDER BY rowid`)
    .all(parametros)
    .map(sessaoDaLinha);
  const execucoes = instrucaoPreparada(
    banco,
    `SELECT * FROM processo_do_trabalho
        WHERE trabalho_id IN (SELECT id FROM trabalho_agentico WHERE ${DO_FILTRO}) ORDER BY rowid`,
  ).all(parametros);
  const execucoesDaSessao = Map.groupBy(z.array(Execucao).parse(execucoes.map(execucaoDaLinha)), (e) => e.trabalho_id);
  return sessoes.map((sessao) => ({ ...sessao, execucoes: execucoesDaSessao.get(sessao.id) ?? [] }));
}

/**
 * As sessões dos `grupos`, de qualquer tipo de dono, as execuções delas e o Uso medido e declarado, na ordem das chaves
 * estrangeiras. Devolve o que sobra para apagar no disco: as execuções, as conversas das sessões e as imagens que elas
 * citavam em `arquivos/`.
 */
export function apagarSessoesDosGrupos(
  banco: DatabaseSync,
  grupos: readonly string[],
): { execucoes: string[]; sessoes: string[]; imagens: string[] } {
  const dosGrupos = JSON.stringify(grupos);
  const sessoesDosGrupos = "SELECT id FROM trabalho_agentico WHERE dono_grupo IN (SELECT value FROM json_each(?))";
  const execucoes = banco
    .prepare(`SELECT id FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDosGrupos})`)
    .all(dosGrupos)
    .map((linha) => String(linha.id));
  const sessoes = banco
    .prepare(`SELECT conversa_referencia FROM trabalho_agentico WHERE id IN (${sessoesDosGrupos})`)
    .all(dosGrupos)
    .map((linha) => String(linha.conversa_referencia));
  const imagens = apagarImagensDasConversas(banco, sessoes);
  apagarUsoDasExecucoes(banco, execucoes);
  banco
    .prepare(
      `DELETE FROM resposta_automatica WHERE processo_id IN (SELECT id FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDosGrupos}))`,
    )
    .run(dosGrupos);
  banco.prepare(`DELETE FROM processo_do_trabalho WHERE trabalho_id IN (${sessoesDosGrupos})`).run(dosGrupos);
  banco.prepare("DELETE FROM trabalho_agentico WHERE dono_grupo IN (SELECT value FROM json_each(?))").run(dosGrupos);
  apagarUsoDeclaradoDasDemandas(banco, grupos);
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
