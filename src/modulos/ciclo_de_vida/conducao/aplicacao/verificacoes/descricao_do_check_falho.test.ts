import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { palavras } from "../../../../../shared/nucleo/primitivos.ts";
import type { ModulosDoCiclo } from "../modulos_do_ciclo.ts";
import {
  arquivoDoLogDoCheck,
  baixarLogDoCheckFalho,
  descricaoDoCheckFalho,
  LIMITE_DE_PALAVRAS_DA_DESCRICAO,
} from "./descricao_do_check_falho.ts";

const CHECK = { nome: "Test / windows", url: "https://ci/job/1" };
const ABERTURA = "O check Test / windows falhou no PR https://h/pr/7 (https://ci/job/1).";
const erroDoTsc = (i: number) => `src/m${String(i)}.ts(1,1): error TS2322: tipo errado ${String(i)}`;

test("CA-2: sem o log da plataforma, a descrição traz só o nome e o link", () => {
  assert.equal(descricaoDoCheckFalho(ABERTURA, CHECK, undefined), ABERTURA);
});

test("log sem formato conhecido traz o arquivo do log, sem linhas de falha", () => {
  const descricao = descricaoDoCheckFalho(ABERTURA, CHECK, "tudo certo por aqui");
  assert.equal(
    descricao,
    `${ABERTURA}\n\nO log completo dos passos que falharam está em ci-Test_windows.log, entre os logs da devolução.`,
  );
});

test("CA-1: com o log, a descrição traz o link e as linhas de falha dentro de uma cerca", () => {
  const descricao = descricaoDoCheckFalho(ABERTURA, CHECK, [erroDoTsc(0), erroDoTsc(1)].join("\n"));
  assert.ok(descricao.startsWith(ABERTURA));
  assert.ok(descricao.includes("ci-Test_windows.log"));
  assert.ok(descricao.endsWith(`Linhas das falhas:\n\n\`\`\`\n${erroDoTsc(0)}\n${erroDoTsc(1)}\n\`\`\``));
});

test("as falhas além do limite ficam de fora, com o aviso de quantas", () => {
  const erros = Array.from({ length: 500 }, (_, i) => erroDoTsc(i));
  const padrao = descricaoDoCheckFalho(ABERTURA, CHECK, erros.join("\n"));
  assert.ok(palavras(padrao) <= LIMITE_DE_PALAVRAS_DA_DESCRICAO);
  const menor = descricaoDoCheckFalho(ABERTURA, CHECK, erros.join("\n"), 150);
  assert.ok(palavras(menor) <= 150);
  const omitidas = Number(/\((\d+) linhas de falha omitidas: veja o log completo\)/.exec(menor)?.[1]);
  const mantidas = menor.split("\n").filter((linha) => linha.startsWith("src/m")).length;
  assert.ok(mantidas > 0 && mantidas + omitidas === 500);
  assert.ok(
    menor.split("\n").filter((linha) => linha.startsWith("src/m")).length <
      padrao.split("\n").filter((linha) => linha.startsWith("src/m")).length,
  );
});

test("o nome do arquivo do log troca o que não é palavra, ponto ou hífen", () => {
  assert.equal(arquivoDoLogDoCheck("ci/lint (linux)"), "ci-ci_lint_linux_.log");
  assert.equal(arquivoDoLogDoCheck("windows"), "ci-windows.log");
});

test("baixa o log do check e, quando a plataforma falha, anota o motivo e segue sem ele", async () => {
  const projeto = { nome: "loja", raiz_git: "/r", hospedagem: "github" } as const;
  const pasta = mkdtempSync(join(tmpdir(), "log-do-check-"));
  const log = join(pasta, "operacao.log");
  const entrega = { logDoCheckFalho: () => Promise.resolve("o log") } as unknown as ModulosDoCiclo["repositorio"];
  const recusa = {
    logDoCheckFalho: () => Promise.reject(new Error("gh auth login")),
  } as unknown as ModulosDoCiclo["repositorio"];

  assert.equal(await baixarLogDoCheckFalho(entrega, projeto, "7", CHECK, log), "o log");
  assert.equal(await baixarLogDoCheckFalho(recusa, projeto, "7", CHECK, log), undefined);
  assert.match(
    readFileSync(log, "utf8"),
    /não baixou o log do check Test \/ windows; o ticket corretivo vai só com o link: Error: gh auth login/,
  );
});
