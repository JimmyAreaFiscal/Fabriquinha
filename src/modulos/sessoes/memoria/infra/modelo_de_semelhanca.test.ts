import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { env } from "@huggingface/transformers";
import { modeloDeSemelhancaLocal } from "./modelo_de_semelhanca.ts";

function bibliotecaFalsa({ noCache }: { noCache: boolean }) {
  const cargas: { local_files_only: boolean; dtype?: string; revision: string; cache_dir: string }[] = [];
  const origens: string[] = [];
  const tokenizados: string[][] = [];
  const carregar = <T>(origem: string, opcoes: (typeof cargas)[number], resultado: T): Promise<T> => {
    origens.push(origem);
    cargas.push(opcoes);
    return opcoes.local_files_only && !noCache
      ? Promise.reject(new Error("não está no cache"))
      : Promise.resolve(resultado);
  };
  return {
    cargas,
    origens,
    tokenizados,
    carregarBiblioteca: () =>
      Promise.resolve({
        AutoTokenizer: {
          from_pretrained: (origem: string, opcoes: (typeof cargas)[number]) =>
            carregar(origem, opcoes, (textos: string[]) => {
              tokenizados.push(textos);
              return textos;
            }),
        },
        AutoModel: {
          from_pretrained: (origem: string, opcoes: (typeof cargas)[number]) =>
            carregar(origem, opcoes, (entradas: unknown) =>
              Promise.resolve({
                sentence_embedding: { tolist: () => (entradas as string[]).map(() => [0.6, 0.8]) },
              }),
            ),
        },
      }),
  };
}

test("com o modelo no cache, não baixa, carrega uma vez só e põe o prefixo de cada papel", async () => {
  const biblioteca = bibliotecaFalsa({ noCache: true });
  const modelo = modeloDeSemelhancaLocal({ pasta: "cache", baixar: true, ...biblioteca });

  const vetores = await modelo.vetorizar("situacao", ["a", "b"]);
  await modelo.vetorizar("fato", ["c"]);

  assert.deepEqual(vetores, [Float32Array.of(0.6, 0.8), Float32Array.of(0.6, 0.8)]);
  assert.deepEqual(biblioteca.tokenizados, [
    ["task: search result | query: a", "task: search result | query: b"],
    ["title: none | text: c"],
  ]);
  assert.deepEqual(
    biblioteca.cargas.map(({ local_files_only, dtype, revision, cache_dir }) => [
      local_files_only,
      dtype,
      revision,
      cache_dir,
    ]),
    [
      [true, undefined, "5090578d9565bb06545b4552f76e6bc2c93e4a66", "cache"],
      [true, "q8", "5090578d9565bb06545b4552f76e6bc2c93e4a66", "cache"],
    ],
  );
  assert.match(modelo.nome, /embeddinggemma-300m-ONNX@5090578d.*:q8$/);
});

test("CA-7: o cache é lido pela pasta da revisão, que não consulta a rede, e só o download usa o nome do repositório", async () => {
  const biblioteca = bibliotecaFalsa({ noCache: false });
  await modeloDeSemelhancaLocal({ pasta: "cache", baixar: true, ...biblioteca }).vetorizar("fato", ["a"]);

  const repositorio = "onnx-community/embeddinggemma-300m-ONNX";
  const daRevisao = join("cache", repositorio, "5090578d9565bb06545b4552f76e6bc2c93e4a66");
  assert.deepEqual(biblioteca.origens, [daRevisao, daRevisao, repositorio, repositorio]);
});

test("sem o modelo no cache, baixa só quando pode", async () => {
  const comPermissao = bibliotecaFalsa({ noCache: false });
  await modeloDeSemelhancaLocal({ pasta: "cache", baixar: true, ...comPermissao }).vetorizar("fato", ["a"]);
  assert.deepEqual(
    comPermissao.cargas.map(({ local_files_only }) => local_files_only),
    [true, true, false, false],
  );

  const semPermissao = bibliotecaFalsa({ noCache: false });
  await assert.rejects(
    modeloDeSemelhancaLocal({ pasta: "cache", baixar: false, ...semPermissao }).vetorizar("fato", ["a"]),
    /não está no cache/,
  );
  assert.deepEqual(
    semPermissao.cargas.map(({ local_files_only }) => local_files_only),
    [true, true],
  );
});

test("a carga que falhou é tentada de novo no uso seguinte", async () => {
  const biblioteca = bibliotecaFalsa({ noCache: true });
  let tentativas = 0;
  const modelo = modeloDeSemelhancaLocal({
    pasta: "cache",
    baixar: false,
    carregarBiblioteca: () =>
      ++tentativas === 1 ? Promise.reject(new Error("fora do ar")) : biblioteca.carregarBiblioteca(),
  });

  await assert.rejects(modelo.vetorizar("fato", ["a"]), /fora do ar/);
  assert.equal((await modelo.vetorizar("fato", ["a"])).length, 1);
  assert.equal(tentativas, 2);
});

test("com a biblioteca instalada, cache vazio e sem baixar, o modelo é indisponível sem usar a rede", async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-modelo-vazio-"));
  try {
    const rede = t.mock.method(env, "fetch", () => Promise.reject(new Error("a rede foi usada")));
    await assert.rejects(
      modeloDeSemelhancaLocal({ pasta, baixar: false }).vetorizar("situacao", ["a"]),
      /o modelo não foi lido de .* e o download está desligado/,
    );
    assert.equal(rede.mock.callCount(), 0);
  } finally {
    rmSync(pasta, { recursive: true, force: true });
  }
});
