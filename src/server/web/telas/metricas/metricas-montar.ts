import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type {
  InteracaoDoAuditor,
  MetricasDasDemandas,
  MetricasDoMes,
  MetricasPorPersona,
} from "../../../system/api/contrato/metricas.ts";
import { api, mostrarErro } from "../../dom.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import {
  type AbaDosDetalhes,
  type Coluna,
  type DadosDasMetricas,
  dica,
  type EstadoDasMetricas,
  focoNoPeriodo,
  type Metrica,
  mesDe,
  paginaDeMetricas,
  periodoPadrao,
  proximaOrdem,
} from "./metricas.ts";

/** Os controles que voltam a ter o foco do teclado depois de um redesenho. */
const FOCAVEIS = [
  "data-mes",
  "data-metrica",
  "data-ordem",
  "data-tabela",
  "data-filtro",
  "data-padrao",
  "data-detalhes",
  "data-aba",
];

/** A página `/metrics`; os ouvintes saem com `signal`, quando o Auditor sai dela. */
export function montarMetricas(main: HTMLElement, _params: Parametros, signal: AbortSignal): void {
  const atual = mesDe(agoraNoNavegador());
  const estado: EstadoDasMetricas = {
    projeto: "",
    ...periodoPadrao(atual),
    metrica: "custo",
    ordem: ["custo", -1],
    tabela: false,
    detalhes: false,
    aba: "etapa",
  };
  let dados: DadosDasMetricas | undefined;
  let projetos: Promise<ProjetoListado[]> | undefined;
  let pedido = 0;

  function desenhar(): void {
    if (!dados) return;
    const ativo = document.activeElement;
    const chave = ativo && main.contains(ativo) ? FOCAVEIS.find((a) => ativo.hasAttribute(a)) : undefined;
    const seletor = chave && `[${chave}="${ativo?.getAttribute(chave) ?? ""}"]`;
    main.innerHTML = paginaDeMetricas(dados, estado);
    if (seletor) main.querySelector<HTMLElement>(seletor)?.focus();
  }

  /** Relê o período; a resposta de um filtro já trocado de novo é descartada. */
  async function carregar(): Promise<void> {
    const meu = ++pedido;
    const q = new URLSearchParams({ de: estado.de, ate: estado.ate });
    if (estado.projeto) q.set("projeto", estado.projeto);
    projetos ??= api<ProjetoListado[]>("/api/projetos", { signal });
    const [lista, meses, { demandas, total: totalDasDemandas }, interacao, personas] = await Promise.all([
      projetos,
      api<MetricasDoMes[]>(`/api/metricas?${q.toString()}`, { signal }),
      api<MetricasDasDemandas>(`/api/metricas/demandas?${q.toString()}`, { signal }),
      api<InteracaoDoAuditor>(`/api/metricas/interacao-do-auditor?${q.toString()}`, { signal }),
      api<MetricasPorPersona>(`/api/metricas/personas?${q.toString()}`, { signal }),
    ]);
    if (meu !== pedido) return;
    dados = { projetos: lista.map((p) => p.nome), meses, demandas, interacao, personas, totalDasDemandas, atual };
    desenhar();
  }
  const recarregar = (): void => {
    carregar().catch(mostrarErro);
  };

  function aoClicar(evento: Event): void {
    const alvo = evento.target instanceof Element ? evento.target : null;
    const mes = alvo?.closest<HTMLElement>("[data-mes]")?.dataset.mes;
    const metrica = alvo?.closest<HTMLElement>("[data-metrica]")?.dataset.metrica as Metrica | undefined;
    const ordem = alvo?.closest<HTMLElement>("[data-ordem]")?.dataset.ordem as Coluna | undefined;
    const aba = alvo?.closest<HTMLElement>("[data-aba]")?.dataset.aba as AbaDosDetalhes | undefined;
    if (mes) estado.foco = mes;
    else if (metrica) estado.metrica = metrica;
    else if (ordem) estado.ordem = proximaOrdem(estado.ordem, ordem);
    else if (aba) estado.aba = aba;
    else if (alvo?.closest("[data-detalhes]")) estado.detalhes = !estado.detalhes;
    else if (alvo?.closest("[data-tabela]")) estado.tabela = !estado.tabela;
    else if (alvo?.closest("[data-padrao]")) {
      Object.assign(estado, periodoPadrao(atual));
      recarregar();
      return;
    } else return;
    desenhar();
  }

  function aoMudar(evento: Event): void {
    const seletor = evento.target;
    if (!(seletor instanceof HTMLSelectElement) || !seletor.dataset.filtro) return;
    const campo = seletor.dataset.filtro as "projeto" | "de" | "ate";
    estado[campo] = seletor.value;
    estado.foco = focoNoPeriodo(estado);
    recarregar();
  }

  /** A dica do mês sob o ponteiro ou com o foco do teclado, montada com `textContent`, logo acima da coluna dele. */
  function mostrarDica(evento: Event): void {
    const caixa = main.querySelector<HTMLElement>("[data-dica]");
    const coluna = evento.target instanceof Element ? evento.target.closest<HTMLElement>(".coluna-do-mes") : null;
    if (!caixa) return;
    if (!dados || !coluna?.dataset.mes) {
      caixa.hidden = true;
      return;
    }
    const { titulo, linhas } = dica(dados.meses, estado, coluna.dataset.mes);
    const t = document.createElement("div");
    t.className = "t";
    t.textContent = titulo;
    caixa.replaceChildren(
      t,
      ...linhas.map(([cor, valor, nome]) => {
        const l = document.createElement("div");
        l.className = "l";
        const i = document.createElement("i");
        i.style.background = cor;
        const b = document.createElement("b");
        b.textContent = valor;
        const s = document.createElement("span");
        s.textContent = nome;
        l.append(i, b, s);
        return l;
      }),
    );
    caixa.hidden = false;
    const daColuna = coluna.getBoundingClientRect();
    const topoDaBarra = coluna.querySelector(".barra-do-mes")?.getBoundingClientRect().top ?? daColuna.bottom;
    const esquerda = daColuna.left + daColuna.width / 2 - caixa.offsetWidth / 2;
    caixa.style.left = `${String(Math.max(8, Math.min(esquerda, innerWidth - caixa.offsetWidth - 8)))}px`;
    caixa.style.top = `${String(Math.max(8, topoDaBarra - caixa.offsetHeight - 10))}px`;
  }

  function esconderDica(): void {
    const caixa = main.querySelector<HTMLElement>("[data-dica]");
    if (caixa) caixa.hidden = true;
  }

  main.addEventListener("click", aoClicar, { signal });
  main.addEventListener("change", aoMudar, { signal });
  main.addEventListener("pointerover", mostrarDica, { signal });
  main.addEventListener("focusin", mostrarDica, { signal });
  main.addEventListener("focusout", esconderDica, { signal });
  main.addEventListener("pointerleave", esconderDica, { signal });
  recarregar();
}
