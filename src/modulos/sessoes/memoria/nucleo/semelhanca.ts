export type PapelDoTexto = "situacao" | "fato";

export interface ModeloDeSemelhanca {
  nome: string;
  vetorizar(papel: PapelDoTexto, textos: readonly string[]): Promise<Float32Array[]>;
}

export const MODELO_INDISPONIVEL: ModeloDeSemelhanca = {
  nome: "indisponivel",
  vetorizar: () => Promise.reject(new Error("este processo não tem modelo de semelhança")),
};

const CORTE_DE_SEMELHANCA = 0.34;

function cosseno(um: Float32Array, outro: Float32Array): number {
  let produto = 0;
  let quadradosDeUm = 0;
  let quadradosDoOutro = 0;
  for (const [posicao, valor] of um.entries()) {
    const valorDoOutro = Number(outro[posicao]);
    produto += valor * valorDoOutro;
    quadradosDeUm += valor * valor;
    quadradosDoOutro += valorDoOutro * valorDoOutro;
  }
  return produto / Math.sqrt(quadradosDeUm * quadradosDoOutro);
}

export const maisSemelhantes = <Candidato extends { vetor: Float32Array }>(
  situacao: Float32Array,
  candidatos: readonly Candidato[],
  limite: number,
): Candidato[] =>
  candidatos
    .map((candidato) => ({ candidato, semelhanca: cosseno(situacao, candidato.vetor) }))
    .filter(({ semelhanca }) => semelhanca >= CORTE_DE_SEMELHANCA)
    .sort((um, outro) => outro.semelhanca - um.semelhanca)
    .slice(0, limite)
    .map(({ candidato }) => candidato);
