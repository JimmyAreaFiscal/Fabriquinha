/**
 * Os artefatos da demanda como a página os abre: cada evidência vira um botão que guarda no `<template>` ao lado os
 * anexos e os dados para a janela, e, quando tem HTML anexado, o endereço dele para a visão Documento. Funções puras que
 * devolvem HTML; o texto que vem do servidor passa por `escapar`.
 */
import type { PaginaDaDemanda } from "../../../system/api/contrato/demanda.ts";
import type { ListaDeEntradasDaMemoria, NovoFeedbackDaPersona } from "../../../system/api/contrato/personas.ts";
import { diaMes, escapar, plural } from "../../apresentacao/render.ts";
import { type ArtefatoMedido, anexoDoLink, enderecoDoVisualizador } from "../visualizador/visualizador.ts";
import { despachoDaEvidencia } from "./evidencias/despacho.ts";

export type Pagina = PaginaDaDemanda;
export type Evidencia = Pagina["evidencias"][number];
type Anexo = Evidencia["anexos"][number];

export interface CriterioDeAceite {
  id: string;
  dado: string;
  quando: string;
  entao: string;
}

/** O tipo da evidência como a página o mostra; o que não está aqui sai com a chave legível. */
const TIPO_DA_EVIDENCIA: Record<string, string> = {
  comportamento: "Comportamento",
  pr_aberto: "PR aberto",
  revisao_integral: "Revisão integral",
  plano: "Plano",
  execucao_testes: "Testes",
  matriz_fitness: "Fitness",
  relatorio_sonar: "SonarQube",
  arquivos_alterados: "Arquivos alterados",
  explicacao_fitness: "Explicação das fitness",
  comprovacao_criterios: "Comprovação dos critérios",
  criterios_aceite: "Critérios de aceite",
  desenho_solucao: "Desenho da solução",
  relatorio_impactos_arquitetura: "Impactos na arquitetura",
  prototipo: "Protótipo",
  relatorio_complexidade: "Complexidade",
  mensagem_pr: "Mensagem do PR",
  aula_codigo: "Aula do código",
  video_demonstracao: "Vídeo de demonstração",
  relatorio_produtividade: "Produtividade",
  testes_estresse: "Testes de estresse",
  analise_seguranca: "Análise de segurança",
  arvore_prs_criterios_custos: "Árvore de PRs, critérios e custos",
  demonstracao_limpeza: "Demonstração da limpeza",
};

/** O tipo da evidência como as páginas o mostram: "Aula do código". */
export const tipoDaEvidencia = (tipo: string): string => TIPO_DA_EVIDENCIA[tipo] ?? tipo.replaceAll("_", " ");

const IMPACTO: Record<string, readonly [rotulo: string, tom: TomDaLeitura]> = {
  baixo: ["baixo", "ok"],
  medio: ["médio", "neutro"],
  alto: ["alto", "falha"],
};

type TomDaLeitura = "ok" | "falha" | "neutro";

/** O que a evidência diz em poucas palavras ("3 de 3", "0 issues") e se é bom ou ruim; vazio quando não há o que resumir. */
interface LeituraDaEvidencia {
  texto: string;
  tom: TomDaLeitura;
}

const SEM_LEITURA: LeituraDaEvidencia = { texto: "", tom: "neutro" };

const listaDoCampo = (dadosDaEvidencia: unknown, campo: string): unknown[] | undefined => {
  const valorDoCampo = (dadosDaEvidencia as Record<string, unknown> | null)?.[campo];
  return Array.isArray(valorDoCampo) ? valorDoCampo : undefined;
};

const contagemDeAprovados = (itens: unknown[], aprovado: (itemDaLista: Record<string, unknown>) => boolean) => {
  const aprovados = itens.filter((itemDaLista) => aprovado(itemDaLista as Record<string, unknown>)).length;
  return {
    texto: `${String(aprovados)} de ${String(itens.length)}`,
    tom: aprovados === itens.length ? ("ok" as const) : ("falha" as const),
  };
};

/** Os tipos que a Fabriquinha resume: o resultado deles, pelo formato dos dados; fora dele, sem leitura. */
const LEITURAS_POR_TIPO: Record<string, (dadosDaEvidencia: unknown) => LeituraDaEvidencia | undefined> = {
  comprovacao_criterios: (dadosDaEvidencia) => {
    const criterios = listaDoCampo(dadosDaEvidencia, "criterios");
    return criterios && contagemDeAprovados(criterios, (criterio) => criterio.atendido === true);
  },
  matriz_fitness: (dadosDaEvidencia) => {
    const linhas = listaDoCampo(dadosDaEvidencia, "linhas");
    return linhas && contagemDeAprovados(linhas, (linhaDaMatriz) => linhaDaMatriz.codigoSaida === 0);
  },
  execucao_testes: (dadosDaEvidencia) => {
    const comandos = listaDoCampo(dadosDaEvidencia, "comandos");
    if (!comandos) return undefined;
    const falhas = comandos.filter((comando) => (comando as { codigoSaida: unknown }).codigoSaida !== 0).length;
    return falhas === 0
      ? { texto: "passaram", tom: "ok" }
      : { texto: plural(falhas, "falhou", "falharam"), tom: "falha" };
  },
  relatorio_sonar: (dadosDaEvidencia) => {
    const issues = listaDoCampo(dadosDaEvidencia, "issues");
    return issues && { texto: plural(issues.length, "issue", "issues"), tom: issues.length === 0 ? "ok" : "falha" };
  },
  arquivos_alterados: (dadosDaEvidencia) => {
    const arquivos = listaDoCampo(dadosDaEvidencia, "arquivos") as
      { adicionadas: number | null; removidas: number | null }[] | undefined;
    if (!arquivos) return undefined;
    const soma = (campo: "adicionadas" | "removidas") =>
      arquivos.reduce((total, arquivoAlterado) => total + (arquivoAlterado[campo] ?? 0), 0);
    return {
      texto: `${String(arquivos.length)} · +${String(soma("adicionadas"))} −${String(soma("removidas"))}`,
      tom: "neutro",
    };
  },
  criterios_aceite: (dadosDaEvidencia) => {
    const criterios = listaDoCampo(dadosDaEvidencia, "criterios");
    return criterios && { texto: String(criterios.length), tom: "neutro" };
  },
  plano: (dadosDaEvidencia) => {
    const rodadas = listaDoCampo(dadosDaEvidencia, "rodadas");
    return rodadas && { texto: plural(rodadas.length, "rodada", "rodadas"), tom: "neutro" };
  },
  desenho_solucao: (dadosDaEvidencia) => {
    const arquivos = listaDoCampo(dadosDaEvidencia, "arquivosPrevistos");
    return arquivos && { texto: plural(arquivos.length, "arquivo", "arquivos"), tom: "neutro" };
  },
  relatorio_impactos_arquitetura: (dadosDaEvidencia) => {
    const impacto = IMPACTO[String((dadosDaEvidencia as { impacto?: unknown } | null)?.impacto)];
    return impacto && { texto: impacto[0], tom: impacto[1] };
  },
  pr_aberto: (dadosDaEvidencia) => {
    const id = (dadosDaEvidencia as { id?: unknown } | null)?.id;
    return typeof id === "string" ? { texto: `PR #${id}`, tom: "neutro" } : undefined;
  },
};

export const leituraDaEvidencia = ({
  tipo,
  dados: dadosDaEvidencia,
}: Pick<Evidencia, "tipo" | "dados">): LeituraDaEvidencia => LEITURAS_POR_TIPO[tipo]?.(dadosDaEvidencia) ?? SEM_LEITURA;

export const atributoDoArtefato = (artefato: ArtefatoMedido): string =>
  `data-artefato="${escapar(JSON.stringify(artefato))}"`;

/** Qual artefato a evidência é, para medir a abertura: o tipo dela, o dono, a classe e o SHA-256 do anexo (se houver). */
function artefatoDaEvidencia(evidencia: Evidencia, classe: ArtefatoMedido["classe"], link?: string): ArtefatoMedido {
  const anexo = link === undefined ? undefined : anexoDoLink(link)?.anexo;
  return {
    tipoDeArtefato: evidencia.tipo,
    ...(evidencia.ticket !== undefined && { ticket: evidencia.ticket }),
    ...(evidencia.rodada !== undefined && { rodada: evidencia.rodada }),
    ...(anexo !== undefined && { anexo }),
    classe,
  };
}

/** `R4` de `I-340.R4`: dentro da página da demanda, o endereço curto da rodada basta. */
export const refCurta = (ref: string): string => ref.slice(ref.lastIndexOf(".") + 1);

/** `16 KB`: o tamanho do anexo na linha de origem da janela. @testes as três unidades, sem montar um anexo de cada tamanho */
export function tamanhoDoArquivo(bytes: number): string {
  if (bytes < 1024) return `${String(bytes)} B`;
  if (bytes < 1024 * 1024) return `${String(Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} MB`;
}

/** A rodada da evidência: a dela, ou a do ticket que a gerou; a evidência da demanda e dos tickets globais não tem. */
const rodadaDaEvidencia = (evidencia: Evidencia, paginaDaDemanda: Pick<Pagina, "tickets">): string | undefined =>
  evidencia.rodada ??
  paginaDaDemanda.tickets.find((ticketDaDemanda) => ticketDaDemanda.ref === evidencia.ticket)?.rodada;

export type FeedbackDaDemanda = ListaDeEntradasDaMemoria[number];
type TipoDeArtefato = NovoFeedbackDaPersona["artefato_tipo"];

/**
 * O contexto que os artefatos precisam para abrir: os critérios da demanda (o plano e a comprovação os citam) e os
 * feedbacks já dados nela, que cada artefato mostra junto do botão Feedback.
 */
export interface ContextoDasEvidencias {
  criterios: readonly CriterioDeAceite[];
  rodadaDe: (evidencia: Evidencia) => string | undefined;
  feedbacks: readonly FeedbackDaDemanda[];
}

export const contextoDasEvidencias = (
  paginaDaDemanda: Pagina,
  feedbacks: readonly FeedbackDaDemanda[] = [],
): ContextoDasEvidencias => ({
  criterios: criteriosDaDemanda(paginaDaDemanda),
  rodadaDe: (evidencia) => rodadaDaEvidencia(evidencia, paginaDaDemanda),
  feedbacks,
});

/** O `id` da âncora do artefato na página da demanda; a página da persona linka para ela com o tipo e o id da entrada. @testes o link da página da persona (I-349.T6) a consome */
export const ancoraDoArtefato = (tipo: TipoDeArtefato, id: string): string =>
  `artefato-${tipo}-${id.replaceAll(/[^\w-]/g, "-")}`;

const idDaEvidenciaNoFeedback = (evidencia: Evidencia): string => `${evidencia.tipo}@${evidencia.em}`;

function formularioDoFeedback(campo: string, texto: string, acao: "enviar" | "salvar"): string {
  return `<div class="dm-feedback-form" hidden><label for="${campo}">Feedback à persona</label><textarea id="${campo}" rows="3" aria-describedby="${campo}-erro">${escapar(texto)}</textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes"><button type="button" class="btn btn-pequeno btn-primario" data-feedback="${acao}" data-campo="${campo}">${acao === "enviar" ? "Enviar" : "Salvar"}</button><button type="button" class="btn btn-pequeno" data-feedback="cancelar">Cancelar</button></div></div>`;
}

/** O feedback pendente edita e apaga; o incorporado por um reprocessamento só se lê, e a edição passa a ser no arquivo da memória. */
function entradaDoFeedback(entrada: FeedbackDaDemanda): string {
  const texto = `<p class="dm-texto dm-feedback-texto">${escapar(entrada.texto)}</p>`;
  if (entrada.reprocessamento_id !== undefined)
    return `<div class="dm-feedback-entrada" data-entrada="${String(entrada.id)}"><span class="pill pill-ok">Incorporado</span>${texto}<p class="muted">Já entrou na memória da persona: para mudar, edite o arquivo da memória na <a class="link" href="/personas/${String(entrada.persona_id)}">página da persona</a>.</p></div>`;
  return `<div class="dm-feedback-entrada" data-entrada="${String(entrada.id)}"><span class="pill pill-neutro">Pendente</span>${texto}<div class="dm-botoes"><button type="button" class="btn btn-pequeno" data-feedback="editar">Editar</button><button type="button" class="btn btn-pequeno btn-perigo" data-feedback="apagar">Apagar</button></div>${formularioDoFeedback(`feedback-${String(entrada.id)}`, entrada.texto, "salvar")}</div>`;
}

/**
 * O botão Feedback do artefato, com o formulário de texto livre e os feedbacks já dados a ele; leva a âncora do artefato.
 * Sem persona autora (anterior à atribuição por persona), não há a quem dirigir o feedback: nada.
 */
export function feedbackDoArtefato(
  tipo: TipoDeArtefato,
  id: string,
  persona: Evidencia["persona"],
  contexto: ContextoDasEvidencias,
): string {
  if (persona === null) return "";
  const ancora = ancoraDoArtefato(tipo, id);
  const entradas = contexto.feedbacks
    .filter((entrada) => entrada.artefato_tipo === tipo && entrada.artefato_id === id)
    .map(entradaDoFeedback);
  return `<div class="dm-feedback" id="${ancora}" data-artefato-tipo="${tipo}" data-artefato-id="${escapar(id)}"><button type="button" class="btn btn-pequeno" data-feedback="abrir">Feedback</button>${formularioDoFeedback(`feedback-novo-${ancora}`, "", "enviar")}${entradas.join("")}</div>`;
}

/** A evidência `tipo` da própria demanda (sem rodada nem ticket), a última submetida. */
export const evidenciaDaDemanda = (paginaDaDemanda: Pick<Pagina, "evidencias">, tipo: string): Evidencia | undefined =>
  paginaDaDemanda.evidencias.findLast(
    (evidencia) => evidencia.tipo === tipo && evidencia.rodada === undefined && evidencia.ticket === undefined,
  );

export const criteriosDaDemanda = (paginaDaDemanda: Pick<Pagina, "evidencias">): CriterioDeAceite[] =>
  (evidenciaDaDemanda(paginaDaDemanda, "criterios_aceite")?.dados as { criterios?: CriterioDeAceite[] } | undefined)
    ?.criterios ?? [];

/** De cada tipo, a última evidência, na ordem em que o tipo apareceu: a revisão reprovada antes não está em julgamento. */
export const ultimaDeCadaTipo = (evidencias: readonly Evidencia[]): Evidencia[] => [
  ...new Map(evidencias.map((evidencia) => [evidencia.tipo, evidencia])).values(),
];

const ICONE_DO_ARQUIVO =
  '<svg class="dm-icone-do-artefato" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>';

/** O que o link da imagem leva para abrir na janela: o nome, a origem e o artefato medido. */
const atributosDaImagem = (evidencia: Evidencia, anexo: Anexo, rodada: string | undefined): string =>
  `href="${escapar(anexo.link)}" target="_blank" rel="noopener" data-imagem="${escapar(anexo.nome)}" data-origem="${escapar(origemDaEvidencia(evidencia, rodada, anexo))}" ${atributoDoArtefato(artefatoDaEvidencia(evidencia, "imagem", anexo.link))}`;

/**
 * O anexo na lista da janela: a imagem em miniatura, que abre na própria janela, o vídeo e o texto no visualizador, que
 * mede o fim, e os demais crus.
 */
function itemDoAnexo(evidencia: Evidencia, anexo: Anexo, rodada: string | undefined): string {
  const nome = escapar(anexo.nome);
  if (anexo.classe === "imagem")
    return `<li class="dm-anexo-imagem"><a class="dm-miniatura" ${atributosDaImagem(evidencia, anexo, rodada)}><img src="${escapar(anexo.link)}" alt="" loading="lazy" /><span>${nome}</span></a></li>`;
  if (anexo.classe !== "video" && anexo.classe !== "texto")
    return `<li><a class="link" href="${escapar(anexo.link)}" target="_blank" rel="noopener">${nome}</a></li>`;
  const artefato = artefatoDaEvidencia(evidencia, anexo.classe, anexo.link);
  return `<li><a class="link" href="${escapar(enderecoDoVisualizador(artefato, anexo.nome, anexo.link))}" target="_blank" rel="noopener" ${atributoDoArtefato(artefato)}>${nome}</a></li>`;
}

/** O que a visão Dados mostra: os anexos acima e a visualização própria do tipo abaixo. */
function conteudoDosDados(evidencia: Evidencia, contexto: ContextoDasEvidencias): string {
  const anexos = evidencia.anexos.map((anexo) => itemDoAnexo(evidencia, anexo, contexto.rodadaDe(evidencia)));
  const visualizacao = despachoDaEvidencia(evidencia.tipo, evidencia.dados, evidencia.no_formato, {
    criterios: contexto.criterios,
  });
  return `${anexos.length > 0 ? `<ul class="dm-anexos">${anexos.join("")}</ul>` : ""}<div class="dm-dados">${visualizacao}</div>`;
}

/** A linha de origem da janela: de onde a evidência veio, o ticket que a gerou e o dia. */
function origemDaEvidencia(evidencia: Evidencia, rodada: string | undefined, arquivo?: Anexo): string {
  return [
    rodada === undefined ? "Da demanda" : `Da rodada ${refCurta(rodada)}`,
    ...(evidencia.ticket === undefined ? [] : [evidencia.ticket]),
    ...(arquivo === undefined ? [] : [arquivo.nome, tamanhoDoArquivo(arquivo.bytes)]),
    diaMes(evidencia.em),
  ].join(" · ");
}

/**
 * O botão que abre a evidência na janela. Leva o nome e a origem, o artefato medido da visão Dados e, com HTML anexado,
 * o endereço, a origem e o artefato da visão Documento, que é a que abre primeiro. O `data-evidencia` identifica a
 * evidência pelo nome e pelo dono.
 */
export function abridorDaEvidencia(
  evidencia: Evidencia,
  contexto: ContextoDasEvidencias,
  classe: string,
  conteudo: string,
): string {
  const nome = tipoDaEvidencia(evidencia.tipo);
  const rodada = contexto.rodadaDe(evidencia);
  const html = evidencia.anexos.find((anexo) => anexo.classe === "html");
  const documento =
    html === undefined
      ? ""
      : ` data-html="${escapar(html.link)}" data-origem-documento="${escapar(origemDaEvidencia(evidencia, rodada, html))}" data-artefato-html="${escapar(JSON.stringify(artefatoDaEvidencia(evidencia, "html", html.link)))}"`;
  return `<button type="button" class="${classe}" data-evidencia="${escapar(`${nome} · ${evidencia.ticket ?? evidencia.rodada ?? "demanda"}`)}" data-titulo="${escapar(nome)}" data-origem="${escapar(origemDaEvidencia(evidencia, rodada))}" ${atributoDoArtefato(artefatoDaEvidencia(evidencia, "dados"))}${documento}>${conteudo}</button><template>${conteudoDosDados(evidencia, contexto)}</template>`;
}

/** O texto curto ao lado do nome do artefato: HTML, quando ele abre como documento, ou a leitura dos dados. */
const detalheDoArtefato = (evidencia: Evidencia): string =>
  evidencia.anexos.some((anexo) => anexo.classe === "html") ? "HTML" : leituraDaEvidencia(evidencia).texto;

/**
 * As evidências em chips, junto de quem as gerou: o nome e a leitura, e, ao lado, um chip por imagem anexada, que é o
 * que o Auditor quer ver. Cada chip e link que abre um artefato leva `data-artefato`, que a página usa para gravar a
 * abertura.
 */
export function chipsDasEvidencias(evidencias: readonly Evidencia[], contexto: ContextoDasEvidencias): string {
  const chips = evidencias.flatMap((evidencia) => {
    const detalhe = detalheDoArtefato(evidencia);
    return [
      abridorDaEvidencia(
        evidencia,
        contexto,
        `dm-chip dm-chip-${leituraDaEvidencia(evidencia).tom}`,
        `${escapar(tipoDaEvidencia(evidencia.tipo))}${detalhe === "" ? "" : ` <span class="dm-chip-detalhe">${escapar(detalhe)}</span>`}`,
      ),
      ...evidencia.anexos
        .filter((anexo) => anexo.classe === "imagem")
        .map(
          (anexo) =>
            `<a class="dm-chip" ${atributosDaImagem(evidencia, anexo, contexto.rodadaDe(evidencia))}>${escapar(anexo.nome)}</a>`,
        ),
      feedbackDoArtefato("evidencia", idDaEvidenciaNoFeedback(evidencia), evidencia.persona, contexto),
    ];
  });
  return chips.length > 0 ? `<div class="dm-chips">${chips.join("")}</div>` : "";
}

const itemDaListaDeArtefatos = (evidencia: Evidencia, contexto: ContextoDasEvidencias): string =>
  `<li>${abridorDaEvidencia(evidencia, contexto, "dm-chip dm-artefato", `${ICONE_DO_ARQUIVO}<span class="dm-artefato-nome">${escapar(tipoDaEvidencia(evidencia.tipo))}</span><span class="dm-artefato-detalhe">${escapar(detalheDoArtefato(evidencia))}</span>`)}</li>`;

/**
 * Os artefatos na coluna da direita, em dois grupos: os da demanda (dela e dos tickets fora das rodadas) e os da última
 * rodada. De cada tipo, o último.
 */
export function listaDeArtefatos(paginaDaDemanda: Pagina): string {
  const contexto = contextoDasEvidencias(paginaDaDemanda);
  const ultimaRodada = paginaDaDemanda.rodadas.at(-1)?.ref;
  const grupos: [titulo: string, evidencias: Evidencia[]][] = [
    ["Da demanda", paginaDaDemanda.evidencias.filter((evidencia) => contexto.rodadaDe(evidencia) === undefined)],
    ...(ultimaRodada === undefined
      ? []
      : [
          [
            `Da rodada ${refCurta(ultimaRodada)}`,
            paginaDaDemanda.evidencias.filter((evidencia) => contexto.rodadaDe(evidencia) === ultimaRodada),
          ] as [string, Evidencia[]],
        ]),
  ];
  const html = grupos
    .filter(([, evidencias]) => evidencias.length > 0)
    .map(
      ([titulo, evidencias]) =>
        `<div class="dm-grupo-de-artefatos"><h3>${escapar(titulo)}</h3><ul>${ultimaDeCadaTipo(evidencias)
          .map((evidencia) => itemDaListaDeArtefatos(evidencia, contexto))
          .join("")}</ul></div>`,
    );
  return html.length === 0
    ? ""
    : `<section class="dm-lateral-secao dm-artefatos" aria-labelledby="titulo-artefatos"><h2 id="titulo-artefatos">Artefatos</h2>${html.join("")}</section>`;
}
