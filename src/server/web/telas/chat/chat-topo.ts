import { rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import { diaMes, duracao, escapar, hora, MODO_DA_SESSAO, rotuloDoModelo } from "../../apresentacao/render.ts";
import { motivoDaPendencia, ROTULO_DO_TIPO_DE_PENDENCIA, textoDaRetomada } from "../inicio/inicio.ts";
import { type Cabecalho, type CabecalhoDaDemanda, caminhoDaPaginaDaDemanda, rotuloDaExecucao } from "./chat.ts";

/** O estado da sessão (F4 §5.2) como etiqueta: azul rodando, âmbar aguardando, vermelho na falha. */
/** @testes função pura da tela, testada sem montar o DOM */
export function etiquetaDoEstado({
  estado,
  pendencia,
  dialogos,
}: Pick<Cabecalho["sessao"], "estado" | "pendencia" | "dialogos">): string {
  if (estado === "rodando") return '<span class="pill pill-rodando">rodando</span>';
  if (estado === "terminada") return '<span class="pill pill-neutro">terminada</span>';
  const tipo = pendencia?.tipo;
  const classe = tipo === "item_bloqueado" ? "pill-falha" : "pill-aguarda";
  const marcaDaConversa = dialogos.length > 0 ? "diálogo" : "conversa";
  const marcaDoTipo = tipo ? ROTULO_DO_TIPO_DE_PENDENCIA[tipo].marca : "";
  const marcas: Record<string, string> = {
    item_bloqueado: "falha",
    dialogo_do_agente: marcaDaConversa,
    ...(pendencia?.tipo === "retomada_automatica" && {
      retomada_automatica: textoDaRetomada(pendencia).replace("Volta", "volta"),
    }),
  };
  return `<span class="pill ${classe}">aguarda você · ${marcas[String(tipo)] ?? marcaDoTipo}</span>`;
}

const ICONE_DOS_DETALHES =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>';

const BOTAO_DE_ENCERRAR = '<button type="button" class="btn btn-fantasma" data-encerrar>Encerrar a conversa</button>';

const botaoDosDetalhes = (detalhesAbertos: boolean): string =>
  `<button type="button" class="btn btn-icone botao-dos-detalhes" data-alternar-detalhes aria-controls="detalhes-da-sessao" aria-expanded="${String(detalhesAbertos)}" aria-label="Detalhes da sessão" title="Detalhes da sessão">${ICONE_DOS_DETALHES}</button>`;

/** A conversa parada espera o usuário, e não uma Pendência: o rótulo dela é sempre "conversa". */
function etiquetaDaConversa(sessao: Cabecalho["sessao"]): string {
  if (sessao.estado !== "aguardando_humano") return etiquetaDoEstado(sessao);
  return '<span class="pill pill-aguarda">aguarda você · conversa</span>';
}

/**
 * O topo da sessão: a Etapa, a demanda e o ticket, o estado, **Abrir a demanda** e o botão que mostra os detalhes,
 * marcado como aberto ou fechado; na conversa com a persona, o nome dela, o estado e **Abrir a persona**.
 */
export function topoDaSessao(cabecalho: Cabecalho, detalhesAbertos: boolean): string {
  if (cabecalho.origem === "persona") {
    return (
      `<div class="identificacao-da-sessao"><h1>${escapar(cabecalho.persona.nome)}</h1>${etiquetaDaConversa(cabecalho.sessao)}</div>` +
      (cabecalho.sessao.estado === "terminada" ? "" : BOTAO_DE_ENCERRAR) +
      `<a class="btn btn-fantasma" href="/personas/${String(cabecalho.persona.id)}">Abrir a persona</a>${botaoDosDetalhes(detalhesAbertos)}`
    );
  }
  const paginaDaDemanda = caminhoDaPaginaDaDemanda(cabecalho.demanda);
  return (
    `<div class="identificacao-da-sessao"><h1>${escapar(rotuloDaEtapa(cabecalho.etapa))}</h1>` +
    `<a class="enderecos-da-sessao" href="${paginaDaDemanda}">${escapar(cabecalho.demanda)} · ${escapar(cabecalho.ticket)}</a>` +
    `${etiquetaDoEstado(cabecalho.sessao)}</div>` +
    `<a class="btn btn-fantasma" href="${paginaDaDemanda}">Abrir a demanda</a>${botaoDosDetalhes(detalhesAbertos)}`
  );
}

/** As Pendências da demanda que o servidor mandou no cabeçalho: tipo pelo rótulo da tabela, item e motivo. */
function pendenciasDaDemanda({ pendencias }: Pick<CabecalhoDaDemanda, "pendencias">): string {
  if (pendencias.length === 0) return "";
  const itens = pendencias.map(
    (pendencia) =>
      `<li class="pendencia-do-chat" data-tipo="${pendencia.tipo}" data-item="${escapar(pendencia.item)}">` +
      `<span class="tag">${ROTULO_DO_TIPO_DE_PENDENCIA[pendencia.tipo].titulo}</span> <span class="id">${escapar(pendencia.item)}</span> ` +
      `<span class="muted">${escapar(motivoDaPendencia(pendencia))}</span></li>`,
  );
  return `<section class="pendencias-da-sessao"><h2>Aguarda você</h2><ul>${itens.join("")}</ul></section>`;
}

const linhaDoDetalhe = (rotulo: string, valorDoDetalhe: string): string =>
  `<dt>${rotulo}</dt><dd>${valorDoDetalhe}</dd>`;

/** O modo e quando a primeira execução começou: "interativa · 07/12, 14:42". */
function modoDaSessao(cabecalho: Cabecalho): string {
  const modo = MODO_DA_SESSAO[cabecalho.sessao.modo];
  const [primeira] = cabecalho.execucoes;
  return primeira ? `${modo} · ${diaMes(primeira.inicio)}, ${hora(primeira.inicio)}` : modo;
}

/** A execução atual e o tempo dela: "14:42 a 14:46 · 4 min", ou "desde 14:42" enquanto não acabou. */
function execucaoDaSessao(cabecalho: Cabecalho): string {
  const atual = cabecalho.execucoes.find((execucao) => execucao.id === cabecalho.sessao.execucao);
  const rotulo = `<span class="id">${rotuloDaExecucao(cabecalho.sessao.execucao)}</span>`;
  if (!atual) return rotulo;
  const tempo = atual.fim
    ? `${hora(atual.inicio)} a ${hora(atual.fim)} · ${duracao(Date.parse(atual.fim) - Date.parse(atual.inicio))}`
    : `desde ${hora(atual.inicio)}`;
  return `${rotulo}<span class="muted">${tempo}</span>`;
}

/**
 * O painel de detalhes da sessão: modo, modelo, esforço, rodada e execução, as Pendências da demanda e **Exportar a
 * conversa** (F4 §6.8).
 */
export function detalhesDaSessao(cabecalho: Cabecalho, modelo: string): string {
  const esforco = cabecalho.execucoes.find((execucao) => execucao.id === cabecalho.sessao.execucao)?.configuracao_agente
    ?.effort;
  return (
    `<dl class="dados-da-sessao">${linhaDoDetalhe("Modo", modoDaSessao(cabecalho))}${linhaDoDetalhe("Modelo", rotuloDoModelo(modelo))}` +
    (esforco ? linhaDoDetalhe("Esforço", esforco) : "") +
    (cabecalho.origem === "persona" || cabecalho.rodada === undefined
      ? ""
      : linhaDoDetalhe("Rodada", `<span class="id">${escapar(cabecalho.rodada)}</span>`)) +
    `${linhaDoDetalhe("Execução", execucaoDaSessao(cabecalho))}</dl>${cabecalho.origem === "persona" ? "" : pendenciasDaDemanda(cabecalho)}` +
    `<a class="link exportar-a-conversa" href="/api/sessoes/${encodeURIComponent(cabecalho.sessao.sessao)}/historico.md" download>Exportar a conversa</a>`
  );
}
