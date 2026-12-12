/**
 * Página /skills como funções puras: o HTML do catálogo, das instalações por Git e por pasta, do editor do `SKILL.md`
 * e da grade skill × etapa do padrão global, mais as conversões que a rede pede. O DOM e a rede ficam em skills-montar.ts.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { EtapaDoSdlc } from "../../../system/api/contrato/etapas.ts";
import type { SkillDoCatalogo, VersaoDoConteudo } from "../../../system/api/contrato/skills.ts";
import { escapar } from "../../apresentacao/render.ts";

export type Skill = SkillDoCatalogo;
export type VersaoDaSkill = VersaoDoConteudo;

interface EtapaDaGrade {
  nome: EtapaTicket;
  rotulo: string;
}

export type SkillsPorEtapa = Partial<Record<string, readonly string[]>>;

interface ValoresDaInstalacaoPorGit {
  url: string;
  ref: string;
  caminho: string;
}

export interface EstadoDoEditor {
  nomeDaSkill: string | null;
  conteudo: string;
  versoes: readonly VersaoDaSkill[];
  erro?: string;
  salvo?: boolean;
}

export const INSTALACAO_POR_GIT_EM_BRANCO: ValoresDaInstalacaoPorGit = { url: "", ref: "", caminho: "" };
export const SKILL_MD_MODELO = "---\nname: \ndescription: \n---\n";
const DICA_DA_SKILL_EMBUTIDA = "embutida e obrigatória";

const ROTULO_DA_ORIGEM: Record<Skill["origem"]["tipo"], string> = {
  embutida: "Embutida",
  git: "Git",
  pasta: "Pasta",
  conteudo: "Conteúdo",
};
const TAMANHO_DO_COMMIT_CURTO = 7;
const TAMANHO_DO_SHA256_CURTO = 12;
const VALOR_ENTRE_ASPAS = /^(["'])(.*)\1$/;
const PREFIXO_DA_DESCRICAO = "description:";

/** A `description` do cabeçalho do `SKILL.md`, sem aspas; vazia se não houver. */
export function descricaoDoSkillMd(conteudo: string): string {
  const linhas = conteudo.replace(/^\uFEFF/, "").split(/\r?\n/);
  const fimDoCabecalho = linhas.indexOf("---", 1);
  if (linhas[0] !== "---" || fimDoCabecalho === -1) return "";
  const linha = linhas.slice(1, fimDoCabecalho).find((candidata) => candidata.startsWith(PREFIXO_DA_DESCRICAO));
  return (linha ?? PREFIXO_DA_DESCRICAO).slice(PREFIXO_DA_DESCRICAO.length).trim().replace(VALOR_ENTRE_ASPAS, "$2");
}

/** A versão atual como o catálogo a mostra: commit curto (Git), SHA-256 curto (Pasta e Embutida) ou "versão N" (Conteúdo). */
function versaoAtualDaSkill({ origem, commit, versao, sha256 }: Skill): string {
  if (origem.tipo === "conteudo") return `versão ${String(versao)}`;
  const identificador =
    origem.tipo === "git" ? commit?.slice(0, TAMANHO_DO_COMMIT_CURTO) : sha256?.slice(0, TAMANHO_DO_SHA256_CURTO);
  return identificador ?? "—";
}

function detalheDaOrigem(origem: Skill["origem"]): string {
  if (origem.tipo === "git") return `${origem.url} · ${origem.ref} · ${origem.caminho}`;
  return origem.tipo === "pasta" ? origem.caminho : "";
}

function linhaDoCatalogo(skill: Skill, descricao: string | undefined): string {
  const nome = escapar(skill.nome);
  const botaoEditar =
    skill.origem.tipo === "conteudo" ? `<button type="button" class="link" data-editar="${nome}">Editar</button>` : "";
  const origem = `${ROTULO_DA_ORIGEM[skill.origem.tipo]} <span class="ajuda mono">${escapar(detalheDaOrigem(skill.origem))}</span>`;
  return `<tr data-skill="${nome}"><td class="mono">${nome}</td><td>${escapar(descricao ?? "—")}</td><td>${origem}</td><td class="mono">${escapar(versaoAtualDaSkill(skill))}</td><td>${botaoEditar}</td></tr>`;
}

/** O catálogo: uma linha por skill com nome, descrição, origem e versão atual; só a de conteúdo tem Editar. */
export function catalogoDeSkills(skills: readonly Skill[], descricoes: Readonly<Record<string, string>>): string {
  const linhas = skills.map((skill) => linhaDoCatalogo(skill, descricoes[skill.nome]));
  return `<section class="grupo" data-secao="catalogo" aria-label="Catálogo"><h3>Catálogo</h3><div class="rola"><table class="tabela"><thead><tr><th>Nome</th><th>Descrição</th><th>Origem</th><th>Versão</th><th></th></tr></thead><tbody>${linhas.join("")}</tbody></table></div></section>`;
}

const mensagemDeErro = (erro: string | undefined): string =>
  erro === undefined ? "" : `<span class="msg-erro falha" role="alert" data-erro>${escapar(erro)}</span>`;

function campoDeTexto(id: string, rotulo: string, campo: string, valor: string, exemplo: string): string {
  return `<div class="celula"><label for="${id}">${rotulo}</label><input id="${id}" class="mono" data-campo="${campo}" value="${escapar(valor)}" placeholder="${exemplo}"></div>`;
}

function formularioDeInstalacao(
  tipo: "git" | "pasta",
  titulo: string,
  campos: string,
  erro: string | undefined,
): string {
  return `<section data-secao="${tipo}" aria-label="${titulo}"><form class="form superficie" data-instalar="${tipo}" novalidate><h3>${titulo}</h3>${campos}<div class="rodape-form">${mensagemDeErro(erro)}<button type="submit" class="btn btn-primario">Instalar</button></div></form></section>`;
}

export function instalacaoPorGit(valores: ValoresDaInstalacaoPorGit, erro?: string): string {
  const campos = [
    campoDeTexto("git-url", "URL", "url", valores.url, "https://github.com/org/repo.git"),
    campoDeTexto("git-ref", "Ref", "ref", valores.ref, "main"),
    campoDeTexto("git-caminho", "Caminho", "caminho", valores.caminho, "skills/revisao-sql"),
  ];
  return formularioDeInstalacao("git", "Instalar por Git", campos.join(""), erro);
}

export function instalacaoPorPasta(caminho: string, erro?: string): string {
  const campos = campoDeTexto(
    "pasta-caminho",
    "Caminho da pasta no host",
    "caminho",
    caminho,
    "/home/usuario/skills/estilo-da-casa",
  );
  return formularioDeInstalacao("pasta", "Instalar por pasta", campos, erro);
}

function historicoDeVersoes(versoes: readonly VersaoDaSkill[]): string {
  const itens = versoes.map(
    ({ versao, sha256 }) =>
      `<li>versão ${String(versao)} <span class="ajuda mono">${sha256.slice(0, TAMANHO_DO_SHA256_CURTO)}</span></li>`,
  );
  return `<h4>Histórico de versões</h4><ul data-historico>${itens.join("")}</ul>`;
}

/** O editor do `SKILL.md` inteiro, com o histórico de versões; sem estado, a seção fica vazia. */
export function editorDeSkill(estado: EstadoDoEditor | undefined): string {
  if (estado === undefined) return '<section data-secao="editor" aria-label="Editor"></section>';
  const { nomeDaSkill, conteudo, versoes, erro, salvo } = estado;
  const titulo = nomeDaSkill === null ? "Nova skill" : `Editar ${escapar(nomeDaSkill)}`;
  const aviso = salvo ? '<span class="ajuda" role="status">Skill salva.</span>' : "";
  const historico = versoes.length === 0 ? "" : historicoDeVersoes(versoes);
  return `<section data-secao="editor" aria-label="Editor"><form class="skills-editor superficie" data-editor novalidate><h3>${titulo}</h3><textarea data-campo="conteudo" aria-label="SKILL.md" spellcheck="false">${escapar(conteudo)}</textarea><div class="rodape-form">${mensagemDeErro(erro)}${aviso}<button type="button" class="btn" data-fechar-editor>Fechar</button><button type="submit" class="btn btn-primario">Salvar</button></div>${historico}</form></section>`;
}

/** As etapas que lançam o pi, na ordem do catálogo: as colunas da grade. */
export const colunasDaGrade = (etapas: readonly EtapaDoSdlc[]): EtapaDaGrade[] =>
  etapas
    .filter(({ executor }) => executor.startsWith("agente"))
    .map(({ nome, exibicao }) => ({ nome, rotulo: exibicao.rotulo }));

function celulaDaGrade(skill: Skill, etapa: EtapaDaGrade, atribuicoes: SkillsPorEtapa): string {
  const embutida = skill.origem.tipo === "embutida";
  const marcada = atribuicoes[etapa.nome]?.includes(skill.nome) ?? false;
  const dica = embutida && marcada ? ` title="${DICA_DA_SKILL_EMBUTIDA}"` : "";
  const nome = escapar(skill.nome);
  const controle = `<input type="checkbox" data-skill="${nome}" data-etapa="${etapa.nome}" aria-label="${nome} em ${etapa.nome}"${marcada ? " checked" : ""}${embutida ? " disabled" : ""}${dica}>`;
  return `<td${dica}>${controle}</td>`;
}

/** O padrão global: uma linha por skill, uma coluna por etapa; a embutida fica travada, marcada onde a etapa a exige. */
export function gradeDoPadraoGlobal(
  skills: readonly Skill[],
  colunas: readonly EtapaDaGrade[],
  atribuicoes: SkillsPorEtapa,
  retorno: { erro?: string; salvo?: boolean } = {},
): string {
  const cabecalho = colunas.map(({ nome, rotulo }) => `<th scope="col" title="${escapar(rotulo)}">${nome}</th>`);
  const linhas = skills.map(
    (skill) =>
      `<tr><th scope="row" class="mono">${escapar(skill.nome)}</th>${colunas.map((etapa) => celulaDaGrade(skill, etapa, atribuicoes)).join("")}</tr>`,
  );
  const aviso = retorno.salvo ? '<span class="ajuda" role="status">Padrão global salvo.</span>' : "";
  return `<section data-secao="grade" aria-label="Padrão global"><form class="form superficie" data-grade novalidate><h3>Padrão global de skills por etapa</h3><div class="rola"><table class="skills-grade"><thead><tr><th scope="col">Skill</th>${cabecalho.join("")}</tr></thead><tbody>${linhas.join("")}</tbody></table></div><div class="rodape-form">${mensagemDeErro(retorno.erro)}${aviso}<button type="submit" class="btn btn-primario">Salvar</button></div></form></section>`;
}

/** O corpo do `PUT /api/skills/atribuicoes`: toda coluna entra, mesmo sem marca, para a etapa esvaziada ser gravada. */
export const corpoDasAtribuicoesGlobais = (
  colunas: readonly EtapaDaGrade[],
  celulasMarcadas: readonly { skill: string; etapa: string }[],
): { etapas: Record<string, string[]> } => ({
  etapas: Object.fromEntries(
    colunas.map(({ nome }) => [nome, celulasMarcadas.filter(({ etapa }) => etapa === nome).map(({ skill }) => skill)]),
  ),
});

export const cabecalhoDaPagina = (): string =>
  '<div class="cabeca-pagina"><h1>Skills</h1><button type="button" class="btn btn-primario" data-nova>Nova skill</button></div>';
