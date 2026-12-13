import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  destravarPastaParaEscrita,
  MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA,
  travarPastaContraEscrita,
} from "../../../../../apoio-testes/pasta_travada.ts";
import { pastaDaSaida, pastasDoProcesso } from "../nucleo/pastas_da_execucao.ts";
import { lerTextoTalvezComprimido } from "../../../../shared/armazenamento/texto_comprimido.ts";
import { comprimirLogsEPromptsDasExecucoes, removerSaidasDasExecucoes } from "./limpeza_das_execucoes.ts";

const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-limpeza-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});

function criarExecucao(id: string, conteudos: Record<string, string>): string {
  const { dir } = pastasDoProcesso(raiz, id);
  mkdirSync(join(dir, "saida", "build"), { recursive: true });
  writeFileSync(join(dir, "prompt.md"), "prompt");
  writeFileSync(join(dir, "log"), "log");
  for (const [nome, conteudo] of Object.entries(conteudos)) writeFileSync(join(dir, "saida", nome), conteudo);
  return dir;
}

test("removerSaidasDasExecucoes: apaga só a saida, soma os bytes e ignora execução sem saida", async () => {
  const dir = criarExecucao("a", { "tela.png": "12345", "build/lib.rlib": "123" });
  mkdirSync(pastasDoProcesso(raiz, "sem-saida").dir, { recursive: true });
  assert.equal(pastaDaSaida(raiz, "a"), join(dir, "saida"));
  const bytes = await removerSaidasDasExecucoes(raiz, ["a", "inexistente", "sem-saida"]);
  assert.equal(bytes, 8);
  assert.equal(existsSync(join(dir, "saida")), false);
  assert.equal(existsSync(join(dir, "prompt.md")), true);
  assert.equal(existsSync(join(dir, "log")), true);
  assert.equal(await removerSaidasDasExecucoes(raiz, ["a"]), 0);
});

test("removerSaidasDasExecucoes: pasta abrigada atrás de link perde a saida e o link continua", async () => {
  const abrigo = join(raiz, "espacos", "e", "execucoes", "E-b");
  mkdirSync(join(abrigo, "saida"), { recursive: true });
  writeFileSync(join(abrigo, "saida", "video.webm"), "1234");
  writeFileSync(join(abrigo, "log"), "log");
  const link = pastasDoProcesso(raiz, "b").dir;
  symlinkSync(abrigo, link);
  assert.equal(await removerSaidasDasExecucoes(raiz, ["b"]), 4);
  assert.equal(existsSync(join(abrigo, "saida")), false);
  assert.equal(existsSync(join(abrigo, "log")), true);
  assert.equal(existsSync(link), true);
});

test("removerSaidasDasExecucoes: saida que é link some sem tocar o alvo", async () => {
  const alvo = join(raiz, "arquivos-alvo");
  mkdirSync(join(alvo, "ab"), { recursive: true });
  writeFileSync(join(alvo, "ab", "abc123"), "conteudo");
  const { dir } = pastasDoProcesso(raiz, "d");
  mkdirSync(dir, { recursive: true });
  symlinkSync(alvo, join(dir, "saida"));
  assert.equal(await removerSaidasDasExecucoes(raiz, ["d"]), 0);
  assert.equal(lstatSync(join(dir, "saida"), { throwIfNoEntry: false }), undefined);
  assert.equal(existsSync(join(alvo, "ab", "abc123")), true);
});

test("removerSaidasDasExecucoes: recusa pasta da execução que resolve para fora da raiz", async () => {
  const fora = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-fora-")));
  try {
    mkdirSync(join(fora, "saida"));
    writeFileSync(join(fora, "saida", "x"), "1");
    symlinkSync(fora, pastasDoProcesso(raiz, "e").dir);
    await assert.rejects(removerSaidasDasExecucoes(raiz, ["e"]), (erro: Error) => erro.message.includes(fora));
    assert.equal(existsSync(join(fora, "saida", "x")), true);
  } finally {
    rmSync(fora, { recursive: true, force: true });
  }
});

test(
  "removerSaidasDasExecucoes: falha de permissão propaga com o caminho",
  { skip: MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA },
  async () => {
    const dir = criarExecucao("c", { "x.txt": "1" });
    const travada = join(dir, "saida", "build");
    writeFileSync(join(travada, "preso.so"), "1");
    travarPastaContraEscrita(travada);
    try {
      await assert.rejects(removerSaidasDasExecucoes(raiz, ["c"]), (erro: Error) => erro.message.includes(travada));
    } finally {
      destravarPastaParaEscrita(travada);
    }
  },
);

test("comprimirLogsEPromptsDasExecucoes: log e prompt.md viram .zst, o resto fica, e a segunda chamada não libera nada", async () => {
  const dir = criarExecucao("z1", { "tela.png": "12345" });
  const texto = "linha do log\n".repeat(300);
  writeFileSync(join(dir, "log"), texto);
  writeFileSync(join(dir, "prompt.md"), texto);
  mkdirSync(pastasDoProcesso(raiz, "z-sem-prompt").dir, { recursive: true });
  writeFileSync(join(pastasDoProcesso(raiz, "z-sem-prompt").dir, "log"), texto);
  const bytes = await comprimirLogsEPromptsDasExecucoes(raiz, ["z1", "inexistente", "z-sem-prompt"]);
  assert.ok(bytes > 3 * (texto.length - 100));
  for (const arquivo of ["log", "prompt.md"]) {
    assert.equal(existsSync(join(dir, arquivo)), false);
    assert.equal(lerTextoTalvezComprimido(join(dir, arquivo)), texto);
  }
  assert.equal(existsSync(join(dir, "saida", "tela.png")), true);
  assert.equal(existsSync(join(pastasDoProcesso(raiz, "z-sem-prompt").dir, "log.zst")), true);
  assert.equal(await comprimirLogsEPromptsDasExecucoes(raiz, ["z1"]), 0);
});

test("comprimirLogsEPromptsDasExecucoes: pasta abrigada atrás de link é comprimida no abrigo e recusa pasta fora da raiz", async () => {
  const abrigo = join(raiz, "ambientes", "e", "execucoes", "E-z2");
  mkdirSync(abrigo, { recursive: true });
  writeFileSync(join(abrigo, "log"), "log");
  symlinkSync(abrigo, pastasDoProcesso(raiz, "z2").dir);
  await comprimirLogsEPromptsDasExecucoes(raiz, ["z2"]);
  assert.equal(existsSync(join(abrigo, "log")), false);
  assert.equal(existsSync(join(abrigo, "log.zst")), true);
  const fora = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-fora-")));
  try {
    writeFileSync(join(fora, "log"), "log");
    symlinkSync(fora, pastasDoProcesso(raiz, "z3").dir);
    await assert.rejects(comprimirLogsEPromptsDasExecucoes(raiz, ["z3"]), (erro: Error) => erro.message.includes(fora));
    assert.equal(existsSync(join(fora, "log")), true);
  } finally {
    rmSync(fora, { recursive: true, force: true });
  }
});
