/**
 * Entrada do cliente (F7 §4.4): escolhe a página pelo caminho, troca de página pela History API sem recarregar (os
 * links são `<a href>` de verdade, que também abrem em outra aba) e desenha o menu lateral com quem aguarda e os
 * projetos cadastrados. As Etapas do SDLC vêm da API antes da primeira página: as telas as desenham sem citá-las pelo
 * nome.
 */
import type { ProjetoCadastrado } from "../system/api/contrato/configuracao.ts";
import type { EtapasDoSdlc } from "../system/api/contrato/etapas.ts";
import type { QuantidadeDePendencias } from "../system/api/contrato/inicio.ts";
import type { Parametros } from "./compartilhado/caminhos.ts";
import { medirVisita } from "./compartilhado/medicao.ts";
import { alternarTema, caminhoDoIconeDaMarca, type Tema } from "./compartilhado/tema.ts";
import { gerarIdDaVisita, iniciarVisitas } from "./compartilhado/visitas.ts";
import { type Pagina, rotear } from "./caminhos.ts";
import { definirEtapasDoSdlc } from "./apresentacao/etapas.ts";
import { api, avisar, elemento, mostrarErro, MUDOU } from "./dom.ts";
import { menuLateral } from "./apresentacao/menu.ts";
import { NAO_ENCONTRADA, TITULOS } from "./apresentacao/render.ts";
import { montarAmbientes } from "./telas/ambientes/ambientes-montar.ts";
import { montarChat } from "./telas/chat/chat-montar.ts";
import { montarConfiguracao } from "./telas/configuracao/configuracao-montar.ts";
import { montarDemanda, montarDemandas } from "./telas/demandas/demandas-montar.ts";
import { montarHeatmap } from "./telas/heatmap/heatmap-montar.ts";
import { montarHistorico } from "./telas/historico/historico-montar.ts";
import { montarInicio } from "./telas/inicio/inicio-montar.ts";
import { montarMesa } from "./telas/mesa/mesa-montar.ts";
import { montarMetricas } from "./telas/metricas/metricas-montar.ts";
import { montarPersona, montarPersonas } from "./telas/personas/personas-montar.ts";
import { montarProjeto } from "./telas/projeto/projeto-montar.ts";
import { montarSdlc } from "./telas/sdlc/sdlc-montar.ts";
import { montarSkills } from "./telas/skills/skills-montar.ts";
import { montarUso } from "./telas/uso/uso-montar.ts";
import { montarVisualizador } from "./telas/visualizador/visualizador-montar.ts";
import { CAMINHO_DO_VISUALIZADOR } from "./telas/visualizador/visualizador.ts";

/**
 * Desenha a página em `<main>`. Cada tela troca a sua entrada aqui; a função pura de render fica num módulo à parte.
 * `sinal` é abortado quando o Auditor sai da página: a tela o passa às chamadas da API (a resposta atrasada não desenha
 * por cima da página nova) e aos ouvintes e ao SSE que abre fora do que ela desenha em `main`.
 */
type Montar = (main: HTMLElement, params: Parametros, sinal: AbortSignal) => void | Promise<void>;

const MONTAR: Record<Pagina, Montar> = {
  inicio: async (main, params, sinal) => {
    desenharOQueAguarda(await montarInicio(main, params, sinal));
  },
  mesa: montarMesa,
  projeto: montarProjeto,
  heatmap: montarHeatmap,
  metricas: montarMetricas,
  uso: montarUso,
  historico: montarHistorico,
  ambientes: montarAmbientes,
  personas: montarPersonas,
  persona: montarPersona,
  chat: montarChat,
  configuracao: montarConfiguracao,
  sdlc: montarSdlc,
  skills: montarSkills,
  demandas: montarDemandas,
  demanda: montarDemanda,
};

const menu = elemento("[data-navegacao]", HTMLElement);
const main = elemento("main", HTMLElement);
let aguardando = 0;
let projetosDoMenu: readonly string[] = [];
/** O da página na tela; trocar de página o aborta. */
let pagina = new AbortController();

const temaAplicado = (): Tema => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

/** Desenha o menu lateral para o caminho atual: a página de projeto que trocou o endereço sozinha também se marca. */
function desenharNavegacao(): void {
  const rota = rotear(location.pathname);
  menu.innerHTML = menuLateral({
    pagina: rota?.pagina,
    projetoAtual: rota?.params.projeto,
    aguardando,
    projetos: projetosDoMenu,
    tema: temaAplicado(),
  });
}

/** O botão do tema, no rodapé do menu: troca o tema, o favicon e o ícone do botão. */
menu.addEventListener("click", (evento) => {
  if (!(evento.target instanceof Element) || !evento.target.closest("[data-alternar-tema]")) return;
  const tema = alternarTema(localStorage, document.documentElement);
  elemento("[data-icone-da-marca]", HTMLLinkElement).href = caminhoDoIconeDaMarca(tema);
  desenharNavegacao();
  menu.querySelector<HTMLElement>("[data-alternar-tema]")?.focus();
});

/** Redesenha o menu com quanto aguarda o Auditor, no contador do Para você. */
function desenharOQueAguarda(quantidade: number): void {
  aguardando = quantidade;
  desenharNavegacao();
}

/** Pede os projetos cadastrados para o menu: ao trocar de página e quando uma ação do Auditor muda algo. */
async function carregarProjetosDoMenu(): Promise<void> {
  const projetos = await api<Pick<ProjetoCadastrado, "nome">[]>("/api/projetos");
  projetosDoMenu = projetos.map((projeto) => projeto.nome);
  desenharNavegacao();
}

/** Pede ao servidor quanto aguarda o Auditor, pela consulta leve do contador. */
async function contar(): Promise<void> {
  desenharOQueAguarda((await api<QuantidadeDePendencias>("/api/pendencias/quantidade")).quantidade);
}

/** Fora do Início, o menu pede o contador; no Início, a tela o entrega junto com o que desenha. */
const contaPeloContador = (pagina: Pagina | undefined): boolean => pagina !== "inicio";

const abrirVisita = iniciarVisitas({ janela: window, documento: document, medir: medirVisita, gerarIdDaVisita });

/** Os caminhos que só levam ao Início: a raiz e a lista das demandas, que virou o board do Início. */
const LEVAM_AO_INICIO: ReadonlySet<string> = new Set(["/", "/demandas"]);

function desenhar(): void {
  if (LEVAM_AO_INICIO.has(location.pathname)) history.replaceState(null, "", "/home");
  const rota = rotear(location.pathname);
  const noVisualizador = location.pathname === CAMINHO_DO_VISUALIZADOR;
  document.title = rota
    ? `${TITULOS[rota.pagina]} · Fabriquinha`
    : noVisualizador
      ? "Visualizador · Fabriquinha"
      : "Fabriquinha";
  desenharNavegacao();
  carregarProjetosDoMenu().catch(mostrarErro);
  avisar();
  pagina.abort();
  pagina = new AbortController();
  let desenhada: Promise<unknown> = Promise.resolve();
  if (rota) desenhada = Promise.resolve(MONTAR[rota.pagina](main, rota.params, pagina.signal)).catch(mostrarErro);
  else if (noVisualizador) {
    desenhada = Promise.resolve(montarVisualizador(main, new URLSearchParams(location.search), pagina.signal)).catch(
      mostrarErro,
    );
  } else main.innerHTML = NAO_ENCONTRADA;
  desenhada.then(desenharNavegacao).catch(mostrarErro);
  const paginaVisitada = rota?.pagina ?? (noVisualizador ? "visualizador" : undefined);
  if (paginaVisitada) {
    abrirVisita({ pagina: paginaVisitada, projeto: rota?.params.projeto, demanda: rota?.params.demanda }, desenhada);
  }
  if (contaPeloContador(rota?.pagina)) contar().catch(mostrarErro);
}

document.addEventListener("click", (evento) => {
  const link = evento.target instanceof Element ? evento.target.closest("a") : null;
  if (
    link?.origin !== location.origin ||
    link.target !== "" ||
    link.hasAttribute("download") ||
    evento.button !== 0 ||
    evento.metaKey ||
    evento.ctrlKey ||
    evento.shiftKey ||
    evento.altKey
  ) {
    return;
  }
  evento.preventDefault();
  if (link.hash !== "" && link.pathname === location.pathname && link.search === location.search) {
    document.getElementById(decodeURIComponent(link.hash.slice(1)))?.scrollIntoView();
    return;
  }
  if (link.href !== location.href) history.pushState(null, "", link.href);
  desenhar();
  scrollTo(0, 0);
});
addEventListener("popstate", desenhar);

const caixa = elemento("[data-caixa]", HTMLDialogElement);
caixa.addEventListener("click", (evento) => {
  if (evento.target === caixa || (evento.target instanceof Element && evento.target.closest("[data-fechar]"))) {
    caixa.close();
  }
});

/** As páginas que se redesenham sozinhas (F7 §4.4). */
const ATUALIZAM: ReadonlySet<Pagina> = new Set(["inicio", "mesa", "demandas", "projeto", "ambientes"]);

/** A cada 5 s com a aba visível, e ao voltar a ela: o contador do menu e a página, se ela se atualiza. */
function atualizar(): void {
  if (document.visibilityState !== "visible") return;
  const rota = rotear(location.pathname);
  if (rota && ATUALIZAM.has(rota.pagina)) {
    Promise.resolve(MONTAR[rota.pagina](main, rota.params, pagina.signal)).catch(mostrarErro);
  }
  if (contaPeloContador(rota?.pagina)) contar().catch(mostrarErro);
}
setInterval(atualizar, 5000);
addEventListener(MUDOU, () => {
  contar().catch(mostrarErro);
  carregarProjetosDoMenu().catch(mostrarErro);
});
document.addEventListener("visibilitychange", atualizar);

api<EtapasDoSdlc>("/api/etapas").then(definirEtapasDoSdlc).catch(mostrarErro).finally(desenhar);
