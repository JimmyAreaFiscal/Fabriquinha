/**
 * Configuração (F7 §4.4) como funções puras: o menu lateral, o agendador e o formulário de projeto, com os erros do
 * `zod` ao lado de cada campo. O DOM e a rede ficam em configuracao-montar.ts.
 */
import type { Projeto } from "../../../../modulos/demandas/publico.ts";
import type { Hospedagem } from "../../../../modulos/repositorio/publico.ts";
import type { Effort, Modelo, Persona } from "../../../../modulos/sessoes/publico.ts";
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { ListaDePastas } from "../../../system/api/contrato/pastas.ts";
import type {
  EstadoDaConfiguracao,
  EstadoDoAmbiente,
  ProjetoCadastrado,
} from "../../../system/api/contrato/configuracao.ts";
import { escapar, hora } from "../../apresentacao/render.ts";
import { etapasDoSdlc } from "../../apresentacao/etapas.ts";
import { seletorDeModelo } from "../../apresentacao/seletor_de_modelo.ts";
import type { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";

/** A persona e o effort de cada etapa; a etapa ausente usa a persona padrão e o effort da persona. */
type ConfiguracoesPorEtapa = Pick<ProjetoCadastrado, "configuracoes">;

type Alocacao = NonNullable<ProjetoCadastrado["configuracoes"][EtapaTicket]>;

/** A persona como o seletor da grade a lê, com as linhas de que ela é a padrão. */
export type PersonaDaGrade = Pick<Persona, "id" | "nome"> & { padrao_de: readonly string[] };

/** `GET /api/projetos`: os projetos cadastrados. */
export type ProjetoListado = Projeto;

/**
 * O projeto no formulário, só com o que o cadastro pede; o novo ainda não tem hospedagem (o F5 a deduz do remoto ao
 * salvar).
 */
export type Rascunho = Pick<Projeto, "nome" | "raiz_git" | "branch_base" | "harness" | "arquivos_de_dependencias"> &
  ConfiguracoesPorEtapa & {
    auditor_automatico: Alocacao;
    preparacao: string[];
    instalacao: string[];
    hospedagem?: Hospedagem;
  };

/** O projeto cadastrado como o formulário o edita: a preparação da worktree solta das Verificações. */
export const rascunhoDe = ({
  nome,
  raiz_git,
  branch_base,
  harness,
  arquivos_de_dependencias,
  hospedagem,
  verificacoes,
  configuracoes,
  persona_auditor_automatico,
  effort_auditor_automatico,
  modelo_auditor_automatico,
}: ProjetoCadastrado): Rascunho => ({
  nome,
  raiz_git,
  branch_base,
  harness,
  ...(arquivos_de_dependencias && { arquivos_de_dependencias }),
  hospedagem,
  preparacao: verificacoes.preparacao,
  instalacao: verificacoes.instalacao,
  configuracoes,
  auditor_automatico: {
    persona_id: persona_auditor_automatico,
    ...(effort_auditor_automatico && { effort: effort_auditor_automatico }),
    ...(modelo_auditor_automatico && { modelo: modelo_auditor_automatico }),
  },
});

/** O item do menu escolhido, pelo endereço: `/config`, `/config?ambiente`, `/config?projeto=<nome>` ou `/config?novo`. */
type Selecao = { tipo: "agendador" } | { tipo: "ambiente" } | { tipo: "projeto"; nome: string } | { tipo: "novo" };

export function selecao(busca: string): Selecao {
  const q = new URLSearchParams(busca);
  const nome = q.get("projeto");
  if (nome) return { tipo: "projeto", nome };
  if (q.has("ambiente")) return { tipo: "ambiente" };
  return q.has("novo") ? { tipo: "novo" } : { tipo: "agendador" };
}

export const NOVO: Rascunho = {
  nome: "",
  raiz_git: "",
  branch_base: "main",
  harness: "pi",
  preparacao: [],
  instalacao: [],
  configuracoes: {},
  auditor_automatico: {},
};

/** As mensagens por caminho (`fitness[0].nome`) do 422, a partir do `z.prettifyError` que o servidor manda. */
export type Erros = Map<string, string[]>;

export function errosDoZod(texto: string): Erros {
  const erros: Erros = new Map();
  for (const [, mensagem = "", caminho = ""] of texto.matchAll(/^✖ (.*)(?:\n {2}→ at (.*))?$/gm)) {
    erros.set(caminho, [...(erros.get(caminho) ?? []), mensagem]);
  }
  return erros;
}

/** As mensagens do campo `caminho`, inclusive as de dentro dele (`configuracoes.planejar.effort` no seletor da etapa). */
const mensagensDe = (erros: Erros, caminho: string): string[] =>
  [...erros].flatMap(([c, ms]) => (c === caminho || c.startsWith(`${caminho}.`) ? ms : []));

/** O `id` do controle do campo `caminho` (`campo-fitness[0].nome`), para o `<label for>` e a mensagem de erro. */
export const idDe = (caminho: string, prefixo = "campo"): string => `${prefixo}-${caminho}`;

/** A marca de erro do campo: a classe, o `aria-invalid` ligado à mensagem e a mensagem logo abaixo do controle. */
export function marca(erros: Erros, caminho: string, prefixo?: string): { classe: string; aria: string; msg: string } {
  const ms = mensagensDe(erros, caminho);
  if (ms.length === 0) return { classe: "", aria: "", msg: "" };
  const id = `${idDe(caminho, prefixo)}-erro`;
  return {
    classe: " erro",
    aria: ` aria-invalid="true" aria-describedby="${id}"`,
    msg: `<span class="msg-erro" id="${id}">${ms.map(escapar).join("; ")}</span>`,
  };
}

const HOSPEDAGEM: Record<Hospedagem, string> = { github: "GitHub", "azure-devops": "Azure DevOps" };

/** O cliente não importa valores dos `nucleo/` de src (os .ts vão ao navegador só sem os tipos): os níveis saem das chaves. */
export const EFFORTS = Object.keys({
  off: 0,
  minimal: 0,
  low: 0,
  medium: 0,
  high: 0,
  xhigh: 0,
  max: 0,
} satisfies Record<Effort, 0>);

/** As etapas que lançam agente, na ordem do catálogo, com o rótulo do formulário. */
export const etapasDoFormulario = (): [EtapaTicket, string][] =>
  etapasDoSdlc()
    .etapas.filter(({ executor }) => executor.startsWith("agente"))
    .map(({ nome, exibicao }) => [nome, escapar(exibicao.acao)]);

const atual = (sim: boolean): string => (sim ? ' aria-current="page"' : "");

/** Menu à esquerda: Geral → Agendador, com a marca, e Ambiente; Projetos → um por projeto, com a hospedagem, e o novo. */
export function menu(
  config: Pick<EstadoDaConfiguracao, "agendadorAtivo">,
  projetos: readonly ProjetoListado[],
  sel: Selecao,
): string {
  const ligado = config.agendadorAtivo
    ? '<span class="pill pill-ok">ligado</span>'
    : '<span class="pill pill-neutro">desligado</span>';
  const itens = projetos.map(
    (p) =>
      `<a href="/config?projeto=${encodeURIComponent(p.nome)}"${atual(sel.tipo === "projeto" && sel.nome === p.nome)}>${escapar(p.nome)}<span class="muted hospedagem">${HOSPEDAGEM[p.hospedagem]}</span></a>`,
  );
  return `<nav class="menu-config" aria-label="Configuração"><span class="rotulo">Geral</span><a href="/config"${atual(sel.tipo === "agendador")}>Agendador ${ligado}</a><a href="/config?ambiente"${atual(sel.tipo === "ambiente")}>Ambiente</a><span class="rotulo">Projetos</span>${itens.join("")}<a class="novo" href="/config?novo"${atual(sel.tipo === "novo")}>+ Novo projeto</a></nav>`;
}

const NUMEROS = [
  ["intervaloMin", "Procurar a cada", 1],
  ["timeoutMin", "Tempo limite da execução", 10],
  ["ociosidadeMin", "Parar sessão ociosa após", 5],
] as const;

/** Agendador (F4 §3): interruptor, os três tempos em minutos e a próxima busca. */
export function agendador(estado: EstadoDaConfiguracao, erros: Erros): string {
  const numeros = NUMEROS.map(([campo, rotulo, minimo]) => {
    const m = marca(erros, campo);
    return `<div class="num-campo${m.classe}"><label for="${idDe(campo)}">${rotulo}</label><span class="com-unidade"><input type="number" id="${idDe(campo)}" name="${campo}" value="${String(estado[campo])}" min="${String(minimo)}" max="1440"${m.aria}> min</span>${m.msg}</div>`;
  });
  const busca = estado.proximaBusca
    ? `Próxima busca às <b>${hora(estado.proximaBusca)}</b>`
    : "Desligado: <b>não procura tickets</b>";
  return `<h2>Agendador</h2><form class="agendador superficie" data-agendador novalidate><label class="chave"><input type="checkbox" name="agendadorAtivo"${estado.agendadorAtivo ? " checked" : ""}><span class="trilho-chave"></span><span><strong>Agendador</strong><small>procura tickets abertos das demandas e os executa</small></span></label>${numeros.join("")}<div class="status-ag"><span>${busca}</span></div><button type="submit" class="btn btn-primario">Salvar</button></form>`;
}

const HARNESSES: Record<Projeto["harness"], string> = { pi: "pi", "claude-code": "Claude Code" };

const TIPOS_DE_AMBIENTE: Record<ConfiguracaoDoAmbiente["tipo"], string> = {
  host_local: "Host local",
  microvm: "microvm",
};

const LIMITES_DA_VAGA = [
  ["memoria_maxima_mb", "Memória máxima por vaga", 512, "1", "MB"],
  ["cpus", "CPUs por vaga", 0.1, "any", "CPUs"],
] as const;

const LIMITES_DO_CONJUNTO = [["capacidade_do_conjunto", "Capacidade do conjunto", 1, "1", "vagas"]] as const;

type CampoNumericoDoAmbiente = (typeof LIMITES_DA_VAGA | typeof LIMITES_DO_CONJUNTO)[number];

/** O campo numérico do Ambiente; a capacidade vazia é sem limite. */
function campoNumericoDoAmbiente(
  configuracao: ConfiguracaoDoAmbiente,
  erros: Erros,
  [campo, rotulo, minimo, passo, unidade]: CampoNumericoDoAmbiente,
): string {
  const m = marca(erros, campo);
  const valorGravado = configuracao[campo];
  const semLimite = campo === "capacidade_do_conjunto" ? ' placeholder="sem limite"' : "";
  return `<div class="num-campo${m.classe}"><label for="${idDe(campo)}">${rotulo}</label><span class="com-unidade"><input type="number" id="${idDe(campo)}" name="${campo}" value="${valorGravado === null ? "" : String(valorGravado)}" min="${String(minimo)}" step="${passo}"${semLimite}${m.aria}> ${unidade}</span>${m.msg}</div>`;
}

/** Um seletor do Ambiente com o rótulo e o erro do campo. */
function seletorDoAmbiente(
  erros: Erros,
  campo: string,
  rotulo: string,
  opcoes: Record<string, string>,
  escolhida: string,
) {
  const m = marca(erros, campo);
  const options = Object.entries(opcoes).map(
    ([valor, texto]) => `<option value="${valor}"${valor === escolhida ? " selected" : ""}>${texto}</option>`,
  );
  return `<div class="campo${m.classe}"><label for="${idDe(campo)}">${rotulo}</label><select id="${idDe(campo)}" name="${campo}"${m.aria}>${options.join("")}</select>${m.msg}</div>`;
}

const FORMATO_DO_INSTANTE = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
const instanteLegivel = (instante: string): string => FORMATO_DO_INSTANTE.format(Date.parse(instante));

const FORMATO_DAS_CPUS = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const FORMATO_DA_MEMORIA = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });

/** A CPU e a memória que o sbx mediu na vaga; sem medida (host local ou sbx fora do ar), um traço. */
function usoMedido(medido: EstadoDoAmbiente["conjunto"][number]["medido"] | null): string {
  const [cpus, memoria] = medido
    ? [`${FORMATO_DAS_CPUS.format(medido.cpus)} CPUs`, `${FORMATO_DA_MEMORIA.format(medido.memoria_mb)} MB`]
    : ["—", "—"];
  return `<td class="num">${cpus}</td><td class="num">${memoria}</td>`;
}

/** O nome que o operador vê da vaga do slot `n` (no sbx, `fabriquinha-slot-<n>`); sem slot, um traço. */
const nomeDoSlot = (slot: number | null): string => (slot === null ? "—" : `Fabriquinha - Slot ${String(slot)}`);

function linhaDoAmbiente({
  id,
  slot,
  imagem,
  estado,
  alocado_para,
  criado_em,
  liberado_em,
  medido,
}: EstadoDoAmbiente["conjunto"][number]): string {
  const desde = instanteLegivel(estado === "alocado" ? criado_em : (liberado_em ?? criado_em));
  const podeEliminar = estado === "sujo";
  return `<tr data-ambiente="${escapar(id)}"><td class="mono">${escapar(id)}</td><td>${nomeDoSlot(slot)}</td><td class="mono corta" title="${escapar(imagem)}">${escapar(imagem)}</td><td>${estado}</td><td>${alocado_para ? escapar(alocado_para) : "—"}</td><td>${desde}</td>${usoMedido(medido)}<td><button type="button" class="btn btn-perigo" data-eliminar="${escapar(id)}" aria-label="Eliminar a vaga ${escapar(id)}"${podeEliminar ? "" : " disabled"}>Eliminar</button></td></tr>`;
}

/**
 * Ambiente: o tipo e os limites de cada vaga, a capacidade do conjunto, e o conjunto de vagas da
 * Fabriquinha com o Eliminar de cada uma.
 */
export function ambiente({ configuracao, conjunto }: EstadoDoAmbiente, erros: Erros): string {
  const campos = (limites: readonly CampoNumericoDoAmbiente[]) =>
    limites.map((limite) => campoNumericoDoAmbiente(configuracao, erros, limite)).join("");
  const linhas = conjunto.map(linhaDoAmbiente);
  const tabela =
    linhas.length > 0
      ? `<div class="rola"><table class="tabela"><thead><tr><th>Id</th><th>Vaga</th><th>Imagem</th><th>Estado</th><th>Alocado para</th><th>Desde</th><th class="num">CPU</th><th class="num">Memória</th><th></th></tr></thead><tbody>${linhas.join("")}</tbody></table></div>`
      : '<p class="muted">Nenhuma vaga no conjunto.</p>';
  return `<h2>Ambiente</h2><form class="form" data-ambiente novalidate><div class="grupo"><h3>Onde o trabalho roda <span class="nota">· com Host local, o sbx nunca é chamado</span></h3>${seletorDoAmbiente(erros, "tipo", "Tipo de Ambiente", TIPOS_DE_AMBIENTE, configuracao.tipo)}<div class="limites-ambiente">${campos(LIMITES_DA_VAGA)}</div><div class="destinos-de-rede">${campoDosDestinosDeRede(erros, configuracao.destinos_de_rede)}</div></div><div class="grupo"><h3>Tamanho do conjunto <span class="nota">· sem vaga, o trabalho espera e tenta de novo</span></h3><div class="limites-ambiente">${campos(LIMITES_DO_CONJUNTO)}</div></div><div class="rodape-form"><button type="submit" class="btn btn-primario">Salvar</button></div></form><div class="grupo conjunto-ambiente"><h3>Conjunto de vagas <span class="nota">· só as que a Fabriquinha criou; o Eliminar vale para a suja</span></h3>${tabela}</div>`;
}

/** A confirmação de eliminar uma vaga do conjunto. */
export const confirmacaoDeEliminar = (id: string): string =>
  `<dialog class="dialogo" data-dialogo-eliminar aria-labelledby="titulo-eliminar"><h2 id="titulo-eliminar">Eliminar a vaga ${escapar(id)}</h2><p>A vaga <strong>${escapar(id)}</strong> será removida do sbx e sai do conjunto. O próximo Espaço que precisar de um Ambiente cria outro.</p><form method="dialog" class="dialogo-botoes"><button class="btn">Cancelar</button><button type="button" class="btn btn-perigo-cheio" data-confirmar-eliminar>Eliminar vaga</button></form></dialog>`;

interface OpcoesDoProjeto {
  novo: boolean;
  erros: Erros;
  /** O Ambiente está em microvm e o projeto salvo não tem arquivo de dependências: o trabalho dele roda no host. */
  rodaNoHost?: boolean;
  /** A mensagem do servidor que não é de um campo (502 do F5, 409), no rodapé. */
  falha?: string;
  /** As personas que o seletor oferece (`GET /api/personas`). */
  personas?: readonly PersonaDaGrade[];
  /** Os modelos do pi (`GET /api/modelos`); ausentes quando a lista não pôde ser lida. */
  modelos?: readonly Modelo[];
}

/** Um campo de texto com rótulo, ajuda e o erro do caminho. */
function texto(
  erros: Erros,
  caminho: string,
  rotulo: string,
  valor: string,
  { classe = "", mono = false, extra = "", ajuda = "", botaoAoLado = "" } = {},
): string {
  const m = marca(erros, caminho);
  const ajudaHtml = ajuda && `<span class="ajuda">${ajuda}</span>`;
  const input = `<input${mono ? ' class="mono"' : ""} id="${idDe(caminho)}" name="${caminho}" value="${escapar(valor)}"${extra}${m.aria}>`;
  const controle = botaoAoLado && `<div class="campo-com-botao">${input}${botaoAoLado}</div>`;
  return `<div class="campo${classe}${m.classe}"><label for="${idDe(caminho)}">${rotulo}</label>${controle || input}${m.msg}${ajudaHtml}</div>`;
}

const remover = '<button type="button" class="x" data-remover title="Remover" aria-label="Remover">×</button>';

/** Uma lista digitada um item por linha; o erro do campo e o de cada linha (`campo[0]`) saem juntos. */
function campoDeUmPorLinha(
  erros: Erros,
  {
    campo,
    rotulo,
    linhas,
    altura,
    exemplo,
    ajuda,
  }: { campo: string; rotulo: string; linhas: readonly string[]; altura: number; exemplo: string; ajuda: string },
): string {
  const mensagensDoCampoEDasLinhas = [...erros].flatMap(([campoComErro, mensagens]) =>
    campoComErro === campo || campoComErro.startsWith(`${campo}[`) ? mensagens : [],
  );
  const marcacaoDoErro = marca(new Map([[campo, mensagensDoCampoEDasLinhas]]), campo);
  return `<div class="campo largo${marcacaoDoErro.classe}"><label for="${idDe(campo)}">${rotulo}</label><textarea id="${idDe(campo)}" name="${campo}" rows="${String(altura)}" placeholder="${exemplo}"${marcacaoDoErro.aria}>${escapar(linhas.join("\n"))}</textarea>${marcacaoDoErro.msg}<span class="ajuda">${ajuda}</span></div>`;
}

function campoDosArquivosDeDependencias(erros: Erros, caminhos: readonly string[] = []): string {
  return campoDeUmPorLinha(erros, {
    campo: "arquivos_de_dependencias",
    rotulo: "Arquivos de dependências",
    linhas: caminhos,
    altura: 2,
    exemplo: "requirements.txt",
    ajuda:
      "um caminho por linha, relativo ao repositório (<code>requirements.txt</code>, <code>package.json</code>); sem arquivo, o projeto roda no host",
  });
}

function campoDosDestinosDeRede(erros: Erros, destinos: readonly string[]): string {
  return campoDeUmPorLinha(erros, {
    campo: "destinos_de_rede",
    rotulo: "Destinos de rede",
    linhas: destinos,
    altura: 3,
    exemplo: "pypi.org:443",
    ajuda: "um <code>host:porta</code> por linha: os destinos que a vaga pode alcançar",
  });
}

/** O exemplo de cada lista de comandos e o botão que a aumenta, com o nome dela: as duas ficam lado a lado no formulário. */
const EXEMPLO_E_BOTAO_DA_LISTA = {
  instalacao: { exemplo: "npm ci", botaoDeAdicionar: "+ comando de instalação" },
  preparacao: { exemplo: "npm run build", botaoDeAdicionar: "+ comando de preparação" },
} as const;

/** Lista de comandos com adicionar e remover; os erros de cada item e da lista inteira. */
function lista(
  erros: Erros,
  campo: "preparacao" | "instalacao",
  rotulo: string,
  ajuda: string,
  itens: string[],
): string {
  const m = marca(erros, campo);
  const { exemplo, botaoDeAdicionar } = EXEMPLO_E_BOTAO_DA_LISTA[campo];
  const linhas = itens.map((valor, i) => {
    const mi = marca(erros, `${campo}[${String(i)}]`);
    return `<div class="item-lista${mi.classe}"><input class="mono" value="${escapar(valor)}" placeholder="${exemplo}" aria-label="${rotulo}: comando ${String(i + 1)}"${mi.aria}>${remover}${mi.msg}</div>`;
  });
  return `<div class="campo${m.classe}" data-lista="${campo}">${rotulo} <span class="ajuda">${ajuda}</span><div class="lista">${linhas.join("")}${m.msg}<button type="button" class="link" data-adicionar="${campo}">${botaoDeAdicionar}</button></div></div>`;
}

const temPersonaPadraoAtiva = (personas: readonly PersonaDaGrade[], etapaOuAuditor: string): boolean =>
  personas.some(({ padrao_de }) => padrao_de.includes(etapaOuAuditor));

interface LinhaDaGrade {
  etapaOuAuditor: string;
  caminho: string;
  rotulo: string;
  alocacao: Alocacao | undefined;
}

/** Uma linha por etapa com agente e uma do Auditor automático; as etapas sem agente ficam de fora. */
const linhasDaGrade = (projeto: Rascunho): LinhaDaGrade[] => [
  ...etapasDoFormulario().map(([etapa, rotulo]) => ({
    etapaOuAuditor: etapa,
    caminho: `configuracoes.${etapa}`,
    rotulo,
    alocacao: projeto.configuracoes[etapa],
  })),
  {
    etapaOuAuditor: "auditor_automatico",
    caminho: "auditor_automatico",
    rotulo: "Auditor automático",
    alocacao: projeto.auditor_automatico,
  },
];

/** Os erros das linhas sem persona escolhida e sem persona padrão ativa, que a tela marca antes de salvar. */
export const errosDasLinhasSemPersona = (projeto: Rascunho, personas: readonly PersonaDaGrade[]): Erros =>
  new Map(
    linhasDaGrade(projeto)
      .filter(
        ({ etapaOuAuditor, alocacao }) => !alocacao?.persona_id && !temPersonaPadraoAtiva(personas, etapaOuAuditor),
      )
      .map(({ caminho }) => [`${caminho}.persona_id`, ["escolha uma persona"]]),
  );

/** Uma linha da grade: o rótulo, o seletor de persona (vazio = a persona padrão), o de effort (vazio = o da persona) e o de provedor e modelo (vazio = o da persona). */
function linhaDeAlocacao(
  erros: Erros,
  { personas, modelos }: { personas: readonly PersonaDaGrade[]; modelos: readonly Modelo[] | undefined },
  { etapaOuAuditor, caminho, rotulo, alocacao }: LinhaDaGrade,
): string {
  const opcaoVazia = temPersonaPadraoAtiva(personas, etapaOuAuditor) ? "persona padrão" : "escolha uma persona";
  const caminhoDaPersona = `${caminho}.persona_id`;
  const mp = marca(erros, caminhoDaPersona);
  const opcoesDePersona = personas.map(
    (persona) =>
      `<option value="${String(persona.id)}"${persona.id === alocacao?.persona_id ? " selected" : ""}>${escapar(persona.nome)}</option>`,
  );
  const persona = `<div class="celula${mp.classe}"><select id="${idDe(caminhoDaPersona)}" name="${caminhoDaPersona}" aria-label="Persona de ${rotulo}"${alocacao?.persona_id ? "" : ' class="padrao"'}${mp.aria}><option value="">${opcaoVazia}</option>${opcoesDePersona.join("")}</select>${mp.msg}</div>`;
  const caminhoDoEffort = `${caminho}.effort`;
  const me = marca(erros, caminhoDoEffort);
  const opcoesDeEffort = EFFORTS.map(
    (e) => `<option value="${e}"${e === alocacao?.effort ? " selected" : ""}>${e}</option>`,
  );
  const effort = `<div class="celula celula-effort${me.classe}"><select id="${idDe(caminhoDoEffort)}" name="${caminhoDoEffort}" aria-label="Effort de ${rotulo}"${alocacao?.effort ? "" : ' class="padrao"'}${me.aria}><option value="">efetivo da persona</option>${opcoesDeEffort.join("")}</select>${me.msg}</div>`;
  const modelo = seletorDeModelo({
    modelos,
    escolhido: { provedor: alocacao?.modelo?.provedor ?? "", nome: alocacao?.modelo?.nome ?? "" },
    emGrade: { caminho: `${caminho}.modelo`, rotulo },
  });
  return `<label for="${idDe(caminhoDaPersona)}">${rotulo}</label>${persona}${effort}${modelo}`;
}

function alocacaoDePersonas(
  erros: Erros,
  p: Rascunho,
  escolhas: { personas: readonly PersonaDaGrade[]; modelos: readonly Modelo[] | undefined },
): string {
  const linhas = linhasDaGrade(p).map((linha) => linhaDeAlocacao(erros, escolhas, linha));
  return `<div class="grupo"><h3>Persona, effort e modelo por etapa <span class="nota">· a persona traz o modelo e o effort; o effort e o modelo da etapa, se escolhidos, valem no lugar dos dela; o ticket pode sobrescrever</span></h3><div class="modelos-grade"><span class="modelos-cab" aria-hidden="true">Etapa</span><span class="modelos-cab" aria-hidden="true">Persona</span><span class="modelos-cab" aria-hidden="true">Effort</span><span class="modelos-cab" aria-hidden="true">Provedor</span><span class="modelos-cab" aria-hidden="true">Modelo</span>${linhas.join("")}</div></div>`;
}

const plural = (n: number, um: string, varios: string): string => `${String(n)} ${n === 1 ? um : varios}`;

/** O botão ao lado da raiz Git que abre o navegador de pastas. */
const BOTAO_ESCOLHER_PASTA = '<button type="button" class="btn" data-abrir-pastas>Escolher pasta…</button>';

/** Projeto (F7 §4.4) nos três grupos, com o rodapé que diz o que é conferido ao salvar e quantos campos têm erro. */
export function formularioDeProjeto(
  p: Rascunho,
  { novo, erros, rodaNoHost, falha, personas = [], modelos }: OpcoesDoProjeto,
): string {
  const titulo = novo
    ? "Novo projeto"
    : `${escapar(p.nome)}<button type="button" class="btn btn-perigo remover-projeto" data-remover-projeto aria-label="Remover o projeto ${escapar(p.nome)}">Remover</button>`;
  const nome = novo
    ? texto(erros, "nome", "Nome", p.nome, {
        extra: ' placeholder="loja-api"',
        ajuda: "letras minúsculas, números e hífen; não muda depois",
      })
    : texto(erros, "nome", "Nome", p.nome, { extra: " readonly" });
  const hospedagem = p.hospedagem ? HOSPEDAGEM[p.hospedagem] : "deduzida do remoto ao salvar";
  const contagem =
    erros.size > 0
      ? '<span class="msg-erro">' + plural(erros.size, "campo com erro", "campos com erro") + "</span>"
      : "";
  const rodape =
    (falha ? `<span class="msg-erro falha" role="alert">${escapar(falha)}</span>` : "") +
    `<span class="ajuda">Ao salvar, a Fabriquinha confere o repositório, a branch, o remoto.</span>${contagem}`;
  const avisoDoHost = rodaNoHost
    ? '<p class="msg-erro" role="status" data-aviso-host>O Ambiente está em microvm, mas este projeto não tem arquivo de dependências: o trabalho dele roda no host.</p>'
    : "";
  const sdlc = novo
    ? ""
    : `<p class="link-sdlc"><a class="link" href="/projects/${encodeURIComponent(p.nome)}/sdlc">Configuração SDLC do projeto</a></p>`;
  return `<h2>${titulo}</h2>${sdlc}<form class="form" data-projeto novalidate>
<div class="grupo"><h3>Repositório</h3><div class="grade">${nome}${texto(erros, "branch_base", "Branch base", p.branch_base, { mono: true })}${texto(erros, "raiz_git", "Caminho do repositório", p.raiz_git, { classe: " largo", mono: true, extra: ' placeholder="/home/…/meu-projeto"', botaoAoLado: BOTAO_ESCOLHER_PASTA, ajuda: "caminho absoluto; o repositório precisa ter o remoto <code>origin</code>" })}<div class="campo"><label for="campo-hospedagem">Hospedagem</label><input id="campo-hospedagem" value="${hospedagem}" readonly></div>${seletorDoAmbiente(erros, "harness", "Harness", HARNESSES, p.harness)}</div></div>
<div class="grupo"><h3>Ambiente</h3>${avisoDoHost}<div class="grade">${campoDosArquivosDeDependencias(erros, p.arquivos_de_dependencias)}</div></div>
<div class="grupo"><h3>Instalação</h3><div class="grade">${lista(erros, "instalacao", "Instalação das dependências", "opcional; roda uma vez por conjunto de dependências", p.instalacao)}</div></div>
<div class="grupo"><h3>Preparação</h3><div class="grade">${lista(erros, "preparacao", "Preparação da worktree", "opcional; roda ao criar a worktree", p.preparacao)}</div></div>
${alocacaoDePersonas(erros, p, { personas, modelos })}
<div class="rodape-form">${rodape}<button type="button" class="btn" data-cancelar>Cancelar</button><button type="submit" class="btn btn-primario">${novo ? "Cadastrar projeto" : "Salvar projeto"}</button></div></form>`;
}

/** A confirmação de remover o projeto, que não tem volta: o nome e o que sai junto. */
export const confirmacaoDeRemover = (nome: string): string =>
  `<dialog class="dialogo" data-dialogo-remover aria-labelledby="titulo-remover"><h2 id="titulo-remover">Remover o projeto ${escapar(nome)}</h2><p>O projeto <strong>${escapar(nome)}</strong> será apagado com as demandas, em qualquer estado, e os tickets, as sessões, as evidências, as decisões e o custo delas. Saem do disco as worktrees e as pastas de execução; o repositório original não é tocado. Não dá para desfazer.</p><form method="dialog" class="dialogo-botoes"><button class="btn">Cancelar</button><button type="button" class="btn btn-perigo-cheio" data-confirmar-remover>Remover projeto</button></form></dialog>`;

/** A caixa do navegador de pastas, vazia: o conteúdo de cada pasta entra em `[data-conteudo-pastas]`. */
export const dialogoDePastas = (): string =>
  `<dialog class="dialogo dialogo-pastas" data-dialogo-pastas aria-labelledby="titulo-pastas"><h2 id="titulo-pastas">Escolher a pasta do repositório</h2><div data-conteudo-pastas></div><p class="msg-erro" role="alert" data-erro-pastas hidden></p><form method="dialog" class="dialogo-botoes"><button class="btn">Cancelar</button><button type="button" class="btn btn-primario" data-escolher-pasta>Escolher esta pasta</button></form></dialog>`;

/** O conteúdo da caixa para uma pasta: o caminho atual, a pasta pai, as subpastas (com a marca de Git) e o aviso de inacessível. */
export function conteudoDasPastas({ caminho, pai, acessivel, pastas }: ListaDePastas): string {
  const paiHtml =
    pai === null ? "" : `<button type="button" class="btn" data-pasta="${escapar(pai)}">↑ Pasta pai</button>`;
  const itens = pastas.map(
    (p) =>
      `<li><button type="button" class="pasta" data-pasta="${escapar(p.caminho)}">${escapar(p.nome)}${p.repositorioGit ? '<span class="pill pill-ok">git</span>' : ""}${p.acessivel ? "" : '<span class="pill pill-neutro">inacessível</span>'}</button></li>`,
  );
  let subpastas = `<ul class="lista-pastas">${itens.join("")}</ul>`;
  if (!acessivel) subpastas = '<p class="msg-erro" role="alert">Pasta inacessível: sem permissão de leitura.</p>';
  else if (itens.length === 0) subpastas = '<p class="muted">Nenhuma subpasta.</p>';
  return `<div class="caminho-atual"><code class="mono" data-caminho-atual>${escapar(caminho)}</code>${paiHtml}</div>${subpastas}`;
}

/** A página: o cabeçalho, o menu e o painel do item escolhido. */
export const pagina = (menuHtml: string, painel: string): string =>
  `<div class="cabeca-pagina"><h1>Configuração</h1></div><div class="config">${menuHtml}<section class="painel-config superficie">${painel}</section></div>`;

/** O projeto do endereço que não está cadastrado. */
export const projetoInexistente = (nome: string): string =>
  `<h2>Projeto não encontrado</h2><p class="muted">O projeto ${escapar(nome)} não está cadastrado. <a class="link" href="/config?novo">Cadastrar um projeto</a></p>`;
