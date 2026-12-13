/**
 * Página do projeto (F7 §4.4) como funções puras: o cabeçalho com o resumo do mês, as abas, o filtro das demandas e a
 * lista enxuta, uma linha por demanda. O DOM e a rede ficam em projeto-montar.ts.
 */
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { DemandaDoProjeto, ListaDoProjeto } from "../../../system/api/contrato/projeto.ts";
import { aparenciaDoEstado, rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import { caminhoDaDemanda, diaMes, escapar, ha, plural } from "../../apresentacao/render.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import { pilulaDaPendencia, ROTULO_DO_TIPO_DE_PENDENCIA } from "../inicio/inicio.ts";

export const caminhoDoProjeto = (nome: string): string => `/projects/${encodeURIComponent(nome)}`;

/** O projeto de `/projects`: o último visto neste navegador, se ainda existe, ou o primeiro em ordem alfabética. */
export const escolherProjeto = (projetos: readonly ProjetoListado[], ultimo?: string): string | undefined =>
  projetos.find((p) => p.nome === ultimo)?.nome ?? projetos[0]?.nome;

export const SEM_PROJETOS =
  '<div class="cabeca-pagina"><h1>Projetos</h1></div><p class="muted">Nenhum projeto cadastrado ainda. <a class="link" href="/config?novo">Cadastrar um projeto na Configuração</a></p>';

export const projetoNaoEncontrado = (nome: string): string =>
  `<div class="cabeca-pagina"><h1>Projeto não encontrado</h1></div><p class="muted">O projeto ${escapar(nome)} não está cadastrado. <a class="link" href="/projects">Ver os projetos</a></p>`;

/** A confirmação do **Arquivar concluídas**: quantas e que nada é apagado. */
/** @testes função pura da tela, testada sem montar o DOM */
export const confirmacaoDeArquivar = (n: number, projeto: string): string =>
  `<dialog class="dialogo" data-dialogo aria-labelledby="titulo-arquivar"><h2 id="titulo-arquivar">Arquivar concluídas</h2><p>${
    n === 1
      ? `1 demanda concluída de ${escapar(projeto)} será arquivada. Ela sai desta lista e continua acessível`
      : `${String(n)} demandas concluídas de ${escapar(projeto)} serão arquivadas. Elas saem desta lista e continuam acessíveis`
  } em "Arquivadas". Nada é apagado.</p><form method="dialog" class="dialogo-botoes"><button class="btn">Cancelar</button><button type="button" class="btn btn-perigo-cheio" data-confirmar>Arquivar</button></form></dialog>`;

/** Quais demandas a lista mostra: as em andamento ou as que saíram do andamento de cada jeito. */
export type FiltroDasDemandas = "andamento" | "concluidas" | "canceladas" | "arquivadas";

export const FILTROS_DAS_DEMANDAS: readonly FiltroDasDemandas[] = [
  "andamento",
  "concluidas",
  "canceladas",
  "arquivadas",
];

const ROTULO_DO_FILTRO: Record<FiltroDasDemandas, string> = {
  andamento: "Em andamento",
  concluidas: "Concluídas",
  canceladas: "Canceladas",
  arquivadas: "Arquivadas",
};

/** O estado das demandas de cada filtro que saiu do andamento. */
const ESTADO_DO_FILTRO: Record<Exclude<FiltroDasDemandas, "andamento">, DemandaDoProjeto["estado"]> = {
  concluidas: "concluida",
  canceladas: "cancelada",
  arquivadas: "arquivada",
};

const LISTA_VAZIA_DO_FILTRO: Record<FiltroDasDemandas, string> = {
  andamento: "Nenhuma demanda em andamento.",
  concluidas: "Nenhuma demanda concluída.",
  canceladas: "Nenhuma demanda cancelada.",
  arquivadas: "Nenhuma demanda arquivada.",
};

/** A consulta de `GET /api/projetos/:nome/demandas` do filtro; as em andamento levam as concluídas recentes junto. */
export function consultaDoFiltro(filtro: FiltroDasDemandas): string {
  const estadoPedido = filtro === "andamento" ? "concluidas" : filtro;
  return new URLSearchParams({ [estadoPedido]: "true" }).toString();
}

const FORMATO_DO_MES = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

/** `Dezembro`, de `2026-12`. */
function nomeDoMes(mes: string): string {
  const nome = FORMATO_DO_MES.format(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1, 1));
  return nome.charAt(0).toUpperCase() + nome.slice(1);
}

/** O mês do projeto numa linha: o nome, o custo e os PRs mergeados. */
const resumoDoMes = (mes: MetricasDoMes): string =>
  `${nomeDoMes(mes.mes)} · ${mes.total.textoDoCusto} · ${plural(mes.prs.mergeados, "PR mergeado", "PRs mergeados")}`;

type AbaDoProjeto = "demandas" | "etapas" | "heatmap";

/** As abas da página do projeto: links para as rotas de cada uma, com a ativa marcada. */
function abasDoProjeto(nome: string, ativa: AbaDoProjeto): string {
  const caminho = caminhoDoProjeto(nome);
  const aba = (id: AbaDoProjeto, href: string, rotulo: string) =>
    `<a href="${href}"${ativa === id ? ' aria-current="page"' : ""}>${rotulo}</a>`;
  return `<nav class="abas abas-do-projeto" aria-label="Abas do projeto">${aba("demandas", caminho, "Demandas")}${aba("etapas", `${caminho}/sdlc`, "Etapas e agentes")}${aba("heatmap", `${caminho}/heatmap`, "Heatmap")}</nav>`;
}

/** O topo de toda aba do projeto: o nome, o resumo do mês (sem ele, quando as métricas falharam), o Configurar e as abas. */
export const topoDoProjeto = (nome: string, mes: MetricasDoMes | undefined, ativa: AbaDoProjeto): string =>
  `<header class="cabeca-do-projeto"><div class="titulo-do-projeto"><h1>${escapar(nome)}</h1>${mes === undefined ? "" : `<p class="muted">${resumoDoMes(mes)}</p>`}</div><a class="btn" href="/config?projeto=${encodeURIComponent(nome)}">Configurar</a></header>${abasDoProjeto(nome, ativa)}`;

/** O controle segmentado dos filtros, com a contagem de cada um; Arquivadas só aparece quando há alguma. */
function filtroSegmentado(contagem: ListaDoProjeto["contagem"], filtro: FiltroDasDemandas): string {
  const botoes = FILTROS_DAS_DEMANDAS.filter(
    (filtroDasDemandas) =>
      filtroDasDemandas !== "arquivadas" || contagem.arquivadas > 0 || filtroDasDemandas === filtro,
  ).map(
    (filtroDasDemandas) =>
      `<button type="button" data-filtro="${filtroDasDemandas}" aria-pressed="${String(filtroDasDemandas === filtro)}">${ROTULO_DO_FILTRO[filtroDasDemandas]} · ${String(contagem[filtroDasDemandas])}</button>`,
  );
  return `<div class="segmentado" role="group" aria-label="Filtrar demandas">${botoes.join("")}</div>`;
}

/** O que falta fazer na Pendência: a ação dela e, se for de rodada ou de ticket, qual. */
function oQueFazerNaPendencia(pendencia: DemandaDoProjeto["pendencias"][number], demanda: string): string {
  const acao = ROTULO_DO_TIPO_DE_PENDENCIA[pendencia.tipo].acao;
  const parte = pendencia.item.startsWith(`${demanda}.`) ? pendencia.item.slice(demanda.length + 1) : "";
  if (parte === "") return acao;
  return parte.startsWith("R") ? `${acao} rodada ${parte}` : `${acao} ${parte}`;
}

/** A situação da demanda em andamento: a Pendência, a predecessora que falta, o agente que trabalha ou o estado. */
function situacaoDaDemanda(demanda: DemandaDoProjeto): string {
  const [primeira, ...outras] = demanda.pendencias;
  if (primeira) {
    const mais = outras.length > 0 ? ` +${String(outras.length)}` : "";
    return `<span class="pill situacao-da-demanda ${pilulaDaPendencia(primeira)}" data-pendencia="${primeira.tipo}" data-item="${escapar(primeira.item)}">${escapar(oQueFazerNaPendencia(primeira, demanda.id))}${mais}</span>`;
  }
  if (demanda.bloqueadaPor.length > 0) {
    return `<span class="pill situacao-da-demanda pill-neutro">Aguarda ${demanda.bloqueadaPor.map(escapar).join(", ")}</span>`;
  }
  const emExecucao = demanda.tickets.find((ticket) => ticket.estado === "em_execucao");
  if (emExecucao) {
    return `<span class="pill situacao-da-demanda pill-rodando">${escapar(rotuloDaEtapa(emExecucao.etapa))}</span>`;
  }
  const [rotulo, pilula] = aparenciaDoEstado(demanda.estado);
  return `<span class="pill situacao-da-demanda ${pilula}">${escapar(rotulo)}</span>`;
}

/** Os tickets concluídos sobre o total, com a barra. */
function progressoDosTickets(demanda: DemandaDoProjeto): string {
  const feitos = demanda.tickets.filter((ticket) => ticket.satisfazDependencia).length;
  const largura = (100 * feitos) / Math.max(1, demanda.tickets.length);
  return `<span class="progresso-da-demanda" title="tickets concluídos"><span class="trilho-do-progresso"><span style="width:${String(largura)}%"></span></span>${String(feitos)}/${String(demanda.tickets.length)}</span>`;
}

/** Há quanto tempo a demanda está no estado: em dias, a partir de um dia; antes, em horas e minutos. */
function haQuantoTempo(desde: string, agora: number): string {
  const dias = Math.floor((agora - Date.parse(desde)) / 86_400_000);
  return dias >= 1 ? `há ${plural(dias, "dia", "dias").replaceAll(" ", "\u00a0")}` : ha(desde, agora);
}

function linhaEmAndamento(demanda: DemandaDoProjeto, agora: number): string {
  return `<a class="linha-da-lista demanda-em-andamento" href="${caminhoDaDemanda(demanda.id)}" data-demanda="${escapar(demanda.id)}"><span class="id">${escapar(demanda.id)}</span><span class="titulo-da-demanda">${escapar(demanda.titulo)}</span>${situacaoDaDemanda(demanda)}${progressoDosTickets(demanda)}<span class="quando-da-demanda">${haQuantoTempo(demanda.estadoAlteradoEm, agora)}</span></a>`;
}

/** A linha de quem saiu do andamento: o endereço, o título, as rodadas e o dia em que saiu. */
function linhaEncerrada(demanda: DemandaDoProjeto): string {
  return `<a class="linha-da-lista demanda-encerrada" href="${caminhoDaDemanda(demanda.id)}" data-demanda="${escapar(demanda.id)}"><span class="id">${escapar(demanda.id)}</span><span class="titulo-da-demanda">${escapar(demanda.titulo)}</span><span class="rodadas-da-demanda">${plural(demanda.rodadas.length, "rodada", "rodadas")}</span><span class="quando-da-demanda">${diaMes(demanda.estadoAlteradoEm)}</span></a>`;
}

const QUANTAS_CONCLUIDAS_RECENTES = 7;

/** As concluídas mais recentes sob as em andamento, com o atalho para o filtro Concluídas. */
function concluidasRecentes(demandas: readonly DemandaDoProjeto[], total: number): string {
  const recentes = demandas
    .filter((demanda) => demanda.estado === "concluida")
    .toSorted(
      (primeiraDemanda, segundaDemanda) =>
        Date.parse(segundaDemanda.estadoAlteradoEm) - Date.parse(primeiraDemanda.estadoAlteradoEm),
    )
    .slice(0, QUANTAS_CONCLUIDAS_RECENTES);
  if (recentes.length === 0) return "";
  return `<section class="concluidas-recentes" aria-labelledby="titulo-concluidas-recentes"><h2 id="titulo-concluidas-recentes">Concluídas recentemente</h2>${recentes.map(linhaEncerrada).join("")}<button type="button" class="ver-todas-as-concluidas" data-filtro="concluidas">Ver as ${String(total)} →</button></section>`;
}

const listaVazia = (filtro: FiltroDasDemandas): string =>
  `<p class="lista-vazia-do-projeto">${LISTA_VAZIA_DO_FILTRO[filtro]}</p>`;

/** As demandas do filtro: as em andamento com as concluídas recentes, ou só as que saíram do andamento daquele jeito. */
function demandasDoFiltro({ demandas, contagem }: ListaDoProjeto, filtro: FiltroDasDemandas, agora: number): string {
  if (filtro === "andamento") {
    const andamento = demandas.filter((demanda) => !demanda.terminal);
    const listaEmAndamento =
      andamento.length > 0
        ? `<section class="lista-de-linhas" aria-label="Em andamento">${andamento.map((demanda) => linhaEmAndamento(demanda, agora)).join("")}</section>`
        : listaVazia(filtro);
    return listaEmAndamento + concluidasRecentes(demandas, contagem.concluidas);
  }
  const encerradas = demandas.filter((demanda) => demanda.estado === ESTADO_DO_FILTRO[filtro]);
  return encerradas.length > 0
    ? `<section class="lista-de-linhas" aria-label="${ROTULO_DO_FILTRO[filtro]}">${encerradas.map(linhaEncerrada).join("")}</section>`
    : listaVazia(filtro);
}

/** A página `/projects/:projeto`: o topo, o filtro e as demandas dele; em Concluídas, o Arquivar concluídas. */
export function paginaDoProjeto(
  nome: string,
  listaDoProjeto: ListaDoProjeto,
  mes: MetricasDoMes | undefined,
  filtro: FiltroDasDemandas,
  agora: number,
): string {
  const { concluidas } = listaDoProjeto.contagem;
  const arquivar =
    filtro === "concluidas"
      ? `<button type="button" class="btn btn-fantasma" data-arquivar${concluidas === 0 ? " disabled" : ""}>Arquivar concluídas</button>${confirmacaoDeArquivar(concluidas, nome)}`
      : "";
  return `${topoDoProjeto(nome, mes, "demandas")}<div class="ferramentas-do-projeto">${filtroSegmentado(listaDoProjeto.contagem, filtro)}${arquivar}</div>${demandasDoFiltro(listaDoProjeto, filtro, agora)}`;
}
