/**
 * A faxina das demandas terminais: só as demandas `concluida`, `cancelada` e `arquivada` perdem a `saida/` das execuções
 * (CA-2 e CA-3), a falha de uma não para as outras e volta na rodada seguinte (CA-7), e a demanda já limpa não é limpa de
 * novo (CA-8).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  destravarPastaParaEscrita,
  MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA,
  travarPastaContraEscrita,
} from "../../../../../apoio-testes/pasta_travada.ts";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { comSessoesDoContexto, pastasDoProcesso } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import type { EstadoDemanda } from "../../processo/publico.ts";
import { faxinaDasDemandasTerminais } from "./faxina_das_demandas_terminais.ts";

const abrirBanco = fabricaDeBancosTemporarios();
const INICIO = "2026-01-01T00:00:00.000Z";
const relogio = relogioFixo("2026-02-02T00:00:00.000Z");

function cenario() {
  const { banco, raiz } = abrirBanco();
  cadastrarProjetoLoja(banco);
  return { banco, raiz, sessoes: montarSessoesDeAgente({ banco }) };
}

function demandaComExecucoes(
  { banco, raiz }: { banco: DatabaseSync; raiz: string },
  id: string,
  estado: EstadoDemanda,
  execucoes: Record<string, { aberta?: boolean }>,
): void {
  gravarAgregadoPronto(banco, agregadoNoEstado(id, estado));
  const ref = { demanda_id: id, ticket_id: 1 };
  comSessoesDoContexto(banco, ref, (x) => ({
    ...x,
    sessoes: Object.keys(execucoes).map((execucao) => ({
      id: `s-${execucao}`,
      ...ref,
      modo: "autonomo",
      conversa_referencia: "c",
    })),
    execucoes: Object.entries(execucoes).map(([execucao, { aberta = false }]) => ({
      id: execucao,
      trabalho_id: `s-${execucao}`,
      inicio: INICIO,
      ...(!aberta && { fim: INICIO }),
      falha: false,
    })),
  }));
  for (const execucao of Object.keys(execucoes)) {
    const { dir } = pastasDoProcesso(raiz, execucao);
    mkdirSync(join(dir, "saida", "build"), { recursive: true });
    writeFileSync(join(dir, "prompt.md"), "prompt");
    writeFileSync(join(dir, "log"), "log");
    writeFileSync(join(dir, "saida", "tela.png"), "12345");
    writeFileSync(join(dir, "saida", "build", "lib.rlib"), "123");
  }
}

const saida = (raiz: string, execucao: string) => join(pastasDoProcesso(raiz, execucao).dir, "saida");
const passosRegistrados = (banco: DatabaseSync) =>
  banco
    .prepare("SELECT demanda_id, passo, feito_em FROM faxina_demanda ORDER BY demanda_id")
    .all()
    .map((linha) => ({ ...linha }));

test("apaga a saida das execuções das demandas terminais, registra o passo e deixa o resto da pasta", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
  demandaComExecucoes(c, "I-2", "cancelada", { e2: {}, e3: {} });
  gravarAgregadoPronto(c.banco, agregadoNoEstado("I-3", "arquivada"));
  const log: string[] = [];
  const resultado = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, (texto) => log.push(texto));
  assert.deepEqual(resultado, { demandasLimpas: ["I-1", "I-2", "I-3"], bytesLiberados: 24 });
  for (const execucao of ["e1", "e2", "e3"]) {
    assert.equal(existsSync(saida(c.raiz, execucao)), false);
    assert.equal(existsSync(join(pastasDoProcesso(c.raiz, execucao).dir, "prompt.md")), true);
    assert.equal(existsSync(pastasDoProcesso(c.raiz, execucao).log), true);
  }
  assert.deepEqual(
    passosRegistrados(c.banco).map(({ demanda_id, passo, feito_em }) => [demanda_id, passo, feito_em]),
    ["I-1", "I-2", "I-3"].map((id) => [id, "saida_removida", "2026-02-02T00:00:00.000Z"]),
  );
  assert.deepEqual(log, ["faxina das demandas terminais: 3 demandas limpas (I-1, I-2, I-3), 24 bytes liberados"]);
});

test("a demanda em andamento não perde a saida, nem a terminal com execução ainda aberta até ela fechar", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "em_execucao", { e1: { aberta: true } });
  demandaComExecucoes(c, "I-2", "cancelada", { e2: { aberta: true } });
  const log: string[] = [];
  const registrar = (texto: string) => log.push(texto);
  assert.deepEqual(await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar), {
    demandasLimpas: [],
    bytesLiberados: 0,
  });
  assert.equal(existsSync(join(saida(c.raiz, "e1"), "tela.png")), true);
  assert.equal(existsSync(join(saida(c.raiz, "e2"), "build", "lib.rlib")), true);
  assert.deepEqual(passosRegistrados(c.banco), []);
  assert.deepEqual(log, []);
  c.banco.prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = 'e2'").run(INICIO);
  const depois = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
  assert.deepEqual(depois.demandasLimpas, ["I-2"]);
  assert.equal(existsSync(saida(c.raiz, "e1")), true);
});

test(
  "a falha ao apagar vai ao log com o caminho, as outras demandas são limpas e a falha volta na rodada seguinte",
  { skip: MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA },
  async () => {
    const c = cenario();
    demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
    demandaComExecucoes(c, "I-2", "concluida", { e2: {} });
    const travada = join(saida(c.raiz, "e1"), "build");
    travarPastaContraEscrita(travada);
    const log: string[] = [];
    const registrar = (texto: string) => log.push(texto);
    try {
      const primeira = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
      assert.deepEqual(primeira, { demandasLimpas: ["I-2"], bytesLiberados: 8 });
      assert.equal(log.length, 2);
      assert.match(log[0] ?? "", new RegExp(`a I-1 não foi limpa: .*${travada}`));
      assert.match(log[1] ?? "", /1 demandas limpas \(I-2\), 8 bytes liberados/);
      assert.deepEqual(
        passosRegistrados(c.banco).map((passo) => passo.demanda_id),
        ["I-2"],
      );
    } finally {
      destravarPastaParaEscrita(travada);
    }
    const segunda = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
    assert.equal(segunda.demandasLimpas.join(), "I-1");
    assert.equal(existsSync(saida(c.raiz, "e1")), false);
  },
);

test("a demanda já limpa não aparece na rodada seguinte", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
  const log: string[] = [];
  const registrar = (texto: string) => log.push(texto);
  await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
  log.length = 0;
  assert.deepEqual(await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar), {
    demandasLimpas: [],
    bytesLiberados: 0,
  });
  assert.deepEqual(log, []);
});
