/**
 * O menu lateral fixo (protótipo `Menu.dc.html`): a marca F1, o Para você com o que aguarda o Auditor, a Mesa de
 * Trabalho, os projetos cadastrados, os grupos Agentes e Acompanhar, a Configuração e o botão do tema. Função pura que
 * devolve HTML; o `app.ts` liga o botão do tema.
 */
import type { Pagina } from "../caminhos.ts";
import { caminhoDoIconeDaMarca, type Tema } from "../compartilhado/tema.ts";
import { escapar } from "./render.ts";

/** O que o menu precisa para se desenhar: onde o Auditor está, o que aguarda ele, os projetos e o tema aplicado. */
interface EstadoDoMenu {
  pagina: Pagina | undefined;
  projetoAtual: string | undefined;
  aguardando: number;
  projetos: readonly string[];
  tema: Tema;
}

const svgDoIcone = (desenho: string): string =>
  `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">${desenho}</svg>`;

const ICONE_PARA_VOCE = svgDoIcone('<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5h13L22 12v7H2v-7z"/>');
const ICONE_MESA = svgDoIcone(
  '<circle cx="5" cy="17" r="1.6"/><circle cx="11" cy="7" r="1.6"/><circle cx="19" cy="12" r="1.6"/><circle cx="16" cy="20" r="1.2"/><path d="m6.2 15.7 3.7-7.2M12.4 7.8l5.2 3.2M18.4 13.4l-1.8 5.2"/>',
);
const ICONE_PERSONAS = svgDoIcone(
  '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.6 3.3-5.5 6.5-5.5s5.7 1.9 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18.5 14.8c1.6.8 2.6 2.5 3 5.2"/>',
);
const ICONE_SKILLS = svgDoIcone('<path d="M12 3 3 7.5l9 4.5 9-4.5z"/><path d="m3 12 9 4.5 9-4.5M3 16.5 12 21l9-4.5"/>');
const ICONE_METRICAS = svgDoIcone('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>');
const ICONE_USO = svgDoIcone(
  '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
);
const ICONE_HISTORICO = svgDoIcone('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>');
const ICONE_AMBIENTES = svgDoIcone(
  '<rect x="3" y="4" width="18" height="6" rx="1"/><rect x="3" y="14" width="18" height="6" rx="1"/>',
);
const ICONE_CONFIGURACAO = svgDoIcone(
  '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
);
const ICONE_LUA = svgDoIcone('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>');
const ICONE_SOL = svgDoIcone(
  '<circle cx="12" cy="12" r="4" fill="currentColor"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
);

/** As páginas de projeto: nelas fica marcado o projeto aberto. */
const PAGINAS_DO_PROJETO: readonly Pagina[] = ["projeto", "heatmap", "sdlc", "demandas"];

/** Item fixo do menu: caminho, rótulo, ícone e as páginas em que fica marcado; a demanda se abre pelo Para você. */
type ItemFixo = readonly [caminho: string, rotulo: string, desenho: string, paginas: readonly Pagina[]];

const AGENTES: readonly ItemFixo[] = [
  ["/personas", "Personas", ICONE_PERSONAS, ["personas", "persona"]],
  ["/skills", "Skills", ICONE_SKILLS, ["skills"]],
];
const ACOMPANHAR: readonly ItemFixo[] = [
  ["/metrics", "Métricas", ICONE_METRICAS, ["metricas"]],
  ["/uso", "Uso da Fabriquinha", ICONE_USO, ["uso"]],
  ["/history", "Histórico", ICONE_HISTORICO, ["historico"]],
  ["/ambientes", "Ambientes", ICONE_AMBIENTES, ["ambientes"]],
];
const MESA_DE_TRABALHO: ItemFixo = ["/mesa", "Mesa de Trabalho", ICONE_MESA, ["mesa"]];
const CONFIGURACAO: ItemFixo = ["/config", "Configuração", ICONE_CONFIGURACAO, ["configuracao"]];

const marcaDaPaginaAtual = (atual: boolean): string => (atual ? ' aria-current="page"' : "");

function htmlDoItemFixo([caminho, rotulo, desenho, paginas]: ItemFixo, pagina: Pagina | undefined): string {
  const atual = pagina !== undefined && paginas.includes(pagina);
  return `<a class="menu-item" href="${caminho}"${marcaDaPaginaAtual(atual)}>${desenho}<span class="menu-rotulo">${rotulo}</span></a>`;
}

function htmlDoParaVoce({ pagina, aguardando }: EstadoDoMenu): string {
  const atual = pagina === "inicio" || pagina === "demanda";
  const contador =
    aguardando > 0 ? `<span class="contador" title="o que aguarda você">${String(aguardando)}</span>` : "";
  return `<a class="menu-item menu-para-voce" href="/home"${marcaDaPaginaAtual(atual)}>${ICONE_PARA_VOCE}<span class="menu-rotulo">Para você</span>${contador}</a>`;
}

function htmlDosProjetos({ pagina, projetoAtual, projetos }: EstadoDoMenu): string {
  const noProjeto = pagina !== undefined && PAGINAS_DO_PROJETO.includes(pagina);
  return projetos
    .map((nome) => {
      const atual = noProjeto && nome === projetoAtual;
      return `<a class="menu-item" href="/projects/${encodeURIComponent(nome)}"${marcaDaPaginaAtual(atual)}><span class="menu-marca-do-projeto"></span><span class="menu-rotulo">${escapar(nome)}</span></a>`;
    })
    .join("");
}

/** O botão do tema mostra a lua no escuro e o sol no claro; o `app.ts` o acha por `data-alternar-tema`. */
const htmlDoBotaoDoTema = (tema: Tema): string =>
  `<button type="button" class="menu-tema" data-alternar-tema aria-label="Alternar tema claro e escuro" title="Alternar tema">${tema === "light" ? ICONE_SOL : ICONE_LUA}</button>`;

const grupoDoMenu = (titulo: string, itens: string): string => `<span class="menu-grupo">${titulo}</span>${itens}`;

/** O conteúdo de `<aside class="menu">`: a navegação inteira, com o item da página atual marcado. */
export function menuLateral(estado: EstadoDoMenu): string {
  const { pagina, projetos, tema } = estado;
  const marca = `<span class="menu-marca"><img src="${caminhoDoIconeDaMarca(tema)}" width="24" height="24" alt=""><span>Fabriquinha</span></span>`;
  const projetosDoMenu = projetos.length > 0 ? grupoDoMenu("Projetos", htmlDosProjetos(estado)) : "";
  const agentes = grupoDoMenu("Agentes", AGENTES.map((itemDoMenu) => htmlDoItemFixo(itemDoMenu, pagina)).join(""));
  const acompanhar = grupoDoMenu(
    "Acompanhar",
    ACOMPANHAR.map((itemDoMenu) => htmlDoItemFixo(itemDoMenu, pagina)).join(""),
  );
  const rodape = `<div class="menu-rodape">${htmlDoItemFixo(CONFIGURACAO, pagina)}${htmlDoBotaoDoTema(tema)}</div>`;
  return `<nav aria-label="Páginas">${marca}${htmlDoParaVoce(estado)}${htmlDoItemFixo(MESA_DE_TRABALHO, pagina)}${projetosDoMenu}${agentes}${acompanhar}<span class="menu-espaco"></span>${rodape}</nav>`;
}
