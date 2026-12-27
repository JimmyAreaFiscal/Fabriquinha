/**
 * O campo "Comentários do PR": cada comentário do PR final ou de uma rodada, a resposta proposta, o desfecho e, enquanto
 * a resposta espera o Auditor, concordar, reescrever e, com o PR dele ainda em encerramento, reprovar. Função pura que
 * devolve HTML.
 */
import { etapaDoPapel } from "../../apresentacao/etapas.ts";
import { markdown } from "../../apresentacao/markdown.ts";
import { escapar } from "../../apresentacao/render.ts";
import { blocoDeAcao, linkExterno, pilula } from "./andamento-da-demanda.ts";
import type { Pagina } from "./artefatos-da-demanda.ts";

type Comentario = Pagina["comentarios_do_pr"][number];

const SITUACAO_DA_RESPOSTA = {
  aberto: ["Sem resposta ainda", "pill-neutro"],
  proposta: ["Aguardando você", "pill-aguarda"],
  aceita: ["Aceita", "pill-neutro"],
  respondida: ["Respondida, falta resolver", "pill-neutro"],
  postada: ["Respondida", "pill-ok"],
} as const;

const DESFECHO_DA_RESPOSTA = {
  corrigido: ["corrigido", "pill-ok"],
  nao_corrigido: ["não corrigido", "pill-neutro"],
} as const;

function origemAutorELocal({ rodada, autor, arquivo, linha }: Comentario): string {
  const local = linha === undefined ? arquivo : `${String(arquivo)}:${String(linha)}`;
  return [rodada, autor, arquivo === undefined ? undefined : local].filter(Boolean).join(" · ");
}

function prEmEncerramento({ rodada }: Comentario, { demanda, rodadas }: Pagina): boolean {
  if (rodada === undefined) return demanda.estado === etapaDoPapel("integra_a_demanda");
  return rodadas.some((r) => r.ref === rodada && r.estado === etapaDoPapel("publica_o_pr_da_rodada"));
}

function acoesDoAuditor(comentarioDoPr: Comentario, paginaDaDemanda: Pagina): string {
  const { pr, thread, resposta } = comentarioDoPr;
  const { demanda } = paginaDaDemanda;
  const campo = escapar(`indicacao-${String(pr)}-${thread}`);
  const botao = (acao: string, classe: string, rotulo: string, extra: string) =>
    `<button type="button" class="btn ${classe}" data-acao="${acao}" data-caminho="/api/demandas/${encodeURIComponent(demanda.id)}/comentarios/${String(pr)}/${encodeURIComponent(thread)}/${acao}"${extra}>${rotulo}</button>`;
  const comIndicacao = ` data-campo="${campo}"`;
  const podeReprovar = prEmEncerramento(comentarioDoPr, paginaDaDemanda);
  const reprovar = podeReprovar ? botao("reprovar", "btn-perigo", "Reprovar", comIndicacao) : "";
  const acoesQueExigemIndicacao = podeReprovar ? "reescrever ou reprovar" : "reescrever";
  const concordar = botao(
    "concordar",
    "btn-primario",
    "Concordar",
    ` data-corpo="${escapar(JSON.stringify({ resposta }))}"`,
  );
  return `<label for="${campo}">Indicação (obrigatória para ${acoesQueExigemIndicacao})</label><textarea id="${campo}" rows="2" aria-describedby="${campo}-erro"></textarea><span class="msg-erro" id="${campo}-erro" role="alert" hidden></span><div class="dm-botoes">${concordar}${botao("reescrever", "", "Reescrever", comIndicacao)}${reprovar}</div>`;
}

function comentario(comentarioDoPr: Comentario, paginaDaDemanda: Pagina): string {
  const { texto, url, resposta, desfecho, indicacao, estado } = comentarioDoPr;
  const reescritaPedida = estado === "aberto" && indicacao !== undefined;
  const situacao = reescritaPedida ? (["Reescrita pedida", "pill-neutro"] as const) : SITUACAO_DA_RESPOSTA[estado];
  const respostaProposta =
    resposta === undefined ? "" : `<strong>Resposta proposta</strong><div class="md">${markdown(resposta)}</div>`;
  const acoes =
    estado === "proposta" && !paginaDaDemanda.demanda.terminal ? acoesDoAuditor(comentarioDoPr, paginaDaDemanda) : "";
  return blocoDeAcao(
    escapar(origemAutorELocal(comentarioDoPr)),
    `<div class="md">${markdown(texto)}</div><div class="dm-linha">${linkExterno(url, "ver no PR")}${pilula(situacao)}${desfecho === undefined ? "" : pilula(DESFECHO_DA_RESPOSTA[desfecho])}</div>${respostaProposta}${reescritaPedida ? `<p class="dm-texto">Indicação: ${escapar(indicacao)}</p>` : ""}${acoes}`,
  );
}

export function comentariosDoPR(paginaDaDemanda: Pagina): string {
  const { comentarios_do_pr: comentarios } = paginaDaDemanda;
  if (comentarios.length === 0) return "";
  return `<section class="dm-comentarios-do-pr" aria-labelledby="titulo-comentarios-do-pr"><h2 id="titulo-comentarios-do-pr">Comentários do PR</h2>${comentarios.map((comentarioDoPr) => comentario(comentarioDoPr, paginaDaDemanda)).join("")}</section>`;
}
