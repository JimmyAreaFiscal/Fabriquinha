import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { ComandoRodado } from "../../../evidencias/publico.ts";
import { Projeto } from "../../../../demandas/publico.ts";
import { AmbienteHostLocal } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { type EntradaDeTestes, VerificacaoDeTestes } from "./testes.ts";

const ambiente = new AmbienteHostLocal();
const worktree = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-comandos-")));
after(() => {
  rmSync(worktree, { recursive: true, force: true });
});
for (const pasta of ["back", "front"]) mkdirSync(join(worktree, pasta));

const projeto = (parcial: Record<string, unknown> = {}) =>
  Projeto.parse({
    nome: "loja",
    branch_base: "main",
    chave_sonarqube: "loja",
    raiz_git: "/repos/loja",
    hospedagem: "github",
    verificacoes: {
      fitness: [{ nome: "f", comando: "true", descricao: "d" }],
      linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: "true" }],
      ...parcial,
    },
  });
const entrada = (
  parcial: Record<string, unknown> = {},
  resto: Partial<EntradaDeTestes & { limiteMs: number }> = {},
) => ({ projeto: projeto(parcial), e2e: false, arquivos: [], ...resto });
/** Roda a verificação de testes na worktree de teste e devolve o registro completo. */
const verificarTestes = ({ limiteMs, ...resto }: ReturnType<typeof entrada>) =>
  new VerificacaoDeTestes(resto).coletar({ ambiente, worktree, limiteMs });
const comE2E = (build: string, execucao: string) => ({
  e2e: [{ caminho_linguagem: "back", comando_build: build, comando_execucao: execucao, codigo_falha: 7 }],
  globs: [{ caminho_linguagem: "back", glob: "back/**/*.ts" }],
});
const rodada = { e2e: true, arquivos: ["back/a.ts"] };

test("CA-1: teste com saída 0 aprova, com o código de saída e o caminho", async () => {
  const v = await verificarTestes(entrada());
  assert.equal(v.tipo, "execucao_testes");
  assert.equal(v.passou, true);
  assert.deepEqual(v.falhas, []);
  const [c] = (v.dados as { comandos: Record<string, unknown>[] }).comandos;
  assert.equal(c?.codigoSaida, 0);
  assert.equal(c.caminho, "back");
  assert.equal(v.logs[0]?.nome, "teste-back.log");
  assert.equal(ComandoRodado.parse(c).log, v.logs[0].nome);
});

test("CA-2: saída diferente de 0 é reprovação técnica", async () => {
  const v = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: "exit 1" }] }),
  );
  assert.equal(v.passou, false);
  assert.deepEqual(v.falhas, [
    { classe: "tecnica", motivo: "exit 1 saiu com código 1", comando: "exit 1", log: "teste-back.log" },
  ]);
});

test("CA-3: comando inexistente é infraestrutura, com o comando e a mensagem do shell", async () => {
  const comando = "comando-que-nao-existe-na-fabriquinha";
  const v = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: comando }] }),
  );
  assert.equal(v.passou, undefined);
  assert.equal(v.falhas[0]?.classe, "infraestrutura");
  assert.equal(v.falhas[0].causa, "comando_ausente");
  assert.match(v.falhas[0].motivo, /comando-que-nao-existe-na-fabriquinha: .*not found/);
});

test("CA-4: passar do tempo limite é infraestrutura; morte por sinal é técnica", async () => {
  const lento = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: "sleep 5" }] }, { limiteMs: 100 }),
  );
  assert.equal(lento.passou, undefined);
  assert.deepEqual(lento.falhas, [
    { classe: "infraestrutura", causa: "tempo_limite", motivo: "sleep 5: tempo limite", comando: "sleep 5" },
  ]);

  const morto = await verificarTestes(
    entrada({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: "kill -9 $$" }] }),
  );
  assert.equal(morto.passou, false);
});

test("CA-5: todos os comandos rodam, cada um na pasta da sua linguagem", async () => {
  const v = await verificarTestes(
    entrada({
      linguagens: [
        { caminho: "back", linguagem: "ts", comando_teste: "pwd; exit 1" },
        { caminho: "front", linguagem: "ts", comando_teste: "pwd" },
      ],
    }),
  );
  assert.deepEqual(
    v.logs.map((l) => l.texto.trim()),
    [join(worktree, "back"), join(worktree, "front")],
  );
  assert.equal(v.falhas.length, 1);
});

test("CA-6: build do E2E com saída diferente de 0 reprova e a execução não roda", async () => {
  const v = await verificarTestes(entrada(comE2E("exit 2", "echo rodou"), rodada));
  assert.equal(v.passou, false);
  assert.equal(v.falhas[0]?.classe, "tecnica");
  assert.equal(v.logs.length, 2);
});

test("CA-3: build do E2E inexistente é infraestrutura", async () => {
  const v = await verificarTestes(entrada(comE2E("inexistente-na-fabriquinha", "true"), rodada));
  assert.equal(v.passou, undefined);
  assert.equal(v.falhas[0]?.classe, "infraestrutura");
});

test("CA-7 e CA-8: sem a marca e2e, ou sem arquivo que case com o glob, o E2E não roda", async () => {
  const config = comE2E("exit 2", "exit 2");
  assert.equal((await verificarTestes(entrada(config, { arquivos: ["back/a.ts"] }))).passou, true);
  assert.equal(
    (await verificarTestes(entrada(config, { e2e: true, arquivos: ["front/a.ts", "back/a.md"] }))).passou,
    true,
  );
});

test("CA-9, CA-10 e CA-11: a execução do E2E sai 0, codigo_falha ou outro código", async () => {
  const limpo = await verificarTestes(entrada(comE2E("true", "exit 0"), rodada));
  assert.equal(limpo.passou, true);
  assert.equal(limpo.logs.length, 3);

  const reprovou = await verificarTestes(entrada(comE2E("true", "exit 7"), rodada));
  assert.equal(reprovou.passou, false);
  assert.equal(reprovou.falhas[0]?.classe, "tecnica");

  const inesperado = await verificarTestes(entrada(comE2E("true", "exit 9"), rodada));
  assert.equal(inesperado.passou, undefined);
  assert.deepEqual(inesperado.falhas, [
    {
      classe: "infraestrutura",
      causa: "comando_ausente",
      motivo: "exit 9 saiu com código inesperado 9",
      comando: "exit 9",
    },
  ]);

  const morto = await verificarTestes(entrada(comE2E("true", "kill -9 $$"), rodada));
  assert.equal(morto.passou, undefined);
});

test("a conclusão das linguagens é avisada mesmo sem linguagens configuradas", async () => {
  let avisos = 0;
  const resultado = await verificarTestes(
    entrada(
      { linguagens: [] },
      {
        aoTerminarAsLinguagens: () => {
          avisos++;
        },
      },
    ),
  );
  assert.equal(avisos, 1);
  assert.equal(resultado.passou, true);
  assert.deepEqual(resultado.logs, []);
});

test("executar reduz o registro a uma das três classes: passou, reprovacao ou falha_infraestrutura", async () => {
  const executar = (comando: string, limiteMs?: number) =>
    new VerificacaoDeTestes({
      projeto: projeto({ linguagens: [{ caminho: "back", linguagem: "ts", comando_teste: comando }] }),
      e2e: false,
      arquivos: [],
    }).executar({ ambiente, worktree, limiteMs });

  const passou = await executar("echo ok");
  assert.equal(passou.tipo, "passou");
  assert.deepEqual(passou.relatorio?.logs, [{ nome: "teste-back.log", texto: "ok\n" }]);
  assert.deepEqual(await executar("echo falhou; exit 1"), {
    tipo: "reprovacao",
    motivo: "echo falhou; exit 1 saiu com código 1",
    log: "falhou\n",
  });
  assert.deepEqual(await executar("sleep 5", 100), {
    tipo: "falha_infraestrutura",
    causa: "tempo_limite",
    motivo: "sleep 5: tempo limite",
  });
});

test("o tipo da verificação é testes", () => {
  assert.equal(new VerificacaoDeTestes(entrada()).tipo, "testes");
});
