/**
 * Os artefatos da demanda como a página os abre: cada evidência vira um botão que guarda no `<template>` ao lado os
 * anexos e os dados para a janela, e, quando tem HTML anexado, o endereço dele para a visão Documento. Funções puras que
 * devolvem HTML; o texto que vem do servidor passa por `escapar`.
 */
import type { PaginaDaDemanda } from "../../../system/api/contrato/demanda.ts";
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
};

const tipoDaEvidencia = (tipo: string): string => TIPO_DA_EVIDENCIA[tipo] ?? tipo.replaceAll("_", " ");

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

const listaDoCampo = (dados: unknown, campo: string): unknown[] | undefined => {
  const valor = (dados as Record<string, unknown> | null)?.[campo];
  return Array.isArray(valor) ? valor : undefined;
};

const contagemDeAprovados = (itens: unknown[], aprovado: (item: Record<string, unknown>) => boolean) => {
  const aprovados = itens.filter((item) => aprovado(item as Record<string, unknown>)).length;
  return {
    texto: `${String(aprovados)} de ${String(itens.length)}`,
    tom: aprovados === itens.length ? ("ok" as const) : ("falha" as const),
  };
};

/** Os tipos que a Fabriquinha resume: o resultado deles, pelo formato dos dados; fora dele, sem leitura. */
const LEITURAS_POR_TIPO: Record<string, (dados: unknown) => LeituraDaEvidencia | undefined> = {
  comprovacao_criterios: (dados) => {
    const criterios = listaDoCampo(dados, "criterios");
    return criterios && contagemDeAprovados(criterios, (c) => c.atendido === true);
  },
  matriz_fitness: (dados) => {
    const linhas = listaDoCampo(dados, "linhas");
    return linhas && contagemDeAprovados(linhas, (l) => l.codigoSaida === 0);
  },
  execucao_testes: (dados) => {
    const comandos = listaDoCampo(dados, "comandos");
    if (!comandos) return undefined;
    const falhas = comandos.filter((c) => (c as { codigoSaida: unknown }).codigoSaida !== 0).length;
    return falhas === 0
      ? { texto: "passaram", tom: "ok" }
      : { texto: plural(falhas, "falhou", "falharam"), tom: "falha" };
  },
  relatorio_sonar: (dados) => {
    const issues = listaDoCampo(dados, "issues");
    return issues && { texto: plural(issues.length, "issue", "issues"), tom: issues.length === 0 ? "ok" : "falha" };
  },
  arquivos_alterados: (dados) => {
    const arquivos = listaDoCampo(dados, "arquivos") as
      { adicionadas: number | null; removidas: number | null }[] | undefined;
    if (!arquivos) return undefined;
    const soma = (campo: "adicionadas" | "removidas") => arquivos.reduce((total, a) => total + (a[campo] ?? 0), 0);
    return {
      texto: `${String(arquivos.length)} · +${String(soma("adicionadas"))} −${String(soma("removidas"))}`,
      tom: "neutro",
    };
  },
  criterios_aceite: (dados) => {
    const criterios = listaDoCampo(dados, "criterios");
    return criterios && { texto: String(criterios.length), tom: "neutro" };
  },
  plano: (dados) => {
    const rodadas = listaDoCampo(dados, "rodadas");
    return rodadas && { texto: plural(rodadas.length, "rodada", "rodadas"), tom: "neutro" };
  },
  desenho_solucao: (dados) => {
    const arquivos = listaDoCampo(dados, "arquivosPrevistos");
    return arquivos && { texto: plural(arquivos.length, "arquivo", "arquivos"), tom: "neutro" };
  },
  relatorio_impactos_arquitetura: (dados) => {
    const impacto = IMPACTO[String((dados as { impacto?: unknown } | null)?.impacto)];
    return impacto && { texto: impacto[0], tom: impacto[1] };
  },
  pr_aberto: (dados) => {
    const id = (dados as { id?: unknown } | null)?.id;
    return typeof id === "string" ? { texto: `PR #${id}`, tom: "neutro" } : undefined;
  },
};

export const leituraDaEvidencia = ({ tipo, dados }: Pick<Evidencia, "tipo" | "dados">): LeituraDaEvidencia =>
  LEITURAS_POR_TIPO[tipo]?.(dados) ?? SEM_LEITURA;

export const atributoDoArtefato = (artefato: ArtefatoMedido): string =>
  `data-artefato="${escapar(JSON.stringify(artefato))}"`;

/** Qual artefato a evidência é, para medir a abertura: o tipo dela, o dono, a classe e o SHA-256 do anexo (se houver). */
function artefatoDaEvidencia(e: Evidencia, classe: ArtefatoMedido["classe"], link?: string): ArtefatoMedido {
  const anexo = link === undefined ? undefined : anexoDoLink(link)?.anexo;
  return {
    tipoDeArtefato: e.tipo,
    ...(e.ticket !== undefined && { ticket: e.ticket }),
    ...(e.rodada !== undefined && { rodada: e.rodada }),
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
const rodadaDaEvidencia = (e: Evidencia, p: Pick<Pagina, "tickets">): string | undefined =>
  e.rodada ?? p.tickets.find((t) => t.ref === e.ticket)?.rodada;

/** O contexto que as evidências precisam para abrir: os critérios da demanda (o plano e a comprovação os citam). */
export interface ContextoDasEvidencias {
  criterios: readonly CriterioDeAceite[];
  rodadaDe: (e: Evidencia) => string | undefined;
}

export const contextoDasEvidencias = (p: Pagina): ContextoDasEvidencias => ({
  criterios: criteriosDaDemanda(p),
  rodadaDe: (e) => rodadaDaEvidencia(e, p),
});

/** A evidência `tipo` da própria demanda (sem rodada nem ticket), a última submetida. */
export const evidenciaDaDemanda = (p: Pick<Pagina, "evidencias">, tipo: string): Evidencia | undefined =>
  p.evidencias.findLast((e) => e.tipo === tipo && e.rodada === undefined && e.ticket === undefined);

export const criteriosDaDemanda = (p: Pick<Pagina, "evidencias">): CriterioDeAceite[] =>
  (evidenciaDaDemanda(p, "criterios_aceite")?.dados as { criterios?: CriterioDeAceite[] } | undefined)?.criterios ?? [];

/** De cada tipo, a última evidência, na ordem em que o tipo apareceu: a revisão reprovada antes não está em julgamento. */
export const ultimaDeCadaTipo = (evidencias: readonly Evidencia[]): Evidencia[] => [
  ...new Map(evidencias.map((e) => [e.tipo, e])).values(),
];

const ICONE_DO_ARQUIVO =
  '<svg class="dm-icone-do-artefato" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>';

/** O que o link da imagem leva para abrir na janela: o nome, a origem e o artefato medido. */
const atributosDaImagem = (e: Evidencia, a: Anexo, rodada: string | undefined): string =>
  `href="${escapar(a.link)}" target="_blank" rel="noopener" data-imagem="${escapar(a.nome)}" data-origem="${escapar(origemDaEvidencia(e, rodada, a))}" ${atributoDoArtefato(artefatoDaEvidencia(e, "imagem", a.link))}`;

/**
 * O anexo na lista da janela: a imagem em miniatura, que abre na própria janela, o vídeo e o texto no visualizador, que
 * mede o fim, e os demais crus.
 */
function itemDoAnexo(e: Evidencia, a: Anexo, rodada: string | undefined): string {
  const nome = escapar(a.nome);
  if (a.classe === "imagem")
    return `<li class="dm-anexo-imagem"><a class="dm-miniatura" ${atributosDaImagem(e, a, rodada)}><img src="${escapar(a.link)}" alt="" loading="lazy" /><span>${nome}</span></a></li>`;
  if (a.classe !== "video" && a.classe !== "texto")
    return `<li><a class="link" href="${escapar(a.link)}" target="_blank" rel="noopener">${nome}</a></li>`;
  const artefato = artefatoDaEvidencia(e, a.classe, a.link);
  return `<li><a class="link" href="${escapar(enderecoDoVisualizador(artefato, a.nome, a.link))}" target="_blank" rel="noopener" ${atributoDoArtefato(artefato)}>${nome}</a></li>`;
}

/** O que a visão Dados mostra: os anexos acima e a visualização própria do tipo abaixo. */
function conteudoDosDados(e: Evidencia, contexto: ContextoDasEvidencias): string {
  const anexos = e.anexos.map((a) => itemDoAnexo(e, a, contexto.rodadaDe(e)));
  const visualizacao = despachoDaEvidencia(e.tipo, e.dados, e.no_formato, { criterios: contexto.criterios });
  return `${anexos.length > 0 ? `<ul class="dm-anexos">${anexos.join("")}</ul>` : ""}<div class="dm-dados">${visualizacao}</div>`;
}

/** A linha de origem da janela: de onde a evidência veio, o ticket que a gerou e o dia. */
function origemDaEvidencia(e: Evidencia, rodada: string | undefined, arquivo?: Anexo): string {
  return [
    rodada === undefined ? "Da demanda" : `Da rodada ${refCurta(rodada)}`,
    ...(e.ticket === undefined ? [] : [e.ticket]),
    ...(arquivo === undefined ? [] : [arquivo.nome, tamanhoDoArquivo(arquivo.bytes)]),
    diaMes(e.em),
  ].join(" · ");
}

/**
 * O botão que abre a evidência na janela. Leva o nome e a origem, o artefato medido da visão Dados e, com HTML anexado,
 * o endereço, a origem e o artefato da visão Documento, que é a que abre primeiro. O `data-evidencia` identifica a
 * evidência pelo nome e pelo dono.
 */
export function abridorDaEvidencia(
  e: Evidencia,
  contexto: ContextoDasEvidencias,
  classe: string,
  conteudo: string,
): string {
  const nome = tipoDaEvidencia(e.tipo);
  const rodada = contexto.rodadaDe(e);
  const html = e.anexos.find((a) => a.classe === "html");
  const documento =
    html === undefined
      ? ""
      : ` data-html="${escapar(html.link)}" data-origem-documento="${escapar(origemDaEvidencia(e, rodada, html))}" data-artefato-html="${escapar(JSON.stringify(artefatoDaEvidencia(e, "html", html.link)))}"`;
  return `<button type="button" class="${classe}" data-evidencia="${escapar(`${nome} · ${e.ticket ?? e.rodada ?? "demanda"}`)}" data-titulo="${escapar(nome)}" data-origem="${escapar(origemDaEvidencia(e, rodada))}" ${atributoDoArtefato(artefatoDaEvidencia(e, "dados"))}${documento}>${conteudo}</button><template>${conteudoDosDados(e, contexto)}</template>`;
}

/** O texto curto ao lado do nome do artefato: HTML, quando ele abre como documento, ou a leitura dos dados. */
const detalheDoArtefato = (e: Evidencia): string =>
  e.anexos.some((a) => a.classe === "html") ? "HTML" : leituraDaEvidencia(e).texto;

/**
 * As evidências em chips, junto de quem as gerou: o nome e a leitura, e, ao lado, um chip por imagem anexada, que é o
 * que o Auditor quer ver. Cada chip e link que abre um artefato leva `data-artefato`, que a página usa para gravar a
 * abertura.
 */
export function chipsDasEvidencias(evidencias: readonly Evidencia[], contexto: ContextoDasEvidencias): string {
  const chips = evidencias.flatMap((e) => {
    const detalhe = detalheDoArtefato(e);
    return [
      abridorDaEvidencia(
        e,
        contexto,
        `dm-chip dm-chip-${leituraDaEvidencia(e).tom}`,
        `${escapar(tipoDaEvidencia(e.tipo))}${detalhe === "" ? "" : ` <span class="dm-chip-detalhe">${escapar(detalhe)}</span>`}`,
      ),
      ...e.anexos
        .filter((a) => a.classe === "imagem")
        .map((a) => `<a class="dm-chip" ${atributosDaImagem(e, a, contexto.rodadaDe(e))}>${escapar(a.nome)}</a>`),
    ];
  });
  return chips.length > 0 ? `<div class="dm-chips">${chips.join("")}</div>` : "";
}

const itemDaListaDeArtefatos = (e: Evidencia, contexto: ContextoDasEvidencias): string =>
  `<li>${abridorDaEvidencia(e, contexto, "dm-chip dm-artefato", `${ICONE_DO_ARQUIVO}<span class="dm-artefato-nome">${escapar(tipoDaEvidencia(e.tipo))}</span><span class="dm-artefato-detalhe">${escapar(detalheDoArtefato(e))}</span>`)}</li>`;

/**
 * Os artefatos na coluna da direita, em dois grupos: os da demanda (dela e dos tickets fora das rodadas) e os da última
 * rodada. De cada tipo, o último.
 */
export function listaDeArtefatos(p: Pagina): string {
  const contexto = contextoDasEvidencias(p);
  const ultimaRodada = p.rodadas.at(-1)?.ref;
  const grupos: [titulo: string, evidencias: Evidencia[]][] = [
    ["Da demanda", p.evidencias.filter((e) => contexto.rodadaDe(e) === undefined)],
    ...(ultimaRodada === undefined
      ? []
      : [
          [
            `Da rodada ${refCurta(ultimaRodada)}`,
            p.evidencias.filter((e) => contexto.rodadaDe(e) === ultimaRodada),
          ] as [string, Evidencia[]],
        ]),
  ];
  const html = grupos
    .filter(([, evidencias]) => evidencias.length > 0)
    .map(
      ([titulo, evidencias]) =>
        `<div class="dm-grupo-de-artefatos"><h3>${escapar(titulo)}</h3><ul>${ultimaDeCadaTipo(evidencias)
          .map((e) => itemDaListaDeArtefatos(e, contexto))
          .join("")}</ul></div>`,
    );
  return html.length === 0
    ? ""
    : `<section class="dm-lateral-secao dm-artefatos" aria-labelledby="titulo-artefatos"><h2 id="titulo-artefatos">Artefatos</h2>${html.join("")}</section>`;
}
