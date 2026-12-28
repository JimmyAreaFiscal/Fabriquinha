import type { ModeloDeSemelhanca } from "../../src/modulos/sessoes/publico.ts";

export const modeloFalso = (notas: Record<string, number> = {}, nome = "modelo-falso"): ModeloDeSemelhanca => ({
  nome,
  vetorizar: (papel, textos) =>
    Promise.resolve(
      textos.map((texto) => {
        const trechoDoTexto = Object.keys(notas).find((trecho) => papel === "fato" && texto.includes(trecho));
        const nota = trechoDoTexto === undefined ? 1 : Number(notas[trechoDoTexto]);
        return Float32Array.of(nota, Math.sqrt(1 - nota ** 2));
      }),
    ),
});
