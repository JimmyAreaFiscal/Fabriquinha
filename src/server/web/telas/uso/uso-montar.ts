import type { InteracaoDoAuditor } from "../../../system/api/contrato/metricas.ts";
import { agoraNoNavegador } from "../../compartilhado/agora_no_navegador.ts";
import type { Parametros } from "../../compartilhado/caminhos.ts";
import { api, mostrarErro } from "../../dom.ts";
import type { ProjetoListado } from "../configuracao/configuracao.ts";
import { mesDe, periodoPadrao } from "../metricas/metricas.ts";
import { type AbaDoQueFoiMedido, type DadosDoUso, type EstadoDoUso, type OrdemDoFluxo, paginaDoUso } from "./uso.ts";

/** Os controles que voltam a ter o foco do teclado depois de um redesenho. */
const ATRIBUTOS_DOS_CONTROLES_FOCAVEIS = [
  "data-ordem-do-fluxo",
  "data-filtro",
  "data-padrao",
  "data-detalhes",
  "data-aba",
];

/** A página `/uso`; os ouvintes saem com `sinal`, quando o Auditor sai dela. */
export function montarUso(main: HTMLElement, _parametros: Parametros, sinal: AbortSignal): void {
  const mesAtual = mesDe(agoraNoNavegador());
  const { de, ate } = periodoPadrao(mesAtual);
  const estadoDoUso: EstadoDoUso = {
    projeto: "",
    de,
    ate,
    ordem: "fluxo",
    etapasAbertas: new Set(),
    detalhes: false,
    aba: "telas",
  };
  let dadosDoUso: DadosDoUso | undefined;
  let projetosCadastrados: Promise<ProjetoListado[]> | undefined;
  let ultimoPedido = 0;

  /** As Etapas que o Auditor abriu ou fechou na lista, que o navegador guarda no `<details>`. */
  const etapasAbertasNaPagina = (): Set<string> =>
    new Set(
      [...main.querySelectorAll<HTMLElement>("details[data-etapa][open]")].flatMap(
        (etapaAberta) => etapaAberta.dataset.etapa ?? [],
      ),
    );

  function desenhar(): void {
    if (!dadosDoUso) return;
    const controleComFoco = document.activeElement;
    const atributoDoControle =
      controleComFoco && main.contains(controleComFoco)
        ? ATRIBUTOS_DOS_CONTROLES_FOCAVEIS.find((atributo) => controleComFoco.hasAttribute(atributo))
        : undefined;
    const seletorDoControle =
      atributoDoControle && `[${atributoDoControle}="${controleComFoco?.getAttribute(atributoDoControle) ?? ""}"]`;
    main.innerHTML = paginaDoUso(dadosDoUso, estadoDoUso);
    if (seletorDoControle) main.querySelector<HTMLElement>(seletorDoControle)?.focus();
  }

  /** Relê o período; a resposta de um filtro já trocado de novo é descartada. */
  async function carregar(): Promise<void> {
    const meuPedido = ++ultimoPedido;
    const consulta = new URLSearchParams({ de: estadoDoUso.de, ate: estadoDoUso.ate });
    if (estadoDoUso.projeto) consulta.set("projeto", estadoDoUso.projeto);
    projetosCadastrados ??= api<ProjetoListado[]>("/api/projetos", { signal: sinal });
    const [projetos, interacao] = await Promise.all([
      projetosCadastrados,
      api<InteracaoDoAuditor>(`/api/metricas/interacao-do-auditor?${consulta.toString()}`, { signal: sinal }),
    ]);
    if (meuPedido !== ultimoPedido) return;
    estadoDoUso.etapasAbertas = etapasAbertasNaPagina();
    dadosDoUso = { projetos: projetos.map((projeto) => projeto.nome), interacao, atual: mesAtual };
    desenhar();
  }
  const recarregar = (): void => {
    carregar().catch(mostrarErro);
  };

  function aoClicar(evento: Event): void {
    const alvo = evento.target instanceof Element ? evento.target : null;
    const ordem = alvo?.closest<HTMLElement>("[data-ordem-do-fluxo]")?.dataset.ordemDoFluxo as OrdemDoFluxo | undefined;
    const aba = alvo?.closest<HTMLElement>("[data-aba]")?.dataset.aba as AbaDoQueFoiMedido | undefined;
    if (ordem) estadoDoUso.ordem = ordem;
    else if (aba) estadoDoUso.aba = aba;
    else if (alvo?.closest("[data-detalhes]")) estadoDoUso.detalhes = !estadoDoUso.detalhes;
    else if (alvo?.closest("[data-padrao]")) {
      Object.assign(estadoDoUso, periodoPadrao(mesAtual));
      recarregar();
      return;
    } else return;
    estadoDoUso.etapasAbertas = etapasAbertasNaPagina();
    desenhar();
  }

  function aoMudarFiltro(evento: Event): void {
    const seletor = evento.target;
    if (!(seletor instanceof HTMLSelectElement) || !seletor.dataset.filtro) return;
    estadoDoUso[seletor.dataset.filtro as "projeto" | "de" | "ate"] = seletor.value;
    recarregar();
  }

  main.addEventListener("click", aoClicar, { signal: sinal });
  main.addEventListener("change", aoMudarFiltro, { signal: sinal });
  recarregar();
}
