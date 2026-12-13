/**
 * A entrega da memória da persona: a pasta `memoria/` com a versão atual de cada arquivo, o índice, a pasta que não
 * existe sem memória, a restrição à persona da execução e o descarte do que o agente alterou.
 */
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { entregarMemoriaDaPersona } from "./entrega_da_memoria.ts";
import {
  apagarArquivoDaMemoria,
  criarArquivoDaMemoria,
  editarArquivoDaMemoria,
  reverterArquivoDaMemoria,
} from "./memoria_da_persona.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const T = "2026-10-01T12:00:00.000Z";
const pastas: string[] = [];
after(() => {
  for (const pasta of pastas) rmSync(pasta, { recursive: true, force: true });
});
const novaPastaDaExecucao = (): string => {
  const pasta = mkdtempSync(join(tmpdir(), "entrega-memoria-"));
  pastas.push(pasta);
  return pasta;
};
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

test("entrega a versão atual de cada arquivo e devolve o índice com a primeira linha não vazia", () => {
  const banco = bancoEmMemoria();
  const pasta = novaPastaDaExecucao();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "\n  \n# Testes\n- uma regra", T);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "estilo.md", "# Estilo", T);
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "branco.md", " \n ", T);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "estilo.md", "# Estilo v2", T);
  const indice = entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta);
  assert.deepEqual(
    indice.toSorted((a, b) => a.nome.localeCompare(b.nome)),
    [
      { nome: "branco.md", primeiraLinha: "" },
      { nome: "estilo.md", primeiraLinha: "# Estilo v2" },
      { nome: "testes.md", primeiraLinha: "# Testes" },
    ],
  );
  assert.equal(readFileSync(join(pasta, "memoria", "testes.md"), "utf8"), "\n  \n# Testes\n- uma regra");
  assert.equal(readFileSync(join(pasta, "memoria", "estilo.md"), "utf8"), "# Estilo v2");
});

test("sem arquivos, sem pasta memoria e sem índice; a persona sem memória não recebe a de outra", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes", T);
  const pasta = novaPastaDaExecucao();
  assert.deepEqual(entregarMemoriaDaPersona(banco, REVISAO, pasta), []);
  assert.deepEqual(readdirSync(pasta), []);
});

test("o arquivo apagado some da entrega e a pasta que sobrou da execução anterior é removida", () => {
  const banco = bancoEmMemoria();
  const pasta = novaPastaDaExecucao();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes", T);
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta);
  apagarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", T);
  assert.deepEqual(entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, pasta), []);
  assert.equal(existsSync(join(pasta, "memoria")), false);
});

test("o que o agente alterou na pasta é descartado, e a reversão chega na entrega seguinte", () => {
  const banco = bancoEmMemoria();
  criarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes", T);
  editarArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", "# Testes v2", T);
  const primeira = novaPastaDaExecucao();
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  writeFileSync(join(primeira, "memoria", "testes.md"), "adulterado pelo agente");
  writeFileSync(join(primeira, "memoria", "novo.md"), "criado pelo agente");
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  assert.equal(readFileSync(join(primeira, "memoria", "testes.md"), "utf8"), "# Testes v2");
  assert.deepEqual(readdirSync(join(primeira, "memoria")), ["testes.md"]);
  reverterArquivoDaMemoria(banco, DESENVOLVIMENTO, "testes.md", 1, T);
  entregarMemoriaDaPersona(banco, DESENVOLVIMENTO, primeira);
  assert.equal(readFileSync(join(primeira, "memoria", "testes.md"), "utf8"), "# Testes");
});
