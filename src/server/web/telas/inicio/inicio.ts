import type { EtapaTicket, TipoPendencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { CartaoDoBoard, DadosDoInicio, SessaoRodando } from "../../../system/api/contrato/inicio.ts";
import type { PendenciaDoInicio, PrevisaoAteOGate } from "../../../system/api/contrato/demanda.ts";
import type { MotivoDeRecusaEmJson, RecusaDoDespacho } from "../../../system/api/contrato/despacho.ts";
import {
  caminhoDaDemanda,
  caminhoDaSessao,
  escapar,
  ha,
  hora,
  duracao,
  MODO_DA_SESSAO,
  nomeDoModelo,
  plural,
  rotuloDoModelo,
  nomeDoEstadoDoTicket,
} from "../../apresentacao/render.ts";
import {
  colunasDoAndamento,
  ESTADO_DA_EXECUCAO,
  etapasDoSdlc,
  fasesSobreAsColunas,
  rotuloDaEtapa,
  rotuloDoGate,
} from "../../apresentacao/etapas.ts";
import type { Instante } from "../../../../shared/nucleo/primitivos.ts";
import { fraseDoMes } from "../metricas/metricas.ts";

/** Cada tipo de Pendência: o título do cartão, a marca no board e o botão que leva aonde se resolve. */
/** @testes o teste confere os seis tipos; as outras telas das Pendências o importam */
export const ROTULO_DO_TIPO_DE_PENDENCIA: Record<TipoPendencia, { titulo: string; marca: string; acao: string }> = {
  gate_humano: { titulo: "Gate", marca: "gate", acao: "Decidir" },
  item_bloqueado: { titulo: "Bloqueado", marca: "bloqueado", acao: "Reabrir o ticket" },
  dialogo_do_agente: { titulo: "Diálogo do agente", marca: "diálogo", acao: "Responder" },
  revisao_parada: { titulo: "Revisão parada", marca: "revisão parada", acao: "Ver a demanda" },
  acao_externa: { titulo: "Ação externa", marca: "ação externa", acao: "Integrar o PR" },
  despacho_parado: { titulo: "Despacho parado", marca: "despacho parado", acao: "Executar" },
};

/** A fase da Pendência, no rótulo do cartão. */
const ROTULO_DA_FASE_DA_PENDENCIA: Record<PendenciaDoInicio["fase"], string> = {
  demanda: "Demanda",
  planejamento: "Planejamento",
  desenvolvimento: "Desenvolvimento",
  encerramento: "Encerramento",
};

type CorDaPendencia = "verde" | "amarela" | "vermelha";

const TIPOS_DE_ERRO: ReadonlySet<TipoPendencia> = new Set(["item_bloqueado", "revisao_parada", "despacho_parado"]);

const COR_DA_FASE: Record<PendenciaDoInicio["fase"], CorDaPendencia> = {
  demanda: "verde",
  planejamento: "verde",
  desenvolvimento: "amarela",
  encerramento: "vermelha",
};

/** A cor da Pendência em toda tela: vermelho para erro e encerramento da demanda; senão, a da fase em que ela está. */
/** @testes o teste confere a cor de cada tipo e fase; a produção a usa pelo cartão e por `pilulaDaPendencia` */
export const corDaPendencia = (p: Pick<PendenciaDoInicio, "tipo" | "fase">): CorDaPendencia =>
  TIPOS_DE_ERRO.has(p.tipo) ? "vermelha" : COR_DA_FASE[p.fase];

/** A classe da marca "aguarda você · …" da Pendência, com a cor dela. */
export const pilulaDaPendencia = (p: Pick<PendenciaDoInicio, "tipo" | "fase">): string => `pill-${corDaPendencia(p)}`;

/** O texto de cada tipo de `MotivoDeRecusa`: por que o item não foi despachado. O `tsc` exige os oito tipos. */
const ROTULO_DO_MOTIVO_DE_RECUSA: {
  [Tipo in MotivoDeRecusaEmJson["tipo"]]: (motivo: Extract<MotivoDeRecusaEmJson, { tipo: Tipo }>) => string;
} = {
  limite_de_paralelismo: (m) => `Limite de paralelismo cheio: ${String(m.em_uso)} de ${String(m.limite)} em uso`,
  dependencia_pendente: (m) => `Aguarda ${m.aguarda.join(", ")}`,
  aguarda_merge_da_predecessora: (m) => `Aguarda o merge do PR final da ${m.aguarda.join(", ")}`,
  gate_aguardando: (m) => `Aguarda a ${rotuloDoGate(m.gate)}`,
  ocupado: (m) => `Ocupado por ${m.por}`,
  bloqueado: (m) => `Bloqueado: ${m.motivo}`,
  aguarda_acao_externa: () => "Aguarda o merge do PR na plataforma",
  aguarda_sandbox_livre: (m) => `Aguarda sandbox livre: ${String(m.posicao_na_fila)}.º na fila`,
};

/** O motivo da recusa em texto puro; quem o põe no HTML o escapa. */
export const textoDoMotivoDeRecusa = (motivo: MotivoDeRecusaEmJson): string =>
  (ROTULO_DO_MOTIVO_DE_RECUSA[motivo.tipo] as (m: MotivoDeRecusaEmJson) => string)(motivo);

/**
 * As fases do processo sobre as colunas do board: abre fase cada Etapa da demanda antes da execução e cada Etapa da
 * rodada; as da demanda depois da execução ficam na fase do encerramento.
 */
function abreFaseNoBoard(estado: string): boolean {
  const { ordem } = etapasDoSdlc();
  const antesDaExecucao = ordem.demanda.slice(0, ordem.demanda.indexOf(ESTADO_DA_EXECUCAO));
  return [...antesDaExecucao, ...ordem.rodada].some((abre) => abre === estado);
}

/** A etapa do ticket em minúsculas, no meio da frase. */
const nomeDaEtapa = (etapa: EtapaTicket): string => rotuloDaEtapa(etapa).toLowerCase();

/** O endereço do que a Pendência ou a sessão trata: a rodada, quando é de uma, ou a demanda. */
const enderecoDe = (x: { demanda: string; rodada?: string }): string => x.rodada ?? x.demanda;

/** O texto escapado com cada endereço (I-206, I-206.R1, I-206.T3) inteiro, que não quebra no hífen. */
const comEnderecosInteiros = (texto: string): string =>
  escapar(texto).replaceAll(/\bI-\d+(?:\.[RT]\d+)?\b/g, '<span class="endereco">$&</span>');

/** Cartão de uma Pendência; o cartão inteiro abre o chat da sessão ou a página da demanda, onde se resolve. */
function cartaoDaPendencia(p: PendenciaDoInicio, agora: number): string {
  const rotulo = ROTULO_DO_TIPO_DE_PENDENCIA[p.tipo];
  const cor = corDaPendencia(p);
  const destino = p.sessao === undefined ? caminhoDaDemanda(p.demanda) : caminhoDaSessao(p.sessao);
  const ticket = p.item.includes(".T") ? `<span class="mono">${escapar(p.item)}</span> · ` : "";
  return `<a class="decisao superficie ${cor}" href="${destino}">
    <span class="decisao-motivo">${rotulo.titulo} · ${ROTULO_DA_FASE_DA_PENDENCIA[p.fase]}</span><span class="btn${cor === "vermelha" ? "" : " btn-primario"} btn-pequeno">${rotulo.acao} →</span>
    <span class="decisao-titulo"><span class="id">${escapar(enderecoDe(p))}</span> ${escapar(p.titulo)}</span>
    <p class="decisao-texto">${escapar(p.motivo)}</p>
    <div class="decisao-pe"><span class="tag">${escapar(p.projeto)}</span>${p.destrava > 0 ? `<span class="tag">destrava ${String(p.destrava)}</span>` : ""}<span>${ticket}${ha(p.desde, agora)}</span></div>
  </a>`;
}

/** Linha de uma sessão rodando: o que o agente faz, como o processo vivo diz; sem ele, o título ou a etapa do ticket. */
function linhaDaSessaoRodando(s: SessaoRodando, agora: number): string {
  return `<a class="rodando-linha" href="${caminhoDaSessao(s.sessao)}">
    <span class="pill pill-rodando">${MODO_DA_SESSAO[s.modo]}</span>
    <span class="id">${escapar(s.demanda)}</span>
    <span class="titulo">${escapar(s.titulo)} <span class="muted">— ${escapar(s.fazendo ?? rotuloDaEtapa(s.etapa))}</span></span>
    <span class="muted esconde"><span class="mono">${escapar(s.ticket)}</span> · ${nomeDaEtapa(s.etapa)}</span>
    ${rotuloDoModelo(s.modelo ? nomeDoModelo(s.modelo) : "padrão do pi")}
    <span class="tempo muted">${ha(s.desde, agora)}</span>
  </a>`;
}

/** Linha de um item parado: o ticket e o motivo de o Despacho não o ter despachado; abre a página da demanda. */
function linhaDoItemParado({ item, motivo }: RecusaDoDespacho): string {
  const demanda = item.replace(/\..*/, "");
  return `<a class="rodando-linha" href="${caminhoDaDemanda(demanda)}">
    <span class="pill pill-neutro">parado</span>
    <span class="id">${escapar(demanda)}</span>
    <span class="titulo"><span class="mono">${escapar(item)}</span> — ${escapar(textoDoMotivoDeRecusa(motivo))}</span>
  </a>`;
}

/** As marcas do cartão, em HTML (cada uma num texto só, que quebra entre as palavras) e sem repetir: em execução, aguarda você e bloqueada por I-x (que não quebra no hífen). */
function marcasDoCartao(c: CartaoDoBoard, dados: DadosDoInicio, agora: number) {
  const marcas = new Map<string, [classe: string, pill: string]>();
  for (const s of dados.rodando.filter((x) => enderecoDe(x) === c.ref)) {
    const duracao = ha(s.desde, agora).replace("há ", "").replace("menos\u00a0de\u00a0", "menos de ");
    marcas.set(`em execução · ${duracao}`, ["rodando", "pill-rodando"]);
  }
  for (const e of dados.aguarda.filter((x) => enderecoDe(x) === c.ref)) {
    marcas.set(`aguarda você · ${ROTULO_DO_TIPO_DE_PENDENCIA[e.tipo].marca}`, ["aguarda", pilulaDaPendencia(e)]);
  }
  if (c.bloqueios.length > 0) {
    const predecessoras = c.bloqueios.map((id) => `<span class="mono">${escapar(id)}</span>`).join(", ");
    marcas.set(`bloqueada por ${predecessoras}`, ["bloqueada", "pill-neutro"]);
  }
  return [...marcas];
}

function cartaoDoBoard(c: CartaoDoBoard, dados: DadosDoInicio, agora: number): string {
  const marcas = marcasDoCartao(c, dados, agora);
  const classes = ["cartao", ...new Set(marcas.map(([, [classe]]) => classe))].join(" ");
  const pills = marcas.map(([html, [, pill]]) => `<span class="pill ${pill}"><span>${html}</span></span>`).join("");
  const t = c.ticket;
  const mais = c.outros > 0 ? ` (+${String(c.outros)})` : "";
  return `<a class="${classes}" href="${caminhoDaDemanda(c.demanda)}">
    <div class="cartao-topo"><span class="id">${escapar(c.ref)}</span><span class="tag">${escapar(c.projeto)}</span></div>
    <div class="cartao-titulo">${comEnderecosInteiros(c.titulo)}</div>
    ${t ? `<div class="cartao-ticket"><span class="mono">${escapar(t.ref)}</span> ${nomeDaEtapa(t.etapa)}${t.modo ? ` · ${MODO_DA_SESSAO[t.modo]}` : ""} · ${nomeDoEstadoDoTicket(t.estado, t.pi_ativo)}${mais}</div>` : ""}
    ${marcas.length > 0 ? `<div class="cartao-marcas">${pills}</div>` : ""}
  </a>`;
}

/** `~2 h 10 min · por volta de 16:40`; o restante arredonda para minutos e zero sai `~0 min`. */
export function textoDaPrevisao(restanteMs: number, chegaEm: Instante): string {
  const minutos = Math.round(restanteMs / 60_000);
  const restante = minutos === 0 ? "0 min" : duracao(minutos * 60_000);
  return `~${restante} · por volta de ${hora(chegaEm)}`;
}

/** O próximo gate e quando chega, ou `sem previsão` com o motivo. */
export function frasePrevisaoAteOGate(previsao: PrevisaoAteOGate): string {
  if ("sem_previsao" in previsao)
    return `<strong>sem previsão</strong> <span class="muted">${escapar(previsao.sem_previsao)}</span>`;
  return `<span class="tag tag-gate">${escapar(previsao.gate)}</span> ${escapar(textoDaPrevisao(previsao.restante_ms, previsao.chega_em))}`;
}

function linhaDaPrevisao({
  demanda,
  projeto,
  titulo,
  previsao,
}: DadosDoInicio["previsao"]["demandas"][number]): string {
  return `<div class="linha-previsao"><a class="link id" href="${caminhoDaDemanda(demanda)}">${escapar(demanda)}</a> <span class="tag">${escapar(projeto)}</span> <span>${escapar(titulo)}</span> ${frasePrevisaoAteOGate(previsao)}</div>`;
}

/** A previsão do Início: o total e uma linha por demanda, ou o aviso de que nada anda até os gates. */
function blocoDaPrevisao({ calculada_em, total, demandas }: DadosDoInicio["previsao"]): string {
  const corpo = total
    ? `<p class="previsao-total">todas nos gates em ${escapar(textoDaPrevisao(total.restante_ms, total.chega_em))}</p>`
    : '<p class="muted vazio">nenhum trabalho em andamento até os gates</p>';
  return `<section class="bloco bloco-previsao" aria-labelledby="titulo-previsao">
    <div class="secao-titulo"><h2 id="titulo-previsao">Previsão dos gates</h2> <span class="muted previsao-calculada">calculada às ${hora(calculada_em)}</span></div>
    ${corpo}
    ${demandas.length > 0 ? `<div class="rodando-linhas superficie">${demandas.map(linhaDaPrevisao).join("")}</div>` : ""}
  </section>`;
}

/** Board: uma coluna por estado em andamento, agrupadas sob as fases do processo; as de gate hachuradas e marcadas "gate". */
function colunasDoBoard(dados: DadosDoInicio, agora: number): string {
  const colunas = colunasDoAndamento();
  const coluna = ({ estado, noInicio, gate }: (typeof colunas)[number]) => {
    const cartoes = dados.board.filter((c) => c.coluna === estado);
    return `<div class="coluna${gate ? " coluna-gate" : ""}">
      <div class="coluna-cabeca">${escapar(noInicio)} <span class="n">${String(cartoes.length)}</span>${gate ? ' <span class="tag tag-gate">gate</span>' : ""}</div>
      <div class="coluna-corpo">${cartoes.map((c) => cartaoDoBoard(c, dados, agora)).join("") || '<span class="coluna-vazia">vazia</span>'}</div>
    </div>`;
  };
  return (
    fasesSobreAsColunas(colunas, abreFaseNoBoard)
      .map(
        ({ rotulo, colunas: agrupadas }) =>
          `<div class="etapa" style="grid-column: span ${String(agrupadas)}">${escapar(rotulo)}</div>`,
      )
      .join("") + colunas.map(coluna).join("")
  );
}

/** A página `/home`: a frase do mês, Aguarda você (por demandas destravadas, depois da espera mais antiga), Rodando (com os itens parados) e o board. */
export function inicio(dados: DadosDoInicio, agora: number, recusas: readonly RecusaDoDespacho[]): string {
  const { aguarda, rodando } = dados;
  return `<div class="cabeca-pagina"><h1>Início</h1></div>
  ${fraseDoMes(dados.mes)}
  <section class="bloco bloco-aguarda" aria-labelledby="titulo-aguarda">
    <div class="secao-titulo"><h2 id="titulo-aguarda">Aguarda você</h2>${aguarda.length > 0 ? `<span class="contador">${String(aguarda.length)}</span><span class="muted">por demandas destravadas, depois da mais antiga</span>` : ""}</div>
    ${aguarda.length > 0 ? `<div class="decisoes">${aguarda.map((p) => cartaoDaPendencia(p, agora)).join("")}</div>` : '<p class="muted vazio">Nada aguarda você agora.</p>'}
  </section>
  <section class="bloco bloco-rodando" aria-labelledby="titulo-rodando">
    <div class="secao-titulo"><h2 id="titulo-rodando">Rodando</h2><span class="muted">${String(rodando.length)}</span></div>
    ${rodando.length > 0 ? `<div class="rodando-linhas superficie">${rodando.map((s) => linhaDaSessaoRodando(s, agora)).join("")}</div>` : '<p class="muted vazio">Nenhuma sessão rodando.</p>'}
    ${recusas.length > 0 ? `<div class="rodando-linhas superficie">${recusas.map(linhaDoItemParado).join("")}</div>` : ""}
  </section>
  ${blocoDaPrevisao(dados.previsao)}
  <section class="bloco" aria-labelledby="titulo-board">
    <div class="secao-titulo"><h2 id="titulo-board">Board</h2><span class="muted">${plural(dados.quantidadeEmAndamento, "demanda", "demandas")} em andamento</span></div>
    <div class="board-etapas">${colunasDoBoard(dados, agora)}</div>
  </section>`;
}
