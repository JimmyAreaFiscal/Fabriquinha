import { createHash } from "node:crypto";
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { PACOTE } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import type { EtapaTicket } from "../../etapas/publico.ts";
import { lerSkillDaPasta, type SkillLidaDaPasta } from "../infra/origem_pasta.ts";
import { exigirSkillRetiravelDaEtapa } from "../nucleo/atribuicao_por_etapa.ts";
import { lerCabecalhoDoSkillMd, type Skill } from "../nucleo/skill.ts";

type TipoDeOrigem = Skill["origem"]["tipo"];
type TipoDeOrigemInstalada = Exclude<TipoDeOrigem, "embutida">;
type OrigemGit = Extract<Skill["origem"], { tipo: "git" }>;
type OrigemPasta = Extract<Skill["origem"], { tipo: "pasta" }>;

/** A skill do `pacote-pi/skills`: o nome e a descrição do `SKILL.md` e o SHA-256 da pasta inteira. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export type SkillEmbutida = SkillLidaDaPasta;

/**
 * Uma skill do catálogo. `commitCongelado` é o commit de uma skill Git instalada por tag ou commit; `versao` e `sha256`
 * são os da última versão de uma skill de conteúdo; `sha256` de uma embutida é o da pasta. Git e pasta não guardam o
 * SHA-256: ele é o do que a origem tem a cada execução. `descricao` é a do `SKILL.md` das embutidas e das de conteúdo;
 * em Git e pasta é `null`, porque só a origem a tem.
 */
interface SkillDoCatalogo {
  nome: string;
  descricao: string | null;
  origem: Skill["origem"];
  commitCongelado: string | null;
  versao: number | null;
  sha256: string | null;
}

/** Uma versão salva do `SKILL.md` de uma skill de conteúdo. */
interface VersaoDoConteudo {
  versao: number;
  conteudo: string;
  sha256: string;
  salva_em: Instante;
}

/** O que a execução recebeu de uma skill: a origem e a versão exata (commit para Git; SHA-256 para as demais). */
interface SkillDaExecucao {
  nome: string;
  origem: TipoDeOrigem;
  versao: string;
}

/** As skills de uma etapa que o padrão global e o ajuste de um projeto acrescentam ou retiram. */
interface AtribuicaoGravadaDaEtapa {
  padraoGlobal: string[];
  acrescimosDoProjeto: string[];
  retiradasDoProjeto: string[];
}

interface LinhaDaSkill {
  nome: string;
  origem: TipoDeOrigemInstalada;
  url: string | null;
  ref: string | null;
  caminho: string | null;
  commit_congelado: string | null;
  versao: number | null;
  sha256: string | null;
  conteudo: string | null;
}

const ORIGEM_DA_LINHA: Record<TipoDeOrigemInstalada, (linha: LinhaDaSkill) => Skill["origem"]> = {
  conteudo: () => ({ tipo: "conteudo" }),
  pasta: (linha) => ({ tipo: "pasta", caminho: String(linha.caminho) }),
  git: (linha) => ({
    tipo: "git",
    url: String(linha.url),
    ref: String(linha.ref),
    caminho: String(linha.caminho),
  }),
};

const compararPorNome = (a: { nome: string }, b: { nome: string }): number => a.nome.localeCompare(b.nome);

const calcularSha256DoConteudo = (conteudo: string): string => createHash("sha256").update(conteudo).digest("hex");

/** Lê cada pasta de `pacote-pi/skills` (ou de `pastaDasEmbutidas`): são as skills embutidas, em ordem de nome. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export async function lerSkillsEmbutidas(pastaDasEmbutidas = join(PACOTE, "skills")): Promise<SkillEmbutida[]> {
  const entradas = await readdir(pastaDasEmbutidas, { withFileTypes: true });
  const embutidas = await Promise.all(
    entradas
      .filter((entrada) => entrada.isDirectory())
      .map((entrada) => lerSkillDaPasta(join(pastaDasEmbutidas, entrada.name))),
  );
  return embutidas.sort(compararPorNome);
}

function exigirNomeLivreNoCatalogo(banco: DatabaseSync, nome: string, embutidas: readonly SkillEmbutida[]): void {
  const jaExiste =
    embutidas.some((embutida) => embutida.nome === nome) ||
    banco.prepare("SELECT 1 FROM skill WHERE nome = ?").get(nome) !== undefined;
  if (jaExiste) throw new ErroDeRegra(`já existe a skill ${nome} no catálogo`);
}

function exigirSkillInstalada(banco: DatabaseSync, nome: string): void {
  const instalada = banco.prepare("SELECT 1 FROM skill WHERE nome = ? AND origem <> 'embutida'").get(nome);
  if (instalada === undefined) throw new ErroDeInexistente(`skill ${nome} não está instalada no catálogo`);
}

const SELECIONAR_SKILLS_COM_ULTIMA_VERSAO = `
  SELECT s.nome, s.origem, s.url, s.ref, s.caminho, s.commit_congelado, v.versao, v.sha256, v.conteudo
  FROM skill s
  LEFT JOIN versao_skill_conteudo v ON v.skill_nome = s.nome
    AND v.versao = (SELECT MAX(versao) FROM versao_skill_conteudo WHERE skill_nome = s.nome)`;

function skillDoCatalogoDaLinha(linha: LinhaDaSkill): SkillDoCatalogo {
  return {
    nome: linha.nome,
    descricao: linha.conteudo === null ? null : lerCabecalhoDoSkillMd(linha.conteudo).description,
    origem: ORIGEM_DA_LINHA[linha.origem](linha),
    commitCongelado: linha.commit_congelado,
    versao: linha.versao,
    sha256: linha.sha256,
  };
}

/** O catálogo: as embutidas (com o SHA-256 da pasta) e as instaladas, em ordem de nome. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function listarCatalogo(banco: DatabaseSync, embutidas: readonly SkillEmbutida[]): SkillDoCatalogo[] {
  const instaladas = banco
    .prepare(`${SELECIONAR_SKILLS_COM_ULTIMA_VERSAO} WHERE s.origem <> 'embutida'`)
    .all() as unknown as LinhaDaSkill[];
  const doPacote = embutidas.map(({ nome, descricao, sha256 }): SkillDoCatalogo => ({
    nome,
    descricao,
    origem: { tipo: "embutida" },
    commitCongelado: null,
    versao: null,
    sha256,
  }));
  return [...doPacote, ...instaladas.map(skillDoCatalogoDaLinha)].sort(compararPorNome);
}

/** A skill instalada pelo nome, ou `undefined`; as embutidas só têm linha depois de entregues a uma execução. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function lerSkillInstalada(banco: DatabaseSync, nome: string): SkillDoCatalogo | undefined {
  const linha = banco
    .prepare(`${SELECIONAR_SKILLS_COM_ULTIMA_VERSAO} WHERE s.nome = ? AND s.origem <> 'embutida'`)
    .get(nome) as unknown as LinhaDaSkill | undefined;
  return linha === undefined ? undefined : skillDoCatalogoDaLinha(linha);
}

/** Instala a skill de um repositório Git; `commitCongelado` é o commit da tag ou do commit pedido, `null` para branch. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function instalarSkillDoGit(
  banco: DatabaseSync,
  instalacao: { nome: string; origem: OrigemGit; commitCongelado: string | null },
  embutidas: readonly SkillEmbutida[],
): void {
  const { nome, origem, commitCongelado } = instalacao;
  escrever(banco, () => {
    exigirNomeLivreNoCatalogo(banco, nome, embutidas);
    banco
      .prepare("INSERT INTO skill (nome, origem, url, ref, caminho, commit_congelado) VALUES (?, 'git', ?, ?, ?, ?)")
      .run(nome, origem.url, origem.ref, origem.caminho, commitCongelado);
  });
}

/** Instala a skill de uma pasta do host. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function instalarSkillDaPasta(
  banco: DatabaseSync,
  instalacao: { nome: string; origem: OrigemPasta },
  embutidas: readonly SkillEmbutida[],
): void {
  const { nome, origem } = instalacao;
  escrever(banco, () => {
    exigirNomeLivreNoCatalogo(banco, nome, embutidas);
    banco.prepare("INSERT INTO skill (nome, origem, caminho) VALUES (?, 'pasta', ?)").run(nome, origem.caminho);
  });
}

function gravarVersaoDoConteudo(
  banco: DatabaseSync,
  nome: string,
  versao: number,
  conteudo: string,
  salvaEm: Instante,
): VersaoDoConteudo {
  const sha256 = calcularSha256DoConteudo(conteudo);
  banco
    .prepare(
      "INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em) VALUES (?, ?, ?, ?, ?)",
    )
    .run(nome, versao, conteudo, sha256, salvaEm);
  return { versao, conteudo, sha256, salva_em: salvaEm };
}

/** Cria a skill de conteúdo na versão 1: o nome é o `name` do `SKILL.md`, que também precisa de `description`. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function criarSkillDeConteudo(
  banco: DatabaseSync,
  conteudo: string,
  embutidas: readonly SkillEmbutida[],
  salvaEm: Instante,
): { nome: string; versao: VersaoDoConteudo } {
  const nome = lerCabecalhoDoSkillMd(conteudo).name;
  return escrever(banco, () => {
    exigirNomeLivreNoCatalogo(banco, nome, embutidas);
    banco.prepare("INSERT INTO skill (nome, origem) VALUES (?, 'conteudo')").run(nome);
    return { nome, versao: gravarVersaoDoConteudo(banco, nome, 1, conteudo, salvaEm) };
  });
}

/** Todas as versões salvas da skill de conteúdo, da primeira à última. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function listarVersoesDoConteudo(banco: DatabaseSync, nome: string): VersaoDoConteudo[] {
  const linhas = banco
    .prepare(
      "SELECT versao, conteudo, sha256, salva_em FROM versao_skill_conteudo WHERE skill_nome = ? ORDER BY versao",
    )
    .all(nome) as unknown as VersaoDoConteudo[];
  return linhas.map(({ versao, conteudo, sha256, salva_em }) => ({ versao, conteudo, sha256, salva_em }));
}

/**
 * Salva um `SKILL.md` na skill de conteúdo: o `name` precisa ser o dela, e conteúdo diferente do último vira a versão
 * seguinte. Conteúdo igual ao último não cria versão e devolve a última.
 */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function salvarConteudoDaSkill(
  banco: DatabaseSync,
  nome: string,
  conteudo: string,
  salvaEm: Instante,
): VersaoDoConteudo {
  const nomeNoConteudo = lerCabecalhoDoSkillMd(conteudo).name;
  if (nomeNoConteudo !== nome) {
    throw new ErroDeRegra(`SKILL.md com name ${nomeNoConteudo}, mas a skill é ${nome}`);
  }
  return escrever(banco, () => {
    const ultima = listarVersoesDoConteudo(banco, nome).at(-1);
    if (ultima === undefined) throw new ErroDeInexistente(`skill de conteúdo ${nome} não encontrada`);
    if (ultima.sha256 === calcularSha256DoConteudo(conteudo)) return ultima;
    return gravarVersaoDoConteudo(banco, nome, ultima.versao + 1, conteudo, salvaEm);
  });
}

/** Acrescenta a skill instalada ao padrão global da etapa; repetir não muda nada. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function acrescentarAoPadraoGlobalDaEtapa(banco: DatabaseSync, etapa: EtapaTicket, nome: string): void {
  escrever(banco, () => {
    exigirSkillInstalada(banco, nome);
    banco.prepare("INSERT OR IGNORE INTO skill_padrao_etapa (etapa, skill_nome) VALUES (?, ?)").run(etapa, nome);
  });
}

/** Retira a skill do padrão global da etapa; a embutida que o catálogo de etapas declara não sai. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function retirarDoPadraoGlobalDaEtapa(banco: DatabaseSync, etapa: EtapaTicket, nome: string): void {
  exigirSkillRetiravelDaEtapa(etapa, nome);
  banco.prepare("DELETE FROM skill_padrao_etapa WHERE etapa = ? AND skill_nome = ?").run(etapa, nome);
}

/** O projeto acrescenta ou retira a skill na etapa; novo ajuste da mesma skill substitui o anterior. A embutida da etapa não sai. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function ajustarSkillDaEtapaNoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; nome: string; acao: "acrescenta" | "retira" },
): void {
  const { projeto, etapa, nome, acao } = ajuste;
  if (acao === "retira") exigirSkillRetiravelDaEtapa(etapa, nome);
  escrever(banco, () => {
    exigirSkillInstalada(banco, nome);
    banco
      .prepare(
        `INSERT INTO skill_ajuste_projeto (projeto, etapa, skill_nome, acao) VALUES (?, ?, ?, ?)
         ON CONFLICT (projeto, etapa, skill_nome) DO UPDATE SET acao = excluded.acao`,
      )
      .run(projeto, etapa, nome, acao);
  });
}

/** Desfaz o ajuste do projeto para a skill na etapa: ela volta a seguir o padrão global. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function desfazerAjusteDaSkillNoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; nome: string },
): void {
  banco
    .prepare("DELETE FROM skill_ajuste_projeto WHERE projeto = ? AND etapa = ? AND skill_nome = ?")
    .run(ajuste.projeto, ajuste.etapa, ajuste.nome);
}

function listarNomesDoAjusteDoProjeto(
  banco: DatabaseSync,
  ajuste: { projeto: string; etapa: EtapaTicket; acao: "acrescenta" | "retira" },
): string[] {
  const linhas = banco
    .prepare(
      "SELECT skill_nome FROM skill_ajuste_projeto WHERE projeto = ? AND etapa = ? AND acao = ? ORDER BY skill_nome",
    )
    .all(ajuste.projeto, ajuste.etapa, ajuste.acao) as unknown as { skill_nome: string }[];
  return linhas.map((linha) => linha.skill_nome);
}

/** O que está gravado para a etapa no projeto, pronto para `skillsAtribuidasNaEtapa`. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function lerAtribuicaoGravadaDaEtapa(
  banco: DatabaseSync,
  etapa: EtapaTicket,
  projeto: string,
): AtribuicaoGravadaDaEtapa {
  const padrao = banco
    .prepare("SELECT skill_nome FROM skill_padrao_etapa WHERE etapa = ? ORDER BY skill_nome")
    .all(etapa) as unknown as { skill_nome: string }[];
  return {
    padraoGlobal: padrao.map((linha) => linha.skill_nome),
    acrescimosDoProjeto: listarNomesDoAjusteDoProjeto(banco, { projeto, etapa, acao: "acrescenta" }),
    retiradasDoProjeto: listarNomesDoAjusteDoProjeto(banco, { projeto, etapa, acao: "retira" }),
  };
}

/**
 * Grava a versão exata de cada skill entregue à execução; gravar de novo a mesma skill da mesma execução troca o
 * registro. A embutida ganha a linha no catálogo na primeira vez que é entregue, para o registro apontar para ela.
 */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function registrarSkillsDaExecucao(
  banco: DatabaseSync,
  execucaoId: string,
  skills: readonly SkillDaExecucao[],
): void {
  escrever(banco, () => {
    for (const { nome, origem, versao } of skills) {
      if (origem === "embutida")
        banco.prepare("INSERT OR IGNORE INTO skill (nome, origem) VALUES (?, 'embutida')").run(nome);
      banco
        .prepare(
          `INSERT INTO skill_execucao (execucao_id, skill_nome, origem, versao) VALUES (?, ?, ?, ?)
           ON CONFLICT (execucao_id, skill_nome) DO UPDATE SET origem = excluded.origem, versao = excluded.versao`,
        )
        .run(execucaoId, nome, origem, versao);
    }
  });
}

/** As skills entregues à execução, em ordem de nome. */
/** @testes a API e a entrega de skills, tickets seguintes da rodada, ainda não a consomem */
export function listarSkillsDaExecucao(banco: DatabaseSync, execucaoId: string): SkillDaExecucao[] {
  const linhas = banco
    .prepare("SELECT skill_nome AS nome, origem, versao FROM skill_execucao WHERE execucao_id = ? ORDER BY skill_nome")
    .all(execucaoId) as unknown as SkillDaExecucao[];
  return linhas.map(({ nome, origem, versao }) => ({ nome, origem, versao }));
}
