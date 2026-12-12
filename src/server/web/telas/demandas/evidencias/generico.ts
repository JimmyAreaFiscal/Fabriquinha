import { markdownEmLinha } from "../../../apresentacao/markdown.ts";
import { escapar } from "../../../apresentacao/render.ts";

const listaDeObjetosComMesmasChaves = (valores: readonly unknown[]): boolean =>
  valores.length > 0 &&
  valores.every((valor) => valor !== null && typeof valor === "object" && !Array.isArray(valor)) &&
  valores.every((valor) => {
    const chaves = Object.keys(valores[0] as Record<string, unknown>);
    return JSON.stringify(Object.keys(valor as Record<string, unknown>)) === JSON.stringify(chaves);
  });

const rotuloCurto = (valor: string): boolean => valor.length <= 24 && !/\s/.test(valor);

const texto = (valor: string): string =>
  `<span class="dm-evidencia-texto${rotuloCurto(valor) ? " dm-evidencia-curto" : ""} md">${markdownEmLinha(valor)}</span>`;

const valorEstruturado = (valor: unknown): string => {
  if (valor === null || typeof valor !== "object") {
    if (typeof valor === "string") return texto(valor);
    const valorTexto = typeof valor === "number" || typeof valor === "boolean" ? String(valor) : "—";
    return `<span class="dm-evidencia-valor">${escapar(valorTexto)}</span>`;
  }
  if (Array.isArray(valor)) {
    if (listaDeObjetosComMesmasChaves(valor)) {
      const linhas = valor as [Record<string, unknown>, ...Record<string, unknown>[]];
      const colunas = Object.keys(linhas[0]);
      return `<div class="dm-evidencia-tabela"><table><thead><tr>${colunas.map((chave) => `<th>${escapar(chave)}</th>`).join("")}</tr></thead><tbody>${linhas.map((linha) => `<tr>${colunas.map((chave) => `<td>${valorEstruturado(linha[chave])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    return valor.length === 0
      ? '<p class="muted dm-evidencia-vazio">Nenhum item.</p>'
      : `<ul class="dm-evidencia-lista">${valor.map((item) => `<li>${valorEstruturado(item)}</li>`).join("")}</ul>`;
  }
  const entradas = Object.entries(valor);
  return entradas.length === 0
    ? '<p class="muted dm-evidencia-vazio">Sem dados.</p>'
    : `<dl class="dm-evidencia-objeto">${entradas.map(([chave, item]) => `<div><dt>${escapar(chave.replaceAll("_", " "))}</dt><dd>${valorEstruturado(item)}</dd></div>`).join("")}</dl>`;
};

export const renderizadorGenerico = (dados: unknown): string =>
  `<div class="dm-evidencia-generica">${valorEstruturado(dados)}</div>`;
