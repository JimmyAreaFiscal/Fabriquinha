/**
 * Histórico (F7 §4.4; F4 §5.3) como funções puras que devolvem HTML: a busca e os filtros, a contagem e as sessões
 * terminadas agrupadas por dia, cada uma um link para a própria sessão. O texto que vem do servidor passa por `escapar`.
 */
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { caminhoDaSessao, diaMes, escapar, hora, plural } from "../../apresentacao/render.ts";
import { etapasDoSdlc, rotuloDaEtapa } from "../../apresentacao/etapas.ts";

/** O que o Auditor escolheu nos filtros, como digitou. */
export interface Filtros {
  projeto: string;
  demanda: string;
  etapa: string;
}

const rotuloEscapadoDaEtapa = (nomeDaEtapa: EtapaTicket): string => escapar(rotuloDaEtapa(nomeDaEtapa));

const marcaDeSelecionada = (valorDaOpcao: string, escolhido: string): string =>
  valorDaOpcao === escolhido ? " selected" : "";

const ICONE_DA_BUSCA =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';

const ORDEM_DA_LISTA = "a mais recente primeiro";

/** O cabeçalho com a contagem, a busca pela demanda e os seletores de projeto e etapa, com a lista vazia até as sessões chegarem. */
export function paginaDoHistorico(projetos: readonly string[], filtros: Filtros): string {
  const opcoesDeProjeto = projetos
    .map(
      (projeto) =>
        `<option value="${escapar(projeto)}"${marcaDeSelecionada(projeto, filtros.projeto)}>${escapar(projeto)}</option>`,
    )
    .join("");
  const opcoesDeEtapa = etapasDoSdlc()
    .etapas.map(
      ({ nome }) =>
        `<option value="${nome}"${marcaDeSelecionada(nome, filtros.etapa)}>${rotuloEscapadoDaEtapa(nome)}</option>`,
    )
    .join("");
  return (
    `<div class="pagina-historico">` +
    `<div class="cabeca-pagina"><div class="titulo-e-contagem"><h1>Histórico</h1><span class="muted" data-contagem>sessões terminadas · ${ORDEM_DA_LISTA}</span></div></div>` +
    `<div class="filtros-do-historico">` +
    `<label class="busca-da-demanda">${ICONE_DA_BUSCA}<input data-f="demanda" aria-label="Demanda" value="${escapar(filtros.demanda)}" placeholder="Demanda, como I-340" spellcheck="false" autocomplete="off"></label>` +
    `<span class="seletor-do-historico"><select data-f="projeto" aria-label="Projeto"><option value="">Todos os projetos</option>${opcoesDeProjeto}</select></span>` +
    `<span class="seletor-do-historico"><select data-f="etapa" aria-label="Etapa"><option value="">Todas as etapas</option>${opcoesDeEtapa}</select></span>` +
    `</div>` +
    `<div data-lista></div></div>`
  );
}

/** A query de `GET /api/sessoes` com os filtros; quem lê a demanda digitada (`I-29` ou `29`) é a API. */
export function consulta(filtros: Filtros): string {
  const parametros = new URLSearchParams({ escopo: "historico" });
  if (filtros.projeto) parametros.set("projeto", filtros.projeto);
  if (filtros.demanda) parametros.set("demanda", filtros.demanda);
  if (filtros.etapa) parametros.set("etapa", filtros.etapa);
  return parametros.toString();
}

const FORMATO_DA_CONTAGEM = new Intl.NumberFormat("pt-BR");

/** O subtítulo da página com quantas sessões terminadas a lista tem e a ordem dela. */
export const contagem = (quantidade: number): string =>
  `${plural(quantidade, "sessão terminada", "sessões terminadas", (quantidadeDeSessoes) => FORMATO_DA_CONTAGEM.format(quantidadeDeSessoes))} · ${ORDEM_DA_LISTA}`;

const FORMATO_DATA = new Intl.DateTimeFormat("pt-BR", { year: "numeric", month: "numeric", day: "numeric" });

/** O ano e o número do dia no calendário, na data do fuso do navegador: a diferença entre dois deles conta dias inteiros. */
function diaCivil(instante: number): [ano: number, dias: number] {
  const partes = FORMATO_DATA.formatToParts(instante);
  const [ano = 0, mes = 1, dia = 1] = ["year", "month", "day"].map((tipo) =>
    Number(partes.find((parte) => parte.type === tipo)?.value),
  );
  return [ano, Date.UTC(ano, mes - 1, dia) / 86_400_000];
}

/**
 * O dia da sessão, no fuso do navegador: `Hoje`, `Ontem` ou `09/10` (com o ano, se não é o de agora).
 * @testes função pura da tela, testada sem montar o DOM
 */
export function dia(instante: string, agora: number): string {
  const [anoDaSessao, diasDaSessao] = diaCivil(Date.parse(instante));
  const [anoDeAgora, diasDeAgora] = diaCivil(agora);
  const diasAtras = diasDeAgora - diasDaSessao;
  if (diasAtras === 0) return "Hoje";
  if (diasAtras === 1) return "Ontem";
  const ano = anoDaSessao === anoDeAgora ? "" : `/${String(anoDaSessao)}`;
  return `${diaMes(instante)}${ano}`;
}

const linhaDaSessao = (sessao: SessaoDeDemanda): string =>
  `<a class="linha-do-historico" href="${caminhoDaSessao(sessao.sessao)}">` +
  `<span class="hora">${hora(sessao.desde)}</span><span class="id">${escapar(sessao.ticket)}</span>` +
  `<span class="titulo" title="${escapar(sessao.titulo)}">${escapar(sessao.titulo)}</span>` +
  `<span class="etapa-da-sessao">${rotuloEscapadoDaEtapa(sessao.etapa)}</span></a>`;

/** A lista, já da mais recente para a mais antiga, agrupada por dia; sem sessões, a frase de lista vazia. */
export function listaDoHistorico(sessoes: readonly SessaoDeDemanda[], agora: number): string {
  if (sessoes.length === 0) return '<p class="muted">Nenhuma sessão com esses filtros.</p>';
  const sessoesPorDia = Map.groupBy(sessoes, (sessao) => dia(sessao.desde, agora));
  const secoes = [...sessoesPorDia].map(
    ([nomeDoDia, sessoesDoDia]) =>
      `<section class="dia" aria-label="Sessões de ${nomeDoDia}"><h2>${nomeDoDia}</h2>${sessoesDoDia.map(linhaDaSessao).join("")}</section>`,
  );
  return `<div class="sessoes-do-historico">${secoes.join("")}</div>`;
}
