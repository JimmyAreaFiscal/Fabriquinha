/**
 * A página `/mesa` (Mesa de Trabalho): o cabeçalho com o resumo e a previsão de tudo chegar aos gates, o céu da
 * constelação em SVG com a barra de zoom e de tela cheia, o lugar do painel da demanda selecionada e a linha "Agora"
 * com o que acabou de mudar. Funções puras que devolvem HTML; o mesa-montar.ts desenha os corpos dentro do céu.
 */
import { escapar } from "../../apresentacao/render.ts";
import { ALTURA_DO_CEU, estrelasDoFundo, LARGURA_DO_CEU, xDaColuna, Y_DO_EIXO } from "./cena.ts";
import type { ColunaDaMesa, Constelacao, EventoDaMesa, PrevisaoDeTudoNoGate } from "./constelacao.ts";
import { diaEHora, distanciaAteOInstante } from "./previsao/quando.ts";

/** O rótulo da coluna em até duas linhas, quebrado na palavra mais perto do meio. */
/** @testes o teste confere a quebra dos rótulos das colunas */
export function rotuloEmDuasLinhas(rotulo: string): string[] {
  const palavras = rotulo.split(" ");
  if (palavras.length === 1) return [rotulo];
  const meio = rotulo.length / 2;
  let melhorQuebra = 1;
  for (let quebra = 1; quebra < palavras.length; quebra += 1) {
    const tamanhoAntes = palavras.slice(0, quebra).join(" ").length;
    const tamanhoDaMelhor = palavras.slice(0, melhorQuebra).join(" ").length;
    if (Math.abs(tamanhoAntes - meio) < Math.abs(tamanhoDaMelhor - meio)) melhorQuebra = quebra;
  }
  return [palavras.slice(0, melhorQuebra).join(" "), palavras.slice(melhorQuebra).join(" ")];
}

function eixoDasColunas(colunas: readonly ColunaDaMesa[]): string {
  const rotulos = colunas.map(({ rotulo, gate }, indice) => {
    const linhas = rotuloEmDuasLinhas(rotulo)
      .map(
        (linha, posicao) =>
          `<tspan x="${String(xDaColuna(indice, colunas.length))}" dy="${posicao === 0 ? "0" : "1.25em"}">${escapar(linha)}</tspan>`,
      )
      .join("");
    return `<text class="eixo-rotulo${gate ? " eixo-gate" : ""}" y="${String(Y_DO_EIXO)}">${linhas}</text>`;
  });
  return `<g class="ceu-eixo" aria-hidden="true">${rotulos.join("")}<text class="eixo-rotulo eixo-entregues" x="1105" y="${String(Y_DO_EIXO)}">Entregues</text></g>`;
}

function fundoCintilante(): string {
  const estrelas = estrelasDoFundo().map(
    ({ x, y, espessura, duracao, atraso, foraDoCeu }) =>
      `<path${foraDoCeu ? ' class="estrela-de-fora"' : ""} d="M${String(x)} ${String(y)}h.01" stroke-width="${String(espessura)}" style="animation-duration:${duracao};animation-delay:${atraso}"></path>`,
  );
  return `<g class="ceu-fundo" aria-hidden="true">${estrelas.join("")}</g>`;
}

/** Os degradês dos planetas: o halo de cada um, o de quem aguarda você e a luz e a sombra que fazem do círculo uma esfera. */
const DEGRADES_DOS_PLANETAS = `<defs>
        <radialGradient id="mesa-halo"><stop offset=".5" style="stop-color:var(--ceu-brilho)" stop-opacity=".6"/><stop offset="1" style="stop-color:var(--ceu-brilho)" stop-opacity="0"/></radialGradient>
        <radialGradient id="mesa-halo-aguarda"><stop offset=".5" style="stop-color:var(--aguarda)" stop-opacity=".75"/><stop offset="1" style="stop-color:var(--aguarda)" stop-opacity="0"/></radialGradient>
        <radialGradient id="mesa-sombra" cx=".34" cy=".3" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".3"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset=".72" stop-color="#000" stop-opacity=".12"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
      </defs>`;

export const rotuloDaPausa = (pausado: boolean): string => (pausado ? "Retomar" : "Pausar");

export const rotuloDaTelaCheia = (emTelaCheia: boolean): string => (emTelaCheia ? "Sair da tela cheia" : "Tela cheia");

const PREVISAO_SEM_HORARIO: Record<Exclude<PrevisaoDeTudoNoGate["situacao"], "prevista">, string> = {
  nada_em_andamento: "",
  sem_previsao: '<span class="resumo-previsao">Sem previsão de chegar ao seu gate</span>',
  tudo_no_gate: '<span class="resumo-previsao">Tudo já está no seu gate</span>',
};

/** Quando a última demanda chega a um gate seu; sem demanda em andamento, nada a dizer. */
function previsaoDeTudo(previsao: PrevisaoDeTudoNoGate, agora: number): string {
  if (previsao.situacao !== "prevista") return PREVISAO_SEM_HORARIO[previsao.situacao];
  const semPassarDaChegada = Math.min(agora, Date.parse(previsao.chegaEm));
  return `<span class="resumo-previsao" title="Quando a última demanda chega a um gate seu">Tudo no seu gate <b>${escapar(distanciaAteOInstante(previsao.chegaEm, semPassarDaChegada))}</b> · ${escapar(diaEHora(previsao.chegaEm))}</span>`;
}

/**
 * O resumo do cabeçalho: quando tudo chega aos seus gates, quantos estão com agente, quantos aguardam você, quantas
 * demandas giram em volta de outra e quantas o mês entregou.
 */
export const resumoDaMesa = (constelacao: Constelacao, agora: number): string =>
  previsaoDeTudo(constelacao.previsaoDeTudoNoGate, agora) +
  `<span><b class="resumo-agente">${String(constelacao.comAgente)}</b> com agente</span>` +
  `<span><b class="resumo-aguarda">${String(constelacao.aguardamVoce)}</b> ${constelacao.aguardamVoce === 1 ? "aguarda" : "aguardam"} você</span>` +
  `<span><b>${String(constelacao.emOrbita)}</b> em órbita de outra</span>` +
  `<span><b class="resumo-entregue">${String(constelacao.entreguesNoMes)}</b> ${constelacao.entreguesNoMes === 1 ? "entregue" : "entregues"} no mês</span>`;

/** Os três últimos acontecimentos, o mais novo primeiro; sem nenhum ainda, que o céu está sendo acompanhado. */
export function eventosRecentes(eventos: readonly EventoDaMesa[]): string {
  if (eventos.length === 0) return '<li class="muted">Acompanhando o fluxo</li>';
  return eventos
    .slice(0, 3)
    .map(({ texto, tom }) => `<li class="evento evento-${tom}">${escapar(texto)}</li>`)
    .join("");
}

/** A página inteira, com o céu vazio: o montador põe os planetas e as luas nas camadas. */
export function paginaDaMesa(constelacao: Constelacao, pausado: boolean, agora: number): string {
  const resumo = resumoDaMesa(constelacao, agora);
  return `<div class="mesa" data-mesa>
  <div class="cabeca-pagina mesa-cabeca">
    <div class="mesa-titulo"><h1>Mesa de Trabalho</h1><p class="muted">Cada demanda é um planeta com uma lua por ticket; a que depende de outra gira em volta dela até ser liberada.</p></div>
    <div class="acoes mesa-acoes">
      <p class="mesa-resumo" data-resumo>${resumo}</p>
      <button type="button" class="btn" data-pausar aria-pressed="${String(pausado)}">${rotuloDaPausa(pausado)}</button>
    </div>
  </div>
  <div class="mesa-ceu" data-ceu>
    <div class="mesa-palco" data-palco>
    <svg viewBox="0 0 ${String(LARGURA_DO_CEU)} ${String(ALTURA_DO_CEU)}" preserveAspectRatio="xMidYMid meet" role="group" aria-label="Constelação das demandas em andamento" data-svg>
      ${DEGRADES_DOS_PLANETAS}
      ${fundoCintilante()}
      ${eixoDasColunas(constelacao.colunas)}
      <g data-camada="linhas" aria-hidden="true"></g>
      <g data-camada="orbitas" aria-hidden="true"></g>
      <g data-camada="pontos" aria-hidden="true"></g>
      <g data-camada="polos" aria-hidden="true"></g>
      <g data-camada="planetas"></g>
    </svg>
    <div class="mesa-vidro mesa-titulo-da-tela-cheia"><strong>Mesa de Trabalho</strong><span class="mesa-resumo" data-resumo-da-tela-cheia>${resumo}</span></div>
    <aside class="mesa-vidro mesa-painel" data-painel aria-label="Detalhes da demanda" inert></aside>
    <p class="mesa-vazia muted" data-vazia${constelacao.planetas.length > 0 ? " hidden" : ""}>Nenhuma demanda em andamento.</p>
    </div>
    <div class="mesa-barra">
      <span class="muted mesa-dica">Clique num planeta para aproximar; role para dar zoom e arraste para mover.</span>
      <div class="mesa-zoom" role="toolbar" aria-label="Zoom e tela cheia">
        <button type="button" class="btn btn-icone" data-afastar aria-label="Afastar">−</button>
        <output data-nivel-do-zoom aria-live="polite">100%</output>
        <button type="button" class="btn btn-icone" data-aproximar aria-label="Aproximar">+</button>
        <button type="button" class="btn" data-ver-tudo>Ver tudo</button>
        <button type="button" class="btn" data-tela-cheia>${rotuloDaTelaCheia(false)}</button>
      </div>
    </div>
  </div>
  <div class="mesa-agora"><span class="mesa-agora-ponto" aria-hidden="true"></span><span class="muted">Agora</span><ul data-eventos aria-live="polite">${eventosRecentes([])}</ul></div>
</div>`;
}
