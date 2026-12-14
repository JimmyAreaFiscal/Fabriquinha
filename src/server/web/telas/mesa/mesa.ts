/**
 * A página `/mesa` (Mesa de Trabalho): o cabeçalho com o resumo, o céu da constelação em SVG e a linha "Agora" com o
 * que acabou de mudar. Funções puras que devolvem HTML; o mesa-montar.ts desenha os corpos dentro do céu.
 */
import { escapar } from "../../apresentacao/render.ts";
import { ALTURA_DO_CEU, estrelasDoFundo, LARGURA_DO_CEU, xDaColuna, Y_DO_EIXO } from "./cena.ts";
import type { ColunaDaMesa, Constelacao, EventoDaMesa } from "./constelacao.ts";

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
    ({ x, y, raio, duracao, atraso }) =>
      `<circle cx="${String(x)}" cy="${String(y)}" r="${String(raio)}" style="animation-duration:${duracao};animation-delay:${atraso}"></circle>`,
  );
  return `<g class="ceu-fundo" aria-hidden="true">${estrelas.join("")}</g>`;
}

export const rotuloDaPausa = (pausado: boolean): string => (pausado ? "Retomar" : "Pausar");

/** Os números do cabeçalho: quantos estão com agente, quantos aguardam você e quantas demandas o mês entregou. */
export const resumoDaMesa = (constelacao: Constelacao): string =>
  `<span><b class="resumo-agente">${String(constelacao.comAgente)}</b> com agente</span>` +
  `<span><b class="resumo-aguarda">${String(constelacao.aguardamVoce)}</b> ${constelacao.aguardamVoce === 1 ? "aguarda" : "aguardam"} você</span>` +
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
export function paginaDaMesa(constelacao: Constelacao, pausado: boolean): string {
  return `<div class="mesa" data-mesa>
  <div class="cabeca-pagina mesa-cabeca">
    <div class="mesa-titulo"><h1>Mesa de Trabalho</h1><p class="muted">Cada demanda é um planeta com uma lua por ticket; ao terminar, vira parte do céu das entregas.</p></div>
    <div class="acoes mesa-acoes">
      <p class="mesa-resumo" data-resumo>${resumoDaMesa(constelacao)}</p>
      <button type="button" class="btn" data-pausar aria-pressed="${String(pausado)}">${rotuloDaPausa(pausado)}</button>
    </div>
  </div>
  <div class="mesa-ceu">
    <div class="mesa-ceu-rolagem">
    <svg viewBox="0 0 ${String(LARGURA_DO_CEU)} ${String(ALTURA_DO_CEU)}" role="group" aria-label="Constelação das demandas em andamento">
      ${fundoCintilante()}
      ${eixoDasColunas(constelacao.colunas)}
      <g data-camada="linhas" aria-hidden="true"></g>
      <g data-camada="pontos" aria-hidden="true"></g>
      <g data-camada="polos" aria-hidden="true"></g>
      <g data-camada="planetas"></g>
    </svg>
    </div>
    <p class="mesa-vazia muted" data-vazia${constelacao.planetas.length > 0 ? " hidden" : ""}>Nenhuma demanda em andamento.</p>
  </div>
  <div class="mesa-agora"><span class="mesa-agora-ponto" aria-hidden="true"></span><span class="muted">Agora</span><ul data-eventos aria-live="polite">${eventosRecentes([])}</ul></div>
</div>`;
}
