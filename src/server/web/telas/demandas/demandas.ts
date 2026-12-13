/**
 * O quadro das demandas do projeto: o trabalho ativo e um cartão por demanda. Função pura que devolve HTML; a página de
 * cada demanda fica em `pagina-da-demanda.ts`.
 */
import { aparenciaDoEstado, rotuloDaEtapa } from "../../apresentacao/etapas.ts";
import type { BoardDeDemandas } from "../../../system/api/contrato/demanda.ts";
import {
  caminhoDaDemanda,
  escapar,
  pilulaDoEstadoDoTicket,
  rotuloDoEstadoDoTicket,
} from "../../apresentacao/render.ts";
import { pilulaDaPendencia, ROTULO_DO_TIPO_DE_PENDENCIA } from "../inicio/inicio.ts";
import { linkExterno, pilula } from "./andamento-da-demanda.ts";

export { pilula };
export { pagina } from "./pagina-da-demanda.ts";

type DemandaDoBoard = BoardDeDemandas["demandas"][number];

const rodada = (r: DemandaDoBoard["rodadas"][number]): string => {
  const pr = r.pr ? ` ${linkExterno(r.pr.url, `PR #${escapar(r.pr.id)}`)}` : "";
  return `<li><span class="id">${escapar(r.ref)}</span> ${pilula(aparenciaDoEstado(r.estado))}${pr}</li>`;
};

function cartao(d: DemandaDoBoard, todas: readonly DemandaDoBoard[]): string {
  const marcas = [
    ...d.pendencias.map(
      (p) =>
        `<span class="pill ${pilulaDaPendencia(p)}">aguarda você · ${ROTULO_DO_TIPO_DE_PENDENCIA[p.tipo].marca} · ${escapar(p.item)}</span>`,
    ),
    ...d.bloqueios.map((b) => {
      const titulo = todas.find((o) => o.id === b.demanda_id)?.titulo;
      const partes = [b.demanda_id, ...(titulo === undefined ? [] : [titulo]), aparenciaDoEstado(b.estado)[0]];
      return `<span class="pill pill-neutro">bloqueada por ${partes.map(escapar).join(" · ")}</span>`;
    }),
  ];
  return `<article class="cartao dm-cartao${d.pendencias.length > 0 ? " aguarda" : ""}">
    <div class="cartao-topo"><span class="id">${escapar(d.id)}</span><span class="tag">${escapar(d.projeto)}</span></div>
    <h3 class="cartao-titulo">${escapar(d.titulo)}</h3>
    <div>${pilula(aparenciaDoEstado(d.estado))}</div>
    ${d.rodadas.length > 0 ? `<ul class="dm-rodadas">${d.rodadas.map(rodada).join("")}</ul>` : ""}
    ${marcas.length > 0 ? `<div class="cartao-marcas">${marcas.join("")}</div>` : ""}
    <a class="link dm-abrir" href="${caminhoDaDemanda(d.id)}">abrir a demanda →</a>
  </article>`;
}

export function quadro({ demandas, trabalho }: BoardDeDemandas): string {
  const ativo = trabalho.map(
    (t) =>
      `<li><span class="id">${escapar(t.ref)}</span> ${rotuloDaEtapa(t.etapa)}${t.rodada === undefined ? "" : ` · rodada <span class="id">${escapar(t.rodada)}</span>`} <span class="pill ${pilulaDoEstadoDoTicket("em_execucao", t.pi_ativo)}">${rotuloDoEstadoDoTicket("em_execucao", t.pi_ativo)}</span></li>`,
  );
  return `<div class="cabeca-pagina"><h1>Demandas</h1></div>
  <section class="bloco bloco-aguarda" aria-labelledby="titulo-trabalho">
    <div class="secao-titulo"><h2 id="titulo-trabalho">Trabalho ativo</h2></div>
    ${ativo.length > 0 ? `<ul class="dm-trabalho">${ativo.join("")}</ul>` : '<p class="muted vazio">Não há trabalho em andamento.</p>'}
  </section>
  <section class="bloco" aria-labelledby="titulo-demandas">
    <div class="secao-titulo"><h2 id="titulo-demandas">Demandas</h2></div>
    ${demandas.length > 0 ? `<div class="dm-grade">${demandas.map((d) => cartao(d, demandas)).join("")}</div>` : '<p class="muted vazio">Nenhuma demanda em andamento.</p>'}
  </section>`;
}
