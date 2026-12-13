import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import {
  copiarLogsDaDevolucaoParaExecucao,
  gravarLogsDaDevolucao,
  removerLogsDaDevolucao,
} from "./logs_da_devolucao.ts";

const ticket = { demanda_id: "I-1", ticket_id: 5 };
const novaPasta = () => mkdtempSync(join(tmpdir(), "logs-da-devolucao-"));

test("grava em devolucoes/<demanda>/T<ticket>/ e substitui os logs da reprovação anterior (CA-9)", () => {
  const raiz = novaPasta();
  const pasta = gravarLogsDaDevolucao(raiz, ticket, [{ nome: "check.log", texto: "falhou o check" }]);
  assert.equal(pasta, join(raiz, "devolucoes", "I-1", "T5"));
  assert.equal(readFileSync(join(pasta, "check.log"), "utf8"), "falhou o check");

  gravarLogsDaDevolucao(raiz, ticket, [{ nome: "e2e.log", texto: "falhou o e2e" }]);
  assert.deepEqual(readdirSync(pasta), ["e2e.log"]);
});

test("o nome do log não escapa da pasta do ticket", () => {
  const pasta = gravarLogsDaDevolucao(novaPasta(), ticket, [{ nome: "../../fora.log", texto: "x" }]);
  assert.deepEqual(readdirSync(pasta), ["fora.log"]);
});

test("copia os logs para <execução>/devolucao/ e devolve os caminhos, que leem o log inteiro (CA-8)", () => {
  const raiz = novaPasta();
  const execucao = novaPasta();
  const texto = "linha\n".repeat(5000);
  gravarLogsDaDevolucao(raiz, ticket, [{ nome: "check.log", texto }]);

  const caminhos = copiarLogsDaDevolucaoParaExecucao(raiz, ticket, execucao);

  assert.deepEqual(caminhos, [join(execucao, "devolucao", "check.log")]);
  assert.equal(readFileSync(join(execucao, "devolucao", "check.log"), "utf8"), texto);
});

test("sem logs de devolução, a cópia não devolve nada", () => {
  assert.deepEqual(copiarLogsDaDevolucaoParaExecucao(novaPasta(), ticket, novaPasta()), []);
});

test("remover apaga a pasta do ticket e aceita pasta inexistente (CA-10)", () => {
  const raiz = novaPasta();
  gravarLogsDaDevolucao(raiz, ticket, [{ nome: "check.log", texto: "x" }]);
  removerLogsDaDevolucao(raiz, ticket);
  assert.equal(existsSync(join(raiz, "devolucoes", "I-1", "T5")), false);
  removerLogsDaDevolucao(raiz, ticket);
});
