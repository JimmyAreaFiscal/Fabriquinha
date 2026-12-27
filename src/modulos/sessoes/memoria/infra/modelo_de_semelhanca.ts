import { join } from "node:path";
import { mensagem } from "../../../../shared/nucleo/erros.ts";
import type { ModeloDeSemelhanca, PapelDoTexto } from "../nucleo/semelhanca.ts";

const REPOSITORIO_DO_MODELO = "onnx-community/embeddinggemma-300m-ONNX";
const REVISAO_DO_MODELO = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
const PRECISAO_DO_MODELO = "q8";

const PREFIXO_DO_PAPEL: Record<PapelDoTexto, string> = {
  situacao: "task: search result | query: ",
  fato: "title: none | text: ",
};

interface OpcoesDaCarga {
  revision: string;
  cache_dir: string;
  local_files_only: boolean;
  dtype?: string;
}

type Tokenizador = (textos: string[], opcoes: { padding: boolean; truncation: boolean }) => unknown;
type Inferencia = (entradas: unknown) => Promise<{ sentence_embedding: { tolist(): number[][] } }>;

interface BibliotecaDeModelos {
  AutoTokenizer: { from_pretrained(repositorio: string, opcoes: OpcoesDaCarga): Promise<Tokenizador> };
  AutoModel: { from_pretrained(repositorio: string, opcoes: OpcoesDaCarga): Promise<Inferencia> };
}

interface MontagemDoModelo {
  pasta: string;
  baixar: boolean;
  carregarBiblioteca?: () => Promise<BibliotecaDeModelos>;
}

const bibliotecaInstalada = async (): Promise<BibliotecaDeModelos> =>
  (await import("@huggingface/transformers")) as unknown as BibliotecaDeModelos;

export function modeloDeSemelhancaLocal({
  pasta,
  baixar,
  carregarBiblioteca = bibliotecaInstalada,
}: MontagemDoModelo): ModeloDeSemelhanca {
  let carga: Promise<[Tokenizador, Inferencia]> | undefined;

  async function carregar(): Promise<[Tokenizador, Inferencia]> {
    const { AutoTokenizer, AutoModel } = await carregarBiblioteca();
    const carregarDe = (origem: string, local_files_only: boolean): Promise<[Tokenizador, Inferencia]> => {
      const opcoes = { revision: REVISAO_DO_MODELO, cache_dir: pasta, local_files_only };
      return Promise.all([
        AutoTokenizer.from_pretrained(origem, opcoes),
        AutoModel.from_pretrained(origem, { ...opcoes, dtype: PRECISAO_DO_MODELO }),
      ]);
    };
    const pastaDaRevisao = join(pasta, REPOSITORIO_DO_MODELO, REVISAO_DO_MODELO);
    return carregarDe(pastaDaRevisao, true).catch((causa: unknown) => {
      if (baixar) return carregarDe(REPOSITORIO_DO_MODELO, false);
      throw new Error(`o modelo não foi lido de ${pastaDaRevisao} e o download está desligado: ${mensagem(causa)}`);
    });
  }

  return {
    nome: `${REPOSITORIO_DO_MODELO}@${REVISAO_DO_MODELO}:${PRECISAO_DO_MODELO}`,
    async vetorizar(papel, textos) {
      carga ??= carregar().catch((erro: unknown) => {
        carga = undefined;
        throw erro;
      });
      const [tokenizar, inferir] = await carga;
      const entradas = tokenizar(
        textos.map((texto) => PREFIXO_DO_PAPEL[papel] + texto),
        { padding: true, truncation: true },
      );
      const { sentence_embedding } = await inferir(entradas);
      return sentence_embedding.tolist().map((vetor) => Float32Array.from(vetor));
    },
  };
}
