/**
 * Histórico (F7 §4.4) no DOM: lê as sessões terminadas com os filtros e desenha a lista com as funções puras de
 * historico.ts; cada linha é um link para a sessão. Não se atualiza sozinho: o que terminou fica terminado.
 */
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { api, avisar, elemento, mostrarErro } from "../../dom.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import { consulta, contagem, type Filtros, listaDoHistorico, paginaDoHistorico } from "./historico.ts";

const filtrosEntreVisitas: Filtros = { projeto: "", demanda: "", etapa: "" };

export async function montarHistorico(main: HTMLElement, _params: Parametros, signal: AbortSignal): Promise<void> {
  const projetos = await api<ProjetoListado[]>("/api/projetos", { signal });
  main.innerHTML = paginaDoHistorico(
    projetos.map((projeto) => projeto.nome),
    filtrosEntreVisitas,
  );
  const paginaDoHistoricoNoDom = elemento(".pagina-historico", HTMLElement);
  const lugarDaLista = elemento("[data-lista]", HTMLElement);
  const lugarDaContagem = elemento("[data-contagem]", HTMLElement);
  let numeroDoUltimoPedido = 0;

  async function carregarSessoesFiltradas(): Promise<void> {
    const numeroDestePedido = ++numeroDoUltimoPedido;
    const sessoesDaMaisAntiga = await api<SessaoDeDemanda[]>(`/api/sessoes?${consulta(filtrosEntreVisitas)}`, {
      signal,
    });
    if (numeroDestePedido !== numeroDoUltimoPedido) return;
    const sessoesDaMaisRecente = sessoesDaMaisAntiga.toReversed();
    lugarDaContagem.textContent = contagem(sessoesDaMaisRecente.length);
    lugarDaLista.innerHTML = listaDoHistorico(sessoesDaMaisRecente, agoraNoNavegador());
  }

  paginaDoHistoricoNoDom.addEventListener("input", (evento) => {
    const campo = evento.target;
    if (!(campo instanceof HTMLInputElement || campo instanceof HTMLSelectElement) || !campo.dataset.f) return;
    filtrosEntreVisitas[campo.dataset.f as keyof Filtros] = campo.value.trim();
    avisar();
    carregarSessoesFiltradas().catch(mostrarErro);
  });

  await carregarSessoesFiltradas();
}
