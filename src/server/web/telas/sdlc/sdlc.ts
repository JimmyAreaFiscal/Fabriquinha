/**
 * Aba Etapas e agentes do projeto (comparacao-sdlc §7.1) como funções puras: quem faz cada etapa e com quais skills, o
 * `Estado` do formulário da configuração SDLC em texto, a conversão de ida e volta com o contrato `Projeto` e o HTML
 * dos grupos. O DOM e a rede ficam em sdlc-montar.ts.
 */
import type { Projeto } from "../../../../modulos/demandas/publico.ts";
import type { Persona } from "../../../../modulos/sessoes/publico.ts";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import { escapar, nomeDoModelo } from "../../apresentacao/render.ts";
import { type Erros, errosDoZod, idDe, marca } from "../configuracao/configuracao.ts";
import { topoDoProjeto } from "../projeto/projeto.ts";

/** Uma linha do formulário: todo campo é o texto digitado. */
export type Linha = Record<string, string>;

export interface Estado {
  branch_base: string;
  chave_sonarqube: string;
  /** Só leitura aqui (quem edita é o cadastro do projeto, na Configuração). */
  raiz_git: string;
  hospedagem: string;
  /** O cursor da varredura de commits humanos (`varredura_base`): a tela o mostra como veio e não o grava. */
  cursor: string;
  fitness: Linha[];
  linguagens: Linha[];
  e2e: Linha[];
  globs: Linha[];
}

export type GrupoDeLista = "fitness" | "linguagens" | "e2e" | "globs";

export const CAMPOS_DO_PROJETO = ["branch_base", "chave_sonarqube", "raiz_git", "hospedagem", "cursor"] as const;

/** Os grupos de linhas: campo, rótulo e se o texto é de código (fonte mono). */
export const GRUPOS: readonly {
  chave: GrupoDeLista;
  titulo: string;
  nota: string;
  campos: readonly (readonly [string, string, boolean])[];
}[] = [
  {
    chave: "fitness",
    titulo: "Fitness",
    nota: "pelo menos uma; rodam no desenvolvimento e na revisão",
    campos: [
      ["nome", "Nome", true],
      ["comando", "Comando", true],
      ["descricao", "Descrição (até 300)", false],
    ],
  },
  {
    chave: "linguagens",
    titulo: "Linguagens",
    nota: "pelo menos uma; o caminho é relativo à raiz git",
    campos: [
      ["caminho", "Caminho", true],
      ["linguagem", "Linguagem", false],
      ["comando_teste", "Comando de teste", true],
    ],
  },
  {
    chave: "e2e",
    titulo: "E2E",
    nota: "opcional por linguagem; exige ao menos um glob",
    campos: [
      ["caminho_linguagem", "Caminho da linguagem", true],
      ["comando_build", "Build", true],
      ["comando_execucao", "Execução", true],
      ["codigo_falha", "Código de falha", true],
    ],
  },
  {
    chave: "globs",
    titulo: "Globs",
    nota: "arquivos que disparam o E2E da linguagem",
    campos: [
      ["caminho_linguagem", "Caminho da linguagem", true],
      ["glob", "Glob", true],
    ],
  },
];

/** A linha com todos os campos do grupo vazios. */
/** @testes função pura da tela, testada sem montar o DOM */
export const linhaEmBranco = (chave: GrupoDeLista): Linha =>
  Object.fromEntries(GRUPOS.filter((g) => g.chave === chave).flatMap((g) => g.campos.map(([campo]) => [campo, ""])));

/** O contrato em texto, sem as etapas, a preparação e a instalação: o cadastro do projeto, na Configuração, as edita. */
export function doProjeto(p: Projeto, cursor = ""): Estado {
  return {
    branch_base: p.branch_base,
    chave_sonarqube: p.chave_sonarqube,
    raiz_git: p.raiz_git,
    hospedagem: p.hospedagem,
    cursor,
    fitness: p.verificacoes.fitness.map((f) => ({ ...f })),
    linguagens: p.verificacoes.linguagens.map((l) => ({ ...l })),
    e2e: p.verificacoes.e2e.map((e) => ({ ...e, codigo_falha: String(e.codigo_falha) })),
    globs: p.verificacoes.globs.map((g) => ({ ...g })),
  };
}

type Verificacoes = Projeto["verificacoes"];

/** O corpo do POST, sem as etapas e a preparação: a gravação as mantém como o cadastro do projeto as deixou. */
export function paraProjeto(
  e: Estado,
  nome: string,
): Omit<
  Projeto,
  "etapas" | "persona_auditor_automatico" | "effort_auditor_automatico" | "link_produto" | "verificacoes"
> & {
  verificacoes: Omit<Verificacoes, "preparacao" | "instalacao">;
} {
  return {
    nome,
    branch_base: e.branch_base,
    chave_sonarqube: e.chave_sonarqube,
    raiz_git: e.raiz_git,
    hospedagem: e.hospedagem as Projeto["hospedagem"],
    verificacoes: {
      fitness: e.fitness as Verificacoes["fitness"],
      linguagens: e.linguagens as Verificacoes["linguagens"],
      e2e: e.e2e.map((l) => ({ ...l, codigo_falha: Number(l.codigo_falha) })) as Verificacoes["e2e"],
      globs: e.globs as Verificacoes["globs"],
    },
  };
}

/** Os erros do 422 por campo do formulário: o servidor os dá sob `verificacoes.`, e a tela os guarda sem o prefixo. */
export const errosDoServidor = (texto: string): Erros =>
  new Map([...errosDoZod(texto)].map(([caminho, mensagens]) => [caminho.replace(/^verificacoes\./, ""), mensagens]));

export const adicionar = (e: Estado, chave: GrupoDeLista): Estado => ({
  ...e,
  [chave]: [...e[chave], linhaEmBranco(chave)],
});

export const remover = (e: Estado, chave: GrupoDeLista, indice: number): Estado => ({
  ...e,
  [chave]: e[chave].filter((_, i) => i !== indice),
});

interface OpcoesDaCelula {
  campo: string;
  mono?: boolean;
  leitura?: boolean;
}

/** Rótulo de 18 px, controle de 34 px e o erro sob ele, em posição absoluta: nada se desloca (estilo.css). */
function celula(erros: Erros, caminho: string, rotulo: string, valor: string, o: OpcoesDaCelula): string {
  const m = marca(erros, caminho);
  const atributos = `${o.mono ? ' class="mono"' : ""} id="${idDe(caminho)}" data-campo="${o.campo}" value="${escapar(valor)}"${o.leitura ? " readonly" : ""}${m.aria}`;
  return `<div class="celula${m.classe}"><label for="${idDe(caminho)}">${rotulo}</label><input${atributos}>${m.msg}</div>`;
}

const cabecalhoDoGrupo = (titulo: string, nota: string, erros: Erros, caminho: string): string =>
  `<h3>${titulo} <span class="nota">· ${nota}</span></h3>${marca(erros, caminho).msg}`;

function projeto(e: Estado, erros: Erros): string {
  const celulas = [
    celula(erros, "branch_base", "Branch base", e.branch_base, { campo: "branch_base", mono: true }),
    celula(erros, "chave_sonarqube", "Projeto no SonarQube", e.chave_sonarqube, {
      campo: "chave_sonarqube",
      mono: true,
    }),
    celula(erros, "raiz_git", "Caminho do repositório", e.raiz_git, { campo: "raiz_git", mono: true, leitura: true }),
    celula(erros, "hospedagem", "Hospedagem", e.hospedagem, { campo: "hospedagem", mono: true, leitura: true }),
  ];
  const nota =
    "A branch base é a do cadastro do projeto, na Configuração: mudar aqui muda lá. O repositório, a hospedagem, a preparação da worktree e o modelo e o effort de cada etapa só se editam no cadastro.";
  return `<section class="grupo" data-grupo="projeto" aria-label="Projeto"><h3>Projeto</h3><div class="sdlc-linha sdlc-projeto">${celulas.join("")}</div><input type="hidden" data-campo="cursor" value="${escapar(e.cursor)}"><p class="ajuda">${nota}</p></section>`;
}

function lista(g: (typeof GRUPOS)[number], e: Estado, erros: Erros): string {
  const linhas = e[g.chave].map((l, i) => {
    const celulas = g.campos.map(([campo, rotulo, mono]) =>
      celula(erros, `${g.chave}[${String(i)}].${campo}`, rotulo, l[campo] ?? "", { campo, mono }),
    );
    return `<div class="sdlc-linha sdlc-${g.chave}" data-linha>${celulas.join("")}<button type="button" class="btn" data-remover>Remover</button></div>`;
  });
  return `<section class="grupo" data-grupo="${g.chave}" aria-label="${g.titulo}">${cabecalhoDoGrupo(g.titulo, g.nota, erros, g.chave)}${linhas.join("")}<button type="button" class="link" data-adicionar="${g.chave}">Adicionar</button></section>`;
}

/** A aba `/projects/:projeto/sdlc`: o topo do projeto, o lugar das etapas e o da configuração SDLC. */
export const paginaDeEtapas = (nome: string, mes: MetricasDoMes | undefined): string =>
  `${topoDoProjeto(nome, mes, "etapas")}<div data-etapas-e-agentes></div><section class="configuracao-sdlc" aria-labelledby="titulo-configuracao-sdlc"><h2 id="titulo-configuracao-sdlc">Configuração SDLC</h2><div data-configuracao-sdlc></div></section>`;

/** O projeto sem configuração SDLC gravada: a mensagem e o botão que abre os grupos. */
export const vazio = (nome: string): string =>
  `<div class="vazio-sdlc superficie"><p>O projeto ${escapar(nome)} ainda não tem configuração SDLC.</p><button type="button" class="btn btn-primario" data-criar>Criar configuração</button></div>`;

/** A configuração de partida do vazio: uma fitness function e uma linguagem em branco, que o domínio exige. */
export const estadoInicial = (rascunho: Estado): Estado => adicionar(adicionar(rascunho, "fitness"), "linguagens");

interface OpcoesDoFormulario {
  erros: Erros;
  /** O 409 ou o 502 do servidor, que não é de um campo. */
  falha?: string;
  salvo?: boolean;
}

/** O formulário com todos os grupos da seção 7.1 e o Salvar. */
export function formulario(estadoDoFormulario: Estado, { erros, falha, salvo }: OpcoesDoFormulario): string {
  const contagem =
    erros.size > 0
      ? `<span class="msg-erro">${String(erros.size)} ${erros.size === 1 ? "campo" : "campos"} com erro</span>`
      : "";
  const rodape =
    (falha ? `<span class="msg-erro falha" role="alert">${escapar(falha)}</span>` : "") +
    (salvo ? '<span class="ajuda" role="status">Configuração salva.</span>' : "") +
    contagem;
  const corpo = [projeto(estadoDoFormulario, erros), ...GRUPOS.map((g) => lista(g, estadoDoFormulario, erros))].join(
    "",
  );
  return `<form class="form painel-config superficie" data-sdlc novalidate>${corpo}<div class="rodape-form">${rodape}<button type="submit" class="btn btn-primario">Salvar</button></div></form>`;
}

interface SkillsDaEtapaNoProjeto {
  herdadas: readonly string[];
  acrescentar: readonly string[];
  retirar: readonly string[];
  efetivas: readonly string[];
}

export type SkillsDoProjetoPorEtapa = Partial<Record<string, SkillsDaEtapaNoProjeto>>;

interface SkillParaAtribuir {
  nome: string;
  embutida: boolean;
}

interface EtapaParaAtribuir {
  nome: string;
  rotulo: string;
}

interface MarcaDaSkillNaEtapa {
  skill: string;
  etapa: string;
  marcada: boolean;
  herdada: boolean;
}

const DICA_DA_SKILL_EMBUTIDA = "embutida e obrigatória";

function situacaoDaSkillNaEtapa(embutida: boolean, herdada: boolean, marcada: boolean): string {
  if (embutida) return marcada ? DICA_DA_SKILL_EMBUTIDA : "";
  if (herdada) return marcada ? "herdada do padrão global" : "retirada";
  return marcada ? "acrescentada" : "";
}

function skillNaEtapa(
  skill: SkillParaAtribuir,
  etapa: string,
  skillsDaEtapa: SkillsDaEtapaNoProjeto | undefined,
): string {
  const herdada = skillsDaEtapa?.herdadas.includes(skill.nome) ?? false;
  const marcada = skillsDaEtapa?.efetivas.includes(skill.nome) ?? false;
  const nome = escapar(skill.nome);
  const situacao = situacaoDaSkillNaEtapa(skill.embutida, herdada, marcada);
  const dica = skill.embutida && marcada ? ` title="${DICA_DA_SKILL_EMBUTIDA}"` : "";
  const controle = `<input type="checkbox" data-skill="${nome}" data-etapa="${escapar(etapa)}" data-herdada="${String(herdada)}" aria-label="${nome} em ${escapar(etapa)}"${marcada ? " checked" : ""}${skill.embutida ? " disabled" : ""}${dica}>`;
  return `<li data-situacao="${escapar(situacao)}"${dica}><label>${controle} <span class="mono">${nome}</span></label> <span class="ajuda">${escapar(situacao)}</span></li>`;
}

/** A persona alocada à etapa neste projeto e o effort com que ela roda: o da etapa ou, sem ele, o da persona. */
interface PersonaAlocada {
  persona: Persona;
  effort: string;
}

interface AgenteDaEtapa extends EtapaParaAtribuir {
  alocada?: PersonaAlocada;
}

/** Cada etapa com a persona da alocação do projeto; a persona que não existe mais fica de fora. */
export function agentesDasEtapas(
  etapas: readonly EtapaParaAtribuir[],
  alocacoes: Projeto["etapas"],
  personas: readonly Persona[],
): AgenteDaEtapa[] {
  return etapas.map((etapa) => {
    const alocacao = alocacoes.find((alocacaoDaEtapa) => alocacaoDaEtapa.etapa === etapa.nome);
    const persona = personas.find((personaAlocada) => personaAlocada.id === alocacao?.persona_id);
    return persona ? { ...etapa, alocada: { persona, effort: alocacao?.effort ?? persona.effort } } : etapa;
  });
}

/** A cor do avatar das três personas padrão, pelo id que a migração lhes deu; as demais ficam neutras. */
const AVATAR_DA_PERSONA_PADRAO: Readonly<Record<number, string>> = {
  1: "avatar-desenvolvimento",
  2: "avatar-revisao",
  3: "avatar-encerramento",
};

/** A persona com o avatar, que leva à página dela, e o modelo com o effort; sem persona, o aviso. */
function quemFazAEtapa(alocada: PersonaAlocada | undefined): string {
  if (!alocada) return '<span class="persona-da-etapa muted">sem persona</span><span class="modelo-da-etapa"></span>';
  const { persona, effort } = alocada;
  const avatar = AVATAR_DA_PERSONA_PADRAO[persona.id] ?? "";
  return `<a class="persona-da-etapa" href="/personas/${String(persona.id)}"><span class="avatar-persona ${avatar}" aria-hidden="true">${escapar(persona.nome.slice(0, 2))}</span>${escapar(persona.nome)}</a><span class="modelo-da-etapa" title="${escapar(nomeDoModelo(persona.modelo))}">${escapar(persona.modelo.nome)} <span class="muted">· ${escapar(effort)}</span></span>`;
}

/** As skills que valem na etapa: as do padrão global com borda, as só deste projeto em destaque. */
function skillsEfetivas(skillsDaEtapa: SkillsDaEtapaNoProjeto | undefined): string {
  const efetivas = skillsDaEtapa?.efetivas ?? [];
  if (efetivas.length === 0) return '<span class="skills-da-etapa"><span class="muted">nenhuma</span></span>';
  const chips = efetivas.map((skill) => {
    const origem = skillsDaEtapa?.acrescentar.includes(skill) ? "skill-do-projeto" : "skill-do-padrao";
    return `<span class="chip-da-skill ${origem}">${escapar(skill)}</span>`;
  });
  return `<span class="skills-da-etapa">${chips.join("")}</span>`;
}

interface OpcoesDasEtapas {
  /** A etapa com o ajuste das skills aberto. */
  aberta?: string;
  salvo?: boolean;
}

/** A linha da etapa e, sob ela, o ajuste das skills do projeto, que o Ajustar abre. */
function linhaDaEtapa(
  agente: AgenteDaEtapa,
  skills: readonly SkillParaAtribuir[],
  skillsDoProjeto: SkillsDoProjetoPorEtapa,
  aberta: boolean,
): string {
  const nome = escapar(agente.nome);
  const rotulo = escapar(agente.rotulo);
  const skillsDaEtapa = skillsDoProjeto[agente.nome];
  const ajustar = `<button type="button" class="btn botao-ajustar" data-ajustar="${nome}" aria-expanded="${String(aberta)}" aria-controls="ajuste-${nome}" aria-label="Ajustar as skills de ${rotulo}">Ajustar</button>`;
  const ajuste = `<div class="ajuste-da-etapa" id="ajuste-${nome}"${aberta ? "" : " hidden"}><p class="ajuda">O que vem do padrão global, o que este projeto acrescenta e o que retira.</p><ul>${skills.map((skill) => skillNaEtapa(skill, agente.nome, skillsDaEtapa)).join("")}</ul><button type="submit" class="btn btn-primario btn-pequeno">Salvar</button></div>`;
  return `<div class="etapa-do-projeto" data-etapa-skills="${nome}"><div class="linha-da-etapa"><span class="nome-da-etapa">${rotulo}</span>${quemFazAEtapa(agente.alocada)}${skillsEfetivas(skillsDaEtapa)}${ajustar}</div>${ajuste}</div>`;
}

/** Quem faz cada etapa neste projeto, com o modelo, o effort e as skills, e o ajuste das skills do projeto por etapa. */
export function etapasEAgentes(
  agentes: readonly AgenteDaEtapa[],
  skills: readonly SkillParaAtribuir[],
  skillsDoProjeto: SkillsDoProjetoPorEtapa,
  { aberta, salvo }: OpcoesDasEtapas = {},
): string {
  const legenda = `<span class="legenda-das-skills"><span><i class="amostra-do-padrao"></i>do padrão global</span><span><i class="amostra-do-projeto"></i>só deste projeto</span></span>`;
  const status = salvo ? '<span class="ajuda" role="status">Skills salvas.</span>' : "";
  const cabeca =
    '<div class="cabeca-das-etapas" aria-hidden="true"><span>Etapa</span><span>Persona</span><span>Modelo · esforço</span><span>Skills</span></div>';
  const linhas = agentes.map((agente) => linhaDaEtapa(agente, skills, skillsDoProjeto, agente.nome === aberta));
  return `<div class="topo-das-etapas"><p class="muted">Quem faz cada etapa neste projeto e com quais skills.</p>${status}${legenda}</div><form class="lista-de-linhas etapas-do-projeto" data-skills-projeto aria-label="Etapas e agentes" novalidate>${cabeca}${linhas.join("")}</form>`;
}

/** O corpo do `PUT /api/projects/:projeto/skills`: toda etapa entra, mesmo sem ajuste, para o ajuste desfeito ser gravado. */
export function corpoDoAjusteDeSkills(
  etapas: readonly EtapaParaAtribuir[],
  marcas: readonly MarcaDaSkillNaEtapa[],
): { etapas: Record<string, { acrescentar: string[]; retirar: string[] }> } {
  const nomesCom = (etapa: string, aplica: (m: MarcaDaSkillNaEtapa) => boolean): string[] =>
    marcas.filter((m) => m.etapa === etapa && aplica(m)).map((m) => m.skill);
  return {
    etapas: Object.fromEntries(
      etapas.map(({ nome }) => [
        nome,
        {
          acrescentar: nomesCom(nome, (m) => m.marcada && !m.herdada),
          retirar: nomesCom(nome, (m) => !m.marcada && m.herdada),
        },
      ]),
    ),
  };
}
