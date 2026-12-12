import { markdownEmLinha } from "../../../apresentacao/markdown.ts";
import { escapar } from "../../../apresentacao/render.ts";

export const htmlDoTextoEmMarkdown = (texto: string): string => `<span class="md">${markdownEmLinha(texto)}</span>`;

export const htmlDoTextoMonoespacado = (caminho: string): string => `<span class="mono">${escapar(caminho)}</span>`;

export const htmlDaPilula = (aprovado: boolean, rotuloAprovado: string, rotuloReprovado: string): string =>
  `<span class="pill ${aprovado ? "pill-ok" : "pill-falha"}">${escapar(aprovado ? rotuloAprovado : rotuloReprovado)}</span>`;

export const htmlDaPilulaNeutra = (rotulo: string): string =>
  `<span class="pill pill-neutro">${escapar(rotulo)}</span>`;

export const htmlDoItemDoResumo = (texto: string): string => `<span class="ev-resumo-item">${escapar(texto)}</span>`;

export const htmlDaTabela = (colunas: readonly string[], linhas: readonly (readonly string[])[]): string =>
  linhas.length === 0
    ? '<p class="muted dm-evidencia-vazio">Nenhum item.</p>'
    : `<div class="dm-evidencia-tabela"><table><thead><tr>${colunas.map((coluna) => `<th>${escapar(coluna)}</th>`).join("")}</tr></thead><tbody>${linhas.map((linha) => `<tr>${linha.map((celula) => `<td>${celula}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;

export const htmlDaLista = (itensEmHtml: readonly string[], ordenada = false): string => {
  const etiqueta = ordenada ? "ol" : "ul";
  return itensEmHtml.length === 0
    ? '<p class="muted dm-evidencia-vazio">Nenhum item.</p>'
    : `<${etiqueta} class="dm-evidencia-lista">${itensEmHtml.map((item) => `<li>${item}</li>`).join("")}</${etiqueta}>`;
};

export const htmlDaSecao = (titulo: string, conteudoEmHtml: string): string =>
  `<section class="ev-secao"><h4>${escapar(titulo)}</h4>${conteudoEmHtml}</section>`;

export const htmlDoConteudoDaEvidencia = (resumoEmHtml: readonly string[], secoesEmHtml: readonly string[]): string =>
  `<div class="ev-conteudo">${resumoEmHtml.length === 0 ? "" : `<div class="ev-resumo">${resumoEmHtml.join("")}</div>`}${secoesEmHtml.join("")}</div>`;

export const htmlDoNaoAplicavel = (justificativa: string | undefined): string =>
  htmlDoConteudoDaEvidencia(
    [htmlDaPilulaNeutra("não se aplica")],
    [justificativa === undefined ? "" : `<p>${htmlDoTextoEmMarkdown(justificativa)}</p>`],
  );
