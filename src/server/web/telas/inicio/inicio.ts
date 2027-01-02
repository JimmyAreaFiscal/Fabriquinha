import type { CondicaoDeRetomada, EtapaTicket, TipoPendencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type {
  CartaoDoBoard,
  DadosDoInicio,
  ProblemaPosEncerramentoDoInicio,
  SessaoRodando,
} from "../../../system/api/contrato/inicio.ts";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { PendenciaDoInicio, PrevisaoAteOGate, PrevisaoDoFim } from "../../../system/api/contrato/demanda.ts";
import type { MotivoDeRecusaEmJson, RecusaDoDespacho } from "../../../system/api/contrato/despacho.ts";
import {
  caminhoDaDemanda,
  caminhoDaSessao,
  escapar,
  ha,
  hora,
  duracao,
  MODO_DA_SESSAO,
  nomeDoEstadoDoTicket,
  plural,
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

/** Cada tipo de Pendência: o título do cartão, a marca no board e o botão que leva aonde se resolve. */
/** @testes o teste confere os oito tipos; as outras telas das Pendências o importam */
export const ROTULO_DO_TIPO_DE_PENDENCIA: Record<TipoPendencia, { titulo: string; marca: string; acao: string }> = {
  gate_humano: { titulo: "Gate", marca: "gate", acao: "Decidir" },
  item_bloqueado: { titulo: "Bloqueado", marca: "bloqueado", acao: "Reabrir o ticket" },
  retomada_automatica: { titulo: "Volta sozinho", marca: "volta sozinho", acao: "Reabrir o ticket" },
  dialogo_do_agente: { titulo: "Diálogo do agente", marca: "diálogo", acao: "Responder" },
  revisao_parada: { titulo: "Revisão parada", marca: "revisão parada", acao: "Ver a demanda" },
  acao_externa: { titulo: "Ação externa", marca: "ação externa", acao: "Integrar o PR" },
  resposta_a_comentario: { titulo: "Resposta a comentário", marca: "comentário do PR", acao: "Decidir a resposta" },
  despacho_parado: { titulo: "Despacho parado", marca: "despacho parado", acao: "Executar" },
};

type CorDaPendencia = "verde" | "amarela" | "vermelha";

const TIPOS_DE_ERRO: ReadonlySet<TipoPendencia> = new Set(["item_bloqueado", "revisao_parada", "despacho_parado"]);

const COR_DA_FASE: Record<PendenciaDoInicio["fase"], CorDaPendencia> = {
  demanda: "verde",
  planejamento: "verde",
  desenvolvimento: "amarela",
  encerramento: "vermelha",
};

/**
 * A cor da Pendência em toda tela: vermelho para erro e encerramento da demanda; senão, a da fase em que ela está. O que
 * volta sozinho não é erro: no encerramento fica amarelo.
 */
/** @testes o teste confere a cor de cada tipo e fase; a produção a usa pelo cartão e por `pilulaDaPendencia` */
export const corDaPendencia = (p: Pick<PendenciaDoInicio, "tipo" | "fase">): CorDaPendencia => {
  if (p.tipo === "retomada_automatica" && p.fase === "encerramento") return "amarela";
  return TIPOS_DE_ERRO.has(p.tipo) ? "vermelha" : COR_DA_FASE[p.fase];
};

/** A classe da marca "aguarda você · …" da Pendência, com a cor dela. */
export const pilulaDaPendencia = (p: Pick<PendenciaDoInicio, "tipo" | "fase">): string => `pill-${corDaPendencia(p)}`;

const QUANDO_VOLTA: Record<CondicaoDeRetomada, string> = {
  proximo_ciclo: "no próximo ciclo",
  proximo_ciclo_com_outro_provedor: "no próximo ciclo, com outro provedor",
  conjunto_do_docker: "quando o conjunto do Docker for conferido",
  despacho_religado: "quando o despacho for religado",
};

/** Quando o ticket falho volta sozinho: o horário previsto ou a condição que falta. */
export const textoDaRetomada = ({ volta_em, condicao }: Pick<PendenciaDoInicio, "volta_em" | "condicao">): string =>
  `Volta sozinho ${volta_em === undefined ? QUANDO_VOLTA[condicao ?? "proximo_ciclo"] : `às ${hora(volta_em)}`}`;

/** O motivo da Pendência em texto puro, com quando o ticket volta antes dele. */
export const motivoDaPendencia = (p: Pick<PendenciaDoInicio, "tipo" | "motivo" | "volta_em" | "condicao">): string =>
  p.tipo === "retomada_automatica" ? `${textoDaRetomada(p)} · ${p.motivo}` : p.motivo;

/** O texto de cada tipo de `MotivoDeRecusa`: por que o item não foi despachado. O `tsc` exige todos os tipos. */
const ROTULO_DO_MOTIVO_DE_RECUSA: {
  [Tipo in MotivoDeRecusaEmJson["tipo"]]: (motivo: Extract<MotivoDeRecusaEmJson, { tipo: Tipo }>) => string;
} = {
  limite_de_paralelismo: (m) => `Limite de paralelismo cheio: ${String(m.em_uso)} de ${String(m.limite)} em uso`,
  dependencia_pendente: (m) => `Aguarda ${m.aguarda.join(", ")}`,
  aguarda_merge_da_predecessora: (m) => `Aguarda o merge do PR final da ${m.aguarda.join(", ")}`,
  gate_aguardando: (m) => `Aguarda a ${rotuloDoGate(m.gate)}`,
  ocupado: (m) => `Ocupado por ${m.por}`,
  bloqueado: (m) => `Bloqueado: ${m.motivo}`,
  retomada_automatica: (m) => [textoDaRetomada(m), ...(m.motivo === undefined ? [] : [m.motivo])].join(" · "),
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

/** O verbo da Pendência de gate em cada fase, como a lista "Para você" o mostra. */
const DECISAO_DO_GATE_NA_FASE: Record<PendenciaDoInicio["fase"], string> = {
  demanda: "Aprovar demanda",
  planejamento: "Aprovar planejamento",
  desenvolvimento: "Decidir rodada",
  encerramento: "Decidir encerramento",
};

/** O que falta fazer na Pendência: o gate pela fase, o merge com o número do PR (quando o motivo o traz) e, nos outros tipos, a ação do tipo. */
function oQueFaltaFazer(pendencia: PendenciaDoInicio): string {
  if (pendencia.tipo === "gate_humano") return DECISAO_DO_GATE_NA_FASE[pendencia.fase];
  const numeroDoPr = pendencia.tipo === "acao_externa" ? /#\d+/.exec(pendencia.motivo)?.[0] : undefined;
  if (numeroDoPr) return `Integrar PR ${numeroDoPr}`;
  return ROTULO_DO_TIPO_DE_PENDENCIA[pendencia.tipo].acao;
}

/** Os tipos cujo motivo diz algo que a ação não diz (a pergunta do agente, a falha, a revisão rejeitada). */
const TIPOS_COM_MOTIVO_A_LER: ReadonlySet<TipoPendencia> = new Set([
  "item_bloqueado",
  "retomada_automatica",
  "dialogo_do_agente",
  "revisao_parada",
]);

/** Há quanto tempo a Pendência espera, na maior medida inteira: agora, há 5 min, há 3 h, há 4 dias. */
function esperaDesde(desde: string, agora: number): string {
  const minutos = Math.floor((agora - Date.parse(desde)) / 60_000);
  if (minutos < 1) return "agora";
  if (minutos < 60) return `há ${String(minutos)} min`;
  const horas = Math.floor(minutos / 60);
  if (horas < 24) return `há ${String(horas)} h`;
  return `há ${plural(Math.floor(horas / 24), "dia", "dias")}`;
}

const SETA_PARA_A_DIREITA =
  '<svg class="seta" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/** Linha de uma Pendência em "Para você": a linha inteira abre o chat da sessão ou a página da demanda, onde se resolve. */
function linhaDaPendencia(pendencia: PendenciaDoInicio, agora: number): string {
  const destino =
    pendencia.sessao === undefined ? caminhoDaDemanda(pendencia.demanda) : caminhoDaSessao(pendencia.sessao);
  const contexto = [
    escapar(pendencia.projeto),
    ...(TIPOS_COM_MOTIVO_A_LER.has(pendencia.tipo) ? [escapar(motivoDaPendencia(pendencia))] : []),
    ...(pendencia.destrava > 0 ? [`destrava ${String(pendencia.destrava)}`] : []),
    esperaDesde(pendencia.desde, agora),
  ].join(" · ");
  return `<a class="linha-da-lista pendencia ${corDaPendencia(pendencia)}" href="${destino}">
    <span class="pendencia-ponto" aria-hidden="true"></span>
    <span class="id pendencia-item">${escapar(pendencia.item)}</span>
    <span class="pendencia-texto"><span class="pendencia-titulo">${escapar(pendencia.titulo)}</span><span class="pendencia-contexto">${contexto}</span></span>
    <span class="pendencia-acao">${escapar(oQueFaltaFazer(pendencia))}</span>
    ${SETA_PARA_A_DIREITA}
  </a>`;
}

/** Linha de um agente trabalhando: o ticket, o título da demanda e a etapa; abre o chat da sessão, e o que o agente faz fica no `title`. */
function linhaDaSessaoRodando(sessaoRodando: SessaoRodando): string {
  const fazendo = sessaoRodando.fazendo === undefined ? "" : ` title="${escapar(sessaoRodando.fazendo)}"`;
  return `<a class="rodando-linha" href="${caminhoDaSessao(sessaoRodando.sessao)}"${fazendo}>
    <span class="rodando-ponto" aria-hidden="true"></span>
    <span class="id">${escapar(sessaoRodando.ticket)}</span>
    <span class="rodando-titulo">${escapar(sessaoRodando.titulo)}</span>
    <span class="rodando-etapa">${nomeDaEtapa(sessaoRodando.etapa)}</span>
  </a>`;
}

/** Linha de um item parado: o ticket e o motivo de o Despacho não o ter despachado; abre a página da demanda. */
function linhaDoItemParado({ item, motivo }: RecusaDoDespacho): string {
  const demanda = item.replace(/\..*/, "");
  return `<a class="rodando-linha parado" href="${caminhoDaDemanda(demanda)}">
    <span class="rodando-ponto" aria-hidden="true"></span>
    <span class="id">${escapar(item)}</span>
    <span class="rodando-titulo">${escapar(textoDoMotivoDeRecusa(motivo))}</span>
    <span class="rodando-etapa">parado</span>
  </a>`;
}

const ROTULO_DO_PASSO_DO_PROBLEMA = {
  check_final: "check final",
  integracao: "integração",
  limpeza: "limpeza",
  manual: "registro manual",
} as const;

/** Linha de uma demanda que voltou depois do encerramento: reaberta (com o passo do problema) ou travada (com o motivo); abre a página da demanda. */
function linhaDoProblemaPosEncerramento(problema: ProblemaPosEncerramentoDoInicio): string {
  const [situacao, detalhe] =
    problema.situacao === "reaberta"
      ? ["reaberta", `problema no passo ${ROTULO_DO_PASSO_DO_PROBLEMA[problema.passo]}`]
      : ["travada no encerramento", problema.motivo];
  return `<a class="rodando-linha problema-linha" href="${caminhoDaDemanda(problema.demanda)}">
    <span class="rodando-ponto problema-ponto" aria-hidden="true"></span>
    <span class="id">${escapar(problema.demanda)}</span>
    <span class="problema-texto">
      <span class="problema-titulo">${escapar(problema.titulo)}</span>${
        detalhe === undefined
          ? ""
          : `
      <span class="problema-detalhe muted">${escapar(detalhe)}</span>`
      }
    </span>
    <span class="problema-situacao">${situacao}</span>
  </a>`;
}

/** O bloco "Problemas pós-encerramento": uma linha por demanda reaberta ou travada; sem nenhuma, o bloco não aparece. */
function blocoDosProblemasPosEncerramento(problemas: readonly ProblemaPosEncerramentoDoInicio[]): string {
  if (problemas.length === 0) return "";
  return `<section class="inicio-problemas" aria-labelledby="titulo-problemas">
    <div class="secao-titulo"><h2 id="titulo-problemas">Problemas pós-encerramento</h2><span class="muted">${plural(problemas.length, "demanda", "demandas")}</span></div>
    <div class="problemas-lista">${problemas.map(linhaDoProblemaPosEncerramento).join("")}</div>
  </section>`;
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
  const inicio = previsao.inicia_em ? `começa em ${hora(previsao.inicia_em)} · ` : "";
  return `${inicio}<span class="tag tag-gate">${escapar(previsao.gate)}</span> ${escapar(textoDaPrevisao(previsao.restante_ms, previsao.chega_em))}`;
}

/** O fim da demanda e quando chega, ou `sem previsão` com o motivo. */
export function frasePrevisaoDoFim(fim: PrevisaoDoFim): string {
  return "sem_previsao" in fim ? frasePrevisaoAteOGate(fim) : escapar(textoDaPrevisao(fim.restante_ms, fim.chega_em));
}

function linhaDaPrevisao({
  demanda,
  projeto,
  titulo,
  previsao,
}: DadosDoInicio["previsao"]["demandas"][number]): string {
  return `<div class="linha-previsao"><a class="link id" href="${caminhoDaDemanda(demanda)}">${escapar(demanda)}</a> <span class="tag">${escapar(projeto)}</span> <span>${escapar(titulo)}</span> ${frasePrevisaoAteOGate(previsao)}${"fim" in previsao ? ` <span class="previsao-fim">encerra ${frasePrevisaoDoFim(previsao.fim)}</span>` : ""}</div>`;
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

const FORMATO_DO_MES_POR_EXTENSO = new Intl.DateTimeFormat("pt-BR", { month: "long", timeZone: "UTC" });

/** O resumo do mês numa linha (`Dezembro · US$ 292,95 · 17 demandas concluídas`), que leva às Métricas. */
function resumoDoMes(metricasDoMes: MetricasDoMes): string {
  const nome = FORMATO_DO_MES_POR_EXTENSO.format(Date.parse(`${metricasDoMes.mes}-01T12:00:00Z`));
  return `<a class="inicio-mes" href="/metrics" title="Ver as Métricas">${nome.charAt(0).toUpperCase()}${nome.slice(1)} · ${escapar(metricasDoMes.total.textoDoCusto)} · ${plural(metricasDoMes.demandas.concluidas, "demanda concluída", "demandas concluídas")}</a>`;
}

/** Quantos itens esperam e há quanto tempo espera o mais antigo; sem nenhum, que nada aguarda. */
function resumoDaEspera(aguarda: readonly PendenciaDoInicio[], agora: number): string {
  const desdeDoMaisAntigo = aguarda
    .map((pendencia) => pendencia.desde)
    .sort((primeiroInstante, segundoInstante) => Date.parse(primeiroInstante) - Date.parse(segundoInstante))[0];
  if (desdeDoMaisAntigo === undefined) return "Nada aguarda você agora.";
  const espera = esperaDesde(desdeDoMaisAntigo, agora);
  return `${plural(aguarda.length, "item", "itens")} · o mais antigo ${espera === "agora" ? "chegou agora" : `espera ${espera}`}`;
}

/** "Agentes trabalhando": as sessões que rodam e os itens que o Despacho deixou parados, em duas colunas. */
function agentesTrabalhando(rodando: readonly SessaoRodando[], recusas: readonly RecusaDoDespacho[]): string {
  const parados = recusas.length > 0 ? ` · ${plural(recusas.length, "parado", "parados")}` : "";
  const linhas = [...rodando.map(linhaDaSessaoRodando), ...recusas.map(linhaDoItemParado)].join("");
  return `<section class="inicio-agentes" aria-labelledby="titulo-agentes">
    <div class="secao-titulo"><h2 id="titulo-agentes">Agentes trabalhando</h2><span class="muted">${String(rodando.length)} em andamento${parados}</span></div>
    ${linhas ? `<div class="agentes-grade">${linhas}</div>` : '<p class="muted vazio">Nenhuma sessão rodando.</p>'}
  </section>`;
}

const SETA_DO_RECOLHIDO =
  '<svg class="seta" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';

/** O board, recolhido: abre pelo título e mostra as demandas em andamento nas colunas por estado. */
function boardRecolhido(dadosDoInicio: DadosDoInicio, agora: number, aberto: boolean): string {
  return `<section class="inicio-board" aria-labelledby="titulo-board">
    <details data-board${aberto ? " open" : ""}>
      <summary>${SETA_DO_RECOLHIDO}<h2 id="titulo-board">Board</h2><span class="muted">${plural(dadosDoInicio.quantidadeEmAndamento, "demanda", "demandas")} em andamento</span></summary>
      <div class="board-etapas">${colunasDoBoard(dadosDoInicio, agora)}</div>
    </details>
  </section>`;
}

/**
 * A página `/home`: o que espera o Auditor ("Para você", na ordem da API: por demandas destravadas, depois da espera mais
 * antiga), o mês numa linha, os agentes trabalhando e o board recolhido (aberto quando `boardAberto`).
 */
export function inicio(
  dadosDoInicio: DadosDoInicio,
  agora: number,
  recusas: readonly RecusaDoDespacho[],
  boardAberto = false,
): string {
  const { aguarda } = dadosDoInicio;
  const pendencias =
    aguarda.length > 0
      ? `<section class="lista-de-linhas inicio-pendencias" aria-label="Itens que esperam você">${aguarda.map((pendencia) => linhaDaPendencia(pendencia, agora)).join("")}</section>`
      : "";
  return `<div class="inicio">
  <header class="inicio-cabeca">
    <div><h1>Para você</h1><p class="inicio-espera">${resumoDaEspera(aguarda, agora)}</p></div>
    ${resumoDoMes(dadosDoInicio.mes)}
  </header>
  ${pendencias}
  ${blocoDosProblemasPosEncerramento(dadosDoInicio.problemasPosEncerramento)}
  ${agentesTrabalhando(dadosDoInicio.rodando, recusas)}
  ${blocoDaPrevisao(dadosDoInicio.previsao)}
  ${boardRecolhido(dadosDoInicio, agora, boardAberto)}
  </div>`;
}
