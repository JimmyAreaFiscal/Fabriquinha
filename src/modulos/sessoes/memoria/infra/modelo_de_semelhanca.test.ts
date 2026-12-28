import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test, type TestContext } from "node:test";
import { env } from "@huggingface/transformers";
import { modeloDeSemelhancaLocal } from "./modelo_de_semelhanca.ts";

const REPOSITORIO = "onnx-community/embeddinggemma-300m-ONNX";
const REVISAO = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
const PESOS = "onnx/model_quantized.onnx_data";
const ARQUIVOS = ["config.json", "tokenizer.json", "tokenizer_config.json", "onnx/model_quantized.onnx", PESOS];
const ENDERECO_DA_REVISAO = `https://huggingface.co/${REPOSITORIO}/resolve/${REVISAO}/`;

function pastaDoModeloCom(t: TestContext, arquivos: string[]) {
  const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-modelo-"));
  t.after(() => {
    rmSync(pasta, { recursive: true, force: true });
  });
  const daRevisao = join(pasta, REPOSITORIO, REVISAO);
  for (const arquivo of arquivos) {
    mkdirSync(dirname(join(daRevisao, arquivo)), { recursive: true });
    writeFileSync(join(daRevisao, arquivo), "já estava");
  }
  return { pasta, daRevisao };
}

function redeFalsa(t: TestContext, responder: (arquivo: string) => Response = (arquivo) => new Response(arquivo)) {
  const baixados: string[] = [];
  t.mock.method(globalThis, "fetch", (endereco: string) => {
    const arquivo = endereco.replace(ENDERECO_DA_REVISAO, "");
    baixados.push(arquivo);
    return Promise.resolve().then(() => responder(arquivo));
  });
  return baixados;
}

function corpoInterrompido(): Response {
  let partesEntregues = 0;
  return new Response(
    new ReadableStream({
      pull(corpo) {
        if (partesEntregues++ === 0) corpo.enqueue(new TextEncoder().encode("metade"));
        else corpo.error(new Error("conexão interrompida"));
      },
    }),
  );
}

function bibliotecaFalsa() {
  const cargas: { origem: string; local_files_only: boolean; cache_dir: string; dtype?: string }[] = [];
  const tokenizados: string[][] = [];
  const carregar = <T>(origem: string, opcoes: Omit<(typeof cargas)[number], "origem">, resultado: T) => {
    cargas.push({ origem, ...opcoes });
    return Promise.resolve(resultado);
  };
  return {
    cargas,
    tokenizados,
    carregarBiblioteca: () =>
      Promise.resolve({
        AutoTokenizer: {
          from_pretrained: (origem: string, opcoes: Omit<(typeof cargas)[number], "origem">) =>
            carregar(origem, opcoes, (textos: string[]) => {
              tokenizados.push(textos);
              return textos;
            }),
        },
        AutoModel: {
          from_pretrained: (origem: string, opcoes: Omit<(typeof cargas)[number], "origem">) =>
            carregar(origem, opcoes, (entradas: unknown) =>
              Promise.resolve({
                sentence_embedding: { tolist: () => (entradas as string[]).map(() => [0.6, 0.8]) },
              }),
            ),
        },
      }),
  };
}

test("CA-7: com os cinco arquivos, carrega só da pasta, uma vez, sem rede e com o prefixo de cada papel", async (t) => {
  const { pasta, daRevisao } = pastaDoModeloCom(t, ARQUIVOS);
  const baixados = redeFalsa(t);
  const biblioteca = bibliotecaFalsa();
  const modelo = modeloDeSemelhancaLocal({ pasta, baixar: true, ...biblioteca });

  const vetores = await modelo.vetorizar("situacao", ["a", "b"]);
  await modelo.vetorizar("fato", ["c"]);

  assert.deepEqual(vetores, [Float32Array.of(0.6, 0.8), Float32Array.of(0.6, 0.8)]);
  assert.deepEqual(biblioteca.tokenizados, [
    ["task: search result | query: a", "task: search result | query: b"],
    ["title: none | text: c"],
  ]);
  assert.deepEqual(biblioteca.cargas, [
    { origem: daRevisao, cache_dir: pasta, local_files_only: true },
    { origem: daRevisao, cache_dir: pasta, local_files_only: true, dtype: "q8" },
  ]);
  assert.deepEqual(baixados, []);
  assert.match(modelo.nome, /embeddinggemma-300m-ONNX@5090578d.*:q8$/);
});

test("a biblioteca instalada lê a pasta local sem usar a rede", async (t) => {
  const { pasta } = pastaDoModeloCom(t, ARQUIVOS);
  const rede = t.mock.method(env, "fetch", () => Promise.reject(new Error("a rede foi usada")));

  await assert.rejects(modeloDeSemelhancaLocal({ pasta, baixar: false }).vetorizar("situacao", ["a"]), SyntaxError);
  assert.equal(rede.mock.callCount(), 0);
});

test("CA-5: pasta parcial e download desligado rejeita dizendo o que falta, sem chamar a biblioteca", async (t) => {
  const { pasta } = pastaDoModeloCom(t, ["config.json", "tokenizer.json", "tokenizer_config.json"]);
  const baixados = redeFalsa(t);
  const biblioteca = bibliotecaFalsa();

  await assert.rejects(
    modeloDeSemelhancaLocal({ pasta, baixar: false, ...biblioteca }).vetorizar("situacao", ["a"]),
    /falta onnx\/model_quantized\.onnx em .* e o download está desligado/,
  );
  assert.deepEqual(biblioteca.cargas, []);
  assert.deepEqual(baixados, []);
});

for (const [falha, responder, mensagemEsperada] of [
  [
    "rede recusada",
    () => {
      throw new TypeError("fetch failed");
    },
    /fetch failed/,
  ],
  ["corpo interrompido no meio", corpoInterrompido, /conexão interrompida/],
  ["resposta HTTP de erro", () => new Response("indisponível", { status: 503 }), /model_quantized\.onnx_data.*503/],
  ["resposta sem corpo", () => new Response(null), /model_quantized\.onnx_data.*200/],
] as const) {
  test(`CA-5: ${falha} nos pesos rejeita sem chamar a biblioteca e sem deixar arquivo incompleto`, async (t) => {
    const { pasta, daRevisao } = pastaDoModeloCom(t, []);
    redeFalsa(t, (arquivo) => (arquivo === PESOS ? responder() : new Response(arquivo)));
    const biblioteca = bibliotecaFalsa();

    await assert.rejects(
      modeloDeSemelhancaLocal({ pasta, baixar: true, ...biblioteca }).vetorizar("fato", ["a"]),
      mensagemEsperada,
    );
    assert.deepEqual(biblioteca.cargas, []);
    assert.deepEqual(readdirSync(join(daRevisao, "onnx")), ["model_quantized.onnx"]);
  });
}

test("CA-6: quando a rede volta, o mesmo modelo baixa só o que falta e carrega", async (t) => {
  const { pasta, daRevisao } = pastaDoModeloCom(t, ["config.json", "tokenizer_config.json"]);
  let redeNoAr = false;
  const baixados = redeFalsa(t, (arquivo) => {
    if (!redeNoAr && arquivo === PESOS) throw new TypeError("fetch failed");
    return new Response(`baixado: ${arquivo}`);
  });
  const modelo = modeloDeSemelhancaLocal({ pasta, baixar: true, ...bibliotecaFalsa() });

  await assert.rejects(modelo.vetorizar("fato", ["a"]), /fetch failed/);
  assert.equal(existsSync(join(daRevisao, PESOS)), false);
  redeNoAr = true;
  baixados.length = 0;

  assert.equal((await modelo.vetorizar("fato", ["a"])).length, 1);
  assert.deepEqual(baixados, [PESOS]);
  assert.equal(readFileSync(join(daRevisao, PESOS), "utf8"), `baixado: ${PESOS}`);
  assert.equal(readFileSync(join(daRevisao, "config.json"), "utf8"), "já estava");
});
