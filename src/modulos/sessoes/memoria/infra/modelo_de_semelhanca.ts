import { existsSync } from "node:fs";
import { mkdir, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ModeloDeSemelhanca, PapelDoTexto } from "../nucleo/semelhanca.ts";

const REPOSITORIO_DO_MODELO = "onnx-community/embeddinggemma-300m-ONNX";
const REVISAO_DO_MODELO = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
const PRECISAO_DO_MODELO = "q8";
const ARQUIVOS_DO_MODELO = [
  "config.json",
  "tokenizer.json",
  "tokenizer_config.json",
  "onnx/model_quantized.onnx",
  "onnx/model_quantized.onnx_data",
];

const PREFIXO_DO_PAPEL: Record<PapelDoTexto, string> = {
  situacao: "task: search result | query: ",
  fato: "title: none | text: ",
};

interface OpcoesDaCarga {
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

async function baixarArquivoDoModelo(arquivo: string, destino: string): Promise<void> {
  const resposta = await fetch(
    `https://huggingface.co/${REPOSITORIO_DO_MODELO}/resolve/${REVISAO_DO_MODELO}/${arquivo}`,
  );
  if (!resposta.ok || !resposta.body)
    throw new Error(`o download de ${arquivo} respondeu HTTP ${String(resposta.status)}`);
  const provisorio = `${destino}.baixando`;
  await mkdir(dirname(destino), { recursive: true });
  try {
    await writeFile(provisorio, resposta.body);
    await rename(provisorio, destino);
  } finally {
    await rm(provisorio, { force: true });
  }
}

async function completarArquivosDoModelo(pastaDaRevisao: string, baixar: boolean): Promise<void> {
  for (const arquivo of ARQUIVOS_DO_MODELO) {
    const destino = join(pastaDaRevisao, arquivo);
    if (existsSync(destino)) continue;
    if (!baixar) throw new Error(`falta ${arquivo} em ${pastaDaRevisao} e o download está desligado`);
    await baixarArquivoDoModelo(arquivo, destino);
  }
}

export function modeloDeSemelhancaLocal({
  pasta,
  baixar,
  carregarBiblioteca = bibliotecaInstalada,
}: MontagemDoModelo): ModeloDeSemelhanca {
  let carga: Promise<[Tokenizador, Inferencia]> | undefined;

  async function carregar(): Promise<[Tokenizador, Inferencia]> {
    const pastaDaRevisao = join(pasta, REPOSITORIO_DO_MODELO, REVISAO_DO_MODELO);
    await completarArquivosDoModelo(pastaDaRevisao, baixar);
    const { AutoTokenizer, AutoModel } = await carregarBiblioteca();
    const opcoes = { cache_dir: pasta, local_files_only: true };
    return Promise.all([
      AutoTokenizer.from_pretrained(pastaDaRevisao, opcoes),
      AutoModel.from_pretrained(pastaDaRevisao, { ...opcoes, dtype: PRECISAO_DO_MODELO }),
    ]);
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
