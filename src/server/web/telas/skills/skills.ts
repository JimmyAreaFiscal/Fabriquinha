/**
 * Página /skills como funções puras: a lista do catálogo à esquerda, o detalhe da skill escolhida à direita (Conteúdo,
 * Onde é usada, Versões e o editor do `SKILL.md`) e a janela que atribui a skill às etapas no padrão global, mais o
 * corpo que a rede pede. A criação e as instalações ficam em skills-nova.ts; o DOM e a rede, em skills-montar.ts.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { EtapaDoSdlc } from "../../../system/api/contrato/etapas.ts";
import type { SkillDoCatalogo, VersaoDoConteudo } from "../../../system/api/contrato/skills.ts";
import { markdown, markdownEmLinha } from "../../apresentacao/markdown.ts";
import { escapar } from "../../apresentacao/render.ts";

export type Skill = SkillDoCatalogo;
export type VersaoDaSkill = VersaoDoConteudo;
export type SkillsPorEtapa = Partial<Record<string, readonly string[]>>;
export type FiltroDeOrigem = "todas" | "embutidas" | "instaladas";
export type AbaDaSkill = "conteudo" | "uso" | "versoes";
type TipoDaOrigem = Skill["origem"]["tipo"];

interface EtapaComRotulo {
  nome: EtapaTicket;
  rotulo: string;
}

interface EdicaoDaSkill {
  conteudo: string;
  erro?: string;
}

interface EstadoDoDetalhe {
  skill: Skill;
  aba: AbaDaSkill;
  versoes: readonly VersaoDaSkill[];
  etapas: readonly EtapaComRotulo[];
  atribuicoes: SkillsPorEtapa;
  edicao?: EdicaoDaSkill;
  aviso?: string;
}

const SELO_DA_ORIGEM: Record<TipoDaOrigem, string> = {
  embutida: "embutida",
  git: "git",
  pasta: "pasta",
  conteudo: "criada aqui",
};
const ROTULO_DA_ORIGEM: Record<TipoDaOrigem, string> = {
  embutida: "Embutida no pacote",
  git: "Instalada do Git",
  pasta: "Instalada de pasta",
  conteudo: "Criada aqui",
};
const SEM_CONTEUDO_NA_TELA: Record<Exclude<TipoDaOrigem, "conteudo">, string> = {
  embutida: "O SKILL.md vem no pacote da Fabriquinha; esta tela só mostra o texto das skills criadas aqui.",
  git: "O SKILL.md fica no repositório de origem; esta tela só mostra o texto das skills criadas aqui.",
  pasta: "O SKILL.md fica na pasta de origem, no host; esta tela só mostra o texto das skills criadas aqui.",
};
const FILTROS: readonly (readonly [FiltroDeOrigem, string])[] = [
  ["todas", "Todas"],
  ["embutidas", "Embutidas"],
  ["instaladas", "Instaladas"],
];
const TAMANHO_DO_COMMIT_CURTO = 7;
const TAMANHO_DO_SHA256_CURTO = 12;
const TAMANHO_DO_SHA256_DA_VERSAO = 8;
const CABECALHO_DO_SKILL_MD = /^---\n[\s\S]*?\n---(?:\n|$)/;
const FORMATO_DA_DATA_DA_VERSAO = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const ICONE_DE_FECHAR =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';

const ehEmbutida = (skill: Skill): boolean => skill.origem.tipo === "embutida";

/** As etapas que lançam o pi, na ordem do catálogo: as que a janela de atribuição e o grupo Skills por etapa oferecem. */
export const colunasDaGrade = (etapas: readonly EtapaDoSdlc[]): EtapaComRotulo[] =>
  etapasComRotulo(etapas.filter(({ executor }) => executor.startsWith("agente")));

/** Todas as etapas, na ordem do catálogo, com o rótulo que a aba Onde é usada mostra. */
export const etapasComRotulo = (etapas: readonly EtapaDoSdlc[]): EtapaComRotulo[] =>
  etapas.map(({ nome, exibicao }) => ({ nome, rotulo: exibicao.rotulo }));

export const mensagemDeErro = (erro: string | undefined): string =>
  erro === undefined ? "" : `<span class="msg-erro skills-erro" role="alert" data-erro>${escapar(erro)}</span>`;

function passaNoFiltro(skill: Skill, filtro: FiltroDeOrigem): boolean {
  return filtro === "todas" || (filtro === "embutidas") === ehEmbutida(skill);
}

function itemDaLista(skill: Skill, escolhida: string | null): string {
  const nome = escapar(skill.nome);
  const seloInstalada = ehEmbutida(skill) ? "" : " skills-selo-instalada";
  return `<button type="button" class="skills-item" data-skill="${nome}" aria-current="${String(skill.nome === escolhida)}"><span class="skills-item-topo"><span class="skills-item-nome">${nome}</span><span class="skills-selo${seloInstalada}">${SELO_DA_ORIGEM[skill.origem.tipo]}</span></span><span class="skills-item-descricao">${markdownEmLinha(skill.descricao ?? "—")}</span></button>`;
}

/** A coluna da esquerda: o total, o filtro pela origem com a contagem de cada um e uma linha por skill do filtro. */
export function catalogoDeSkills(skills: readonly Skill[], filtro: FiltroDeOrigem, escolhida: string | null): string {
  const embutidas = skills.filter(ehEmbutida).length;
  const total: Record<FiltroDeOrigem, number> = {
    todas: skills.length,
    embutidas,
    instaladas: skills.length - embutidas,
  };
  const botoesDoFiltro = FILTROS.map(
    ([id, rotulo]) =>
      `<button type="button" role="tab" aria-selected="${String(id === filtro)}" data-filtro="${id}">${rotulo} <span class="skills-filtro-total">${String(total[id])}</span></button>`,
  );
  const itens = skills.filter((skill) => passaNoFiltro(skill, filtro)).map((skill) => itemDaLista(skill, escolhida));
  return `<section class="skills-catalogo" data-secao="lista" aria-label="Catálogo de skills"><div class="skills-cabeca"><div class="skills-titulo"><h1>Skills</h1><span class="skills-total">${String(total.todas)} no catálogo · ${String(total.instaladas)} instaladas</span></div><button type="button" class="btn btn-primario" data-nova>+ Nova skill</button></div><div class="segmentado skills-filtro" role="tablist" aria-label="Filtrar pela origem">${botoesDoFiltro.join("")}</div><div class="skills-lista">${itens.join("")}</div></section>`;
}

/** A versão atual como a origem a identifica: commit curto (Git), SHA-256 curto (Pasta e Embutida) ou "versão N". */
function versaoAtualDaSkill({ origem, commit, versao, sha256 }: Skill): string | null {
  if (origem.tipo === "conteudo") return `versão ${String(versao)}`;
  const identificador =
    origem.tipo === "git" ? commit?.slice(0, TAMANHO_DO_COMMIT_CURTO) : sha256?.slice(0, TAMANHO_DO_SHA256_CURTO);
  return identificador ?? null;
}

function detalheDaOrigem(skill: Skill): string {
  const { origem } = skill;
  const ondeEsta = origem.tipo === "git" ? [origem.url, origem.ref, origem.caminho] : [];
  if (origem.tipo === "pasta") ondeEsta.push(origem.caminho);
  const versao = versaoAtualDaSkill(skill);
  return (versao === null ? ondeEsta : [...ondeEsta, versao]).join(" · ");
}

function dicaDaEdicao(origem: Skill["origem"]): string {
  if (origem.tipo === "git") return `Muda no repositório de origem; a Fabriquinha lê a ref ${origem.ref}.`;
  if (origem.tipo === "pasta") return "Muda na pasta de origem, no host.";
  if (origem.tipo === "embutida") return "Embutidas não podem ser editadas: mudam com a versão da Fabriquinha.";
  return "Editar cria uma versão nova.";
}

function cabecaDoDetalhe(skill: Skill): string {
  const editavel = skill.origem.tipo === "conteudo";
  const dica = escapar(dicaDaEdicao(skill.origem));
  const desabilitado = editavel ? "" : ' aria-disabled="true"';
  const explicacao = editavel ? "" : `<p class="skills-dica">${dica}</p>`;
  return `<header class="skills-detalhe-cabeca"><div class="skills-identidade"><h2 class="skills-nome">${escapar(skill.nome)}</h2><p class="skills-descricao">${markdownEmLinha(skill.descricao ?? "—")}</p><div class="skills-origem"><span class="skills-origem-rotulo">${ROTULO_DA_ORIGEM[skill.origem.tipo]}</span><span class="skills-origem-detalhe">${escapar(detalheDaOrigem(skill))}</span></div></div><div class="skills-acoes"><button type="button" class="btn" data-atribuir>Atribuir</button><button type="button" class="btn btn-primario" data-editar title="${dica}"${desabilitado}>Editar</button></div></header>${explicacao}`;
}

/** O `SKILL.md` inteiro como foi escrito: o cabeçalho YAML num bloco, o resto em Markdown com o HTML escapado. */
function skillMdLegivel(texto: string): string {
  const cabecalho = CABECALHO_DO_SKILL_MD.exec(texto)?.[0] ?? "";
  const blocoDoCabecalho =
    cabecalho === "" ? "" : `<pre class="skills-cabecalho-yaml">${escapar(cabecalho.trimEnd())}</pre>`;
  return `<article class="skills-md" data-conteudo>${blocoDoCabecalho}${markdown(texto.slice(cabecalho.length))}</article>`;
}

function editorDaVersao(proximaVersao: number, { conteudo, erro }: EdicaoDaSkill): string {
  const proxima = String(proximaVersao);
  return `<form class="skills-editor" data-editor="versao" novalidate><label for="skills-md-da-versao">SKILL.md · salvar cria a versão ${proxima}</label><textarea id="skills-md-da-versao" data-campo="conteudo" rows="20" spellcheck="false">${escapar(conteudo)}</textarea><div class="skills-rodape">${mensagemDeErro(erro)}<button type="button" class="btn" data-cancelar-edicao>Cancelar</button><button type="submit" class="btn btn-primario">Salvar versão ${proxima}</button></div></form>`;
}

function abaDeConteudo({ skill, versoes, edicao }: EstadoDoDetalhe): string {
  if (skill.origem.tipo !== "conteudo") return `<p class="skills-vazio">${SEM_CONTEUDO_NA_TELA[skill.origem.tipo]}</p>`;
  const ultima = versoes.at(-1);
  if (edicao !== undefined) return editorDaVersao((ultima?.versao ?? 0) + 1, edicao);
  return skillMdLegivel(ultima?.conteudo ?? "");
}

function abaOndeEUsada(skill: Skill, etapasDaSkill: readonly EtapaComRotulo[]): string {
  const como = ehEmbutida(skill) ? "vem com a etapa · não sai" : "padrão global · todos os projetos";
  const linhas = etapasDaSkill.map(
    ({ rotulo }) =>
      `<li class="skills-uso-linha"><span class="skills-uso-etapa">${escapar(rotulo)}</span><span class="skills-uso-como">${como}</span></li>`,
  );
  const listaDeUso =
    linhas.length === 0
      ? '<p class="skills-vazio">Nenhuma etapa recebe esta skill.</p>'
      : `<ul class="skills-uso-lista">${linhas.join("")}</ul>`;
  return `<div class="skills-uso" data-uso><h3 class="skills-uso-titulo">Etapas</h3>${listaDeUso}</div>`;
}

function abaDeVersoes(versoes: readonly VersaoDaSkill[]): string {
  const atual = versoes.at(-1)?.versao;
  const linhas = [...versoes].reverse().map(({ versao, sha256, salva_em }) => {
    const marcaDaAtual = versao === atual ? '<span class="skills-atual">atual</span>' : "";
    return `<li class="skills-versao"><span class="skills-versao-numero">v${String(versao)}</span><span class="skills-versao-sha">sha256 ${sha256.slice(0, TAMANHO_DO_SHA256_DA_VERSAO)}…</span>${marcaDaAtual}<time datetime="${escapar(salva_em)}">${FORMATO_DA_DATA_DA_VERSAO.format(Date.parse(salva_em))}</time></li>`;
  });
  return `<ol class="skills-versoes" data-historico>${linhas.join("")}</ol>`;
}

/** A coluna da direita: cabeçalho com origem e ações, e as abas Conteúdo, Onde é usada e (só a criada aqui) Versões. */
export function detalheDaSkill(estado: EstadoDoDetalhe): string {
  const { skill, aba, versoes, etapas, atribuicoes, aviso } = estado;
  const etapasDaSkill = etapas.filter(({ nome }) => atribuicoes[nome]?.includes(skill.nome) ?? false);
  const abas: (readonly [AbaDaSkill, string])[] = [
    ["conteudo", "Conteúdo"],
    ["uso", `Onde é usada (${String(etapasDaSkill.length)})`],
  ];
  if (skill.origem.tipo === "conteudo") abas.push(["versoes", `Versões (${String(versoes.length)})`]);
  const botoesDasAbas = abas.map(
    ([id, rotulo]) =>
      `<button type="button" role="tab" aria-selected="${String(id === aba)}" data-aba="${id}">${rotulo}</button>`,
  );
  const painelDaAba: Record<AbaDaSkill, () => string> = {
    conteudo: () => abaDeConteudo(estado),
    uso: () => abaOndeEUsada(skill, etapasDaSkill),
    versoes: () => abaDeVersoes(versoes),
  };
  const linhaDoAviso = aviso === undefined ? "" : `<p class="skills-aviso" role="status">${escapar(aviso)}</p>`;
  return `<section class="skills-detalhe" data-secao="detalhe" aria-label="Skill escolhida">${cabecaDoDetalhe(skill)}${linhaDoAviso}<div class="abas skills-abas" role="tablist" aria-label="Partes da skill">${botoesDasAbas.join("")}</div>${painelDaAba[aba]()}</section>`;
}

export const detalheSemSkill = (): string =>
  '<section class="skills-detalhe" data-secao="detalhe" aria-label="Skill escolhida"><p class="skills-vazio">Escolha uma skill na lista.</p></section>';

function opcaoDaEtapa(skill: Skill, etapa: EtapaComRotulo, atribuicoes: SkillsPorEtapa): string {
  const embutida = ehEmbutida(skill);
  const marcada = atribuicoes[etapa.nome]?.includes(skill.nome) ?? false;
  const nota = embutida && marcada ? "vem com a etapa" : "";
  return `<label class="skills-opcao"><input type="checkbox" data-etapa="${etapa.nome}"${marcada ? " checked" : ""}${embutida ? " disabled" : ""}><span class="skills-marca" aria-hidden="true"></span><span class="skills-opcao-rotulo">${escapar(etapa.rotulo)}</span><span class="skills-opcao-nota">${nota}</span></label>`;
}

/** O conteúdo da janela Atribuir: uma caixa por etapa; na embutida, todas travadas, e só Fechar. */
export function janelaDeAtribuicao(
  skill: Skill,
  etapas: readonly EtapaComRotulo[],
  atribuicoes: SkillsPorEtapa,
  erro?: string,
): string {
  const embutida = ehEmbutida(skill);
  const explicacao = embutida
    ? "Embutidas vêm com a etapa e não saem dela; só as instaladas e as criadas aqui entram no padrão global."
    : "Padrão global: vale em todos os projetos. Cada projeto ajusta na aba Etapas e agentes.";
  const botoes = embutida
    ? '<button type="button" class="btn" data-fechar-atribuicao>Fechar</button>'
    : '<button type="button" class="btn" data-fechar-atribuicao>Cancelar</button><button type="submit" class="btn btn-primario">Salvar</button>';
  const opcoes = etapas.map((etapa) => opcaoDaEtapa(skill, etapa, atribuicoes));
  return `<form class="skills-janela-corpo" data-atribuicao novalidate><div class="skills-janela-cabeca"><h2>Atribuir <span class="mono">${escapar(skill.nome)}</span></h2><button type="button" class="btn btn-fantasma btn-icone" data-fechar-atribuicao aria-label="Fechar" title="Fechar (Esc)">${ICONE_DE_FECHAR}</button></div><div class="skills-janela-lista"><p class="skills-janela-explicacao">${explicacao}</p>${opcoes.join("")}</div><div class="skills-janela-rodape">${mensagemDeErro(erro)}${botoes}</div></form>`;
}

/**
 * O corpo do `PUT /api/skills/atribuicoes` depois da janela: toda etapa oferecida entra, com as outras skills dela
 * intactas e esta só onde ficou marcada, para a etapa esvaziada também ser gravada.
 */
export const corpoDaAtribuicaoDaSkill = (
  etapas: readonly EtapaComRotulo[],
  atribuicoes: SkillsPorEtapa,
  nomeDaSkill: string,
  etapasMarcadas: readonly string[],
): { etapas: Record<string, string[]> } => ({
  etapas: Object.fromEntries(
    etapas.map(({ nome }) => {
      const outrasSkills = (atribuicoes[nome] ?? []).filter((skill) => skill !== nomeDaSkill);
      return [nome, etapasMarcadas.includes(nome) ? [...outrasSkills, nomeDaSkill] : outrasSkills];
    }),
  ),
});
