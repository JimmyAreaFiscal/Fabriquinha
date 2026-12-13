/**
 * Aba Heatmap da página do projeto (F7 §4.4) no DOM: lê o heatmap, desenha a raiz com as funções puras de heatmap.ts e
 * desenha o conteúdo de cada pasta ou arquivo na primeira abertura dele. Não se atualiza sozinha: cada abertura relê o
 * git. Os testes de ponta a ponta (e2e/) a exercitam.
 */
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { Heatmap } from "../../../system/api/contrato/projeto.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, ErroDaApi } from "../../dom.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import { lerMesCorrenteDoProjeto } from "../projeto/projeto-montar.ts";
import { projetoNaoEncontrado } from "../projeto/projeto.ts";
import { conteudo, erroDoHeatmap, heatmapEmLeitura, paginaDoHeatmap } from "./heatmap.ts";

/** O mês corrente para o resumo do cabeçalho; se as métricas falham, o Heatmap segue com o cabeçalho sem o resumo. */
async function lerMesSemDerrubarOHeatmap(nome: string, signal: AbortSignal): Promise<MetricasDoMes | undefined> {
  try {
    return await lerMesCorrenteDoProjeto(nome, signal);
  } catch (erroDasMetricas) {
    if (signal.aborted) throw erroDasMetricas;
    return undefined;
  }
}

/** A página `/projects/:projeto/heatmap`; os ouvintes saem com `signal`, quando o Auditor sai dela. */
export async function montarHeatmap(main: HTMLElement, params: Parametros, signal: AbortSignal): Promise<void> {
  const nome = String(params.projeto);
  const projetos = await api<ProjetoListado[]>("/api/projetos", { signal });
  if (!projetos.some((p) => p.nome === nome)) {
    main.innerHTML = projetoNaoEncontrado(nome);
    return;
  }
  const mes = await lerMesSemDerrubarOHeatmap(nome, signal);
  main.innerHTML = heatmapEmLeitura(nome, mes);
  let heatmap: Heatmap;
  try {
    heatmap = await api<Heatmap>(`/api/projetos/${encodeURIComponent(nome)}/heatmap`, { signal });
  } catch (error_) {
    if (!(error_ instanceof ErroDaApi)) throw error_;
    main.innerHTML = erroDoHeatmap(nome, mes, error_.message);
    return;
  }
  main.innerHTML = paginaDoHeatmap(nome, mes, heatmap);
  main.addEventListener(
    "toggle",
    ({ target }) => {
      if (!(target instanceof HTMLDetailsElement) || !target.open || target.querySelector(".hm-filhos, .hm-detalhe"))
        return;
      const html = conteudo(heatmap.raiz, String(target.dataset.caminho), heatmap.raiz.alteracoes, heatmap.commits);
      target.insertAdjacentHTML("beforeend", html);
    },
    { capture: true, signal },
  );
}
