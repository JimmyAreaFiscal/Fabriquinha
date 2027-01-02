/**
 * A faxina das demandas terminais: só as demandas `concluida`, `cancelada` e `arquivada` perdem a `saida/` das execuções
 * (CA-2 e CA-3) e têm o `log`, o `prompt.md` e os logs de operação comprimidos, a demanda em andamento fica intacta, a
 * falha de uma não para as outras e volta na rodada seguinte (CA-7), e a demanda já limpa não é limpa de novo (CA-8).
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, statSync, writeFileSync } from "node:fs";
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
import { comSessoesDoTicket, pastasDoProcesso, donoDoTicket } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import { montarSessoesDeAgente } from "../../../sessoes/publico.ts";
import { lerTextoTalvezComprimido } from "../../../../shared/infra/texto_comprimido.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import type { EstadoDemanda } from "../../processo/publico.ts";
import { faxinaDasDemandasTerminais } from "./faxina_das_demandas_terminais.ts";
import { registrarPassoDaFaxina } from "../../despacho/publico.ts";

const abrirBanco = fabricaDeBancosTemporarios();
const INICIO = "2026-01-01T00:00:00.000Z";
const relogio = relogioFixo("2026-02-02T00:00:00.000Z");
const TEXTO = "2026-01-01T00:00:00.000Z uma linha do log\n".repeat(100);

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
  comSessoesDoTicket(banco, ref, (x) => ({
    ...x,
    sessoes: Object.keys(execucoes).map((execucao) => ({
      id: `s-${execucao}`,
      dono: donoDoTicket(ref),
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
    writeFileSync(join(dir, "prompt.md"), TEXTO);
    writeFileSync(join(dir, "log"), TEXTO);
    writeFileSync(join(dir, "saida", "tela.png"), "12345");
    writeFileSync(join(dir, "saida", "build", "lib.rlib"), "123");
  }
}

const logDeOperacao = (raiz: string, nome: string) => join(raiz, "execucoes", nome);
const arquivosDaExecucao = (raiz: string, execucao: string) =>
  ["log", "prompt.md"].map((nome) => join(pastasDoProcesso(raiz, execucao).dir, nome));
const bytesDoTexto = Buffer.byteLength(TEXTO);
const bytesLiberadosPorComprimir = (arquivos: string[]) =>
  arquivos.reduce((soma, arquivo) => soma + bytesDoTexto - statSync(`${arquivo}.zst`).size, 0);

const saida = (raiz: string, execucao: string) => join(pastasDoProcesso(raiz, execucao).dir, "saida");
const passosRegistrados = (banco: DatabaseSync) =>
  banco
    .prepare("SELECT demanda_id, passo, feito_em FROM faxina_demanda ORDER BY demanda_id")
    .all()
    .map((linha) => ({ ...linha }));

test("apaga a saida e comprime log, prompt e logs de operação das demandas terminais, registra os passos e deixa o resto", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
  demandaComExecucoes(c, "I-2", "cancelada", { e2: {}, e3: {} });
  gravarAgregadoPronto(c.banco, agregadoNoEstado("I-3", "arquivada"));
  const operacao = ["encerramento-I-1.log", "planejamento-I-2.log", "encerramento-I-2.R1.log"];
  for (const nome of operacao) writeFileSync(logDeOperacao(c.raiz, nome), TEXTO);
  writeFileSync(logDeOperacao(c.raiz, "encerramento-I-1.json"), "{}");
  const log: string[] = [];
  const resultado = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, (texto) => log.push(texto));
  const comprimidos = [
    ...["e1", "e2", "e3"].flatMap((execucao) => arquivosDaExecucao(c.raiz, execucao)),
    ...operacao.map((nome) => logDeOperacao(c.raiz, nome)),
  ];
  assert.deepEqual(resultado, {
    demandasLimpas: ["I-1", "I-2", "I-3"],
    bytesLiberados: 24 + bytesLiberadosPorComprimir(comprimidos),
  });
  for (const arquivo of comprimidos) {
    assert.equal(existsSync(arquivo), false);
    assert.equal(lerTextoTalvezComprimido(arquivo), TEXTO);
  }
  for (const execucao of ["e1", "e2", "e3"]) assert.equal(existsSync(saida(c.raiz, execucao)), false);
  assert.equal(existsSync(logDeOperacao(c.raiz, "encerramento-I-1.json")), true);
  assert.deepEqual(
    passosRegistrados(c.banco).map(({ demanda_id, passo, feito_em }) => [demanda_id, passo, feito_em]),
    ["I-1", "I-2", "I-3"].flatMap((id) =>
      ["log_e_prompt_comprimidos", "saida_removida", "transcripts_compactados"].map((passo) => [
        id,
        passo,
        "2026-02-02T00:00:00.000Z",
      ]),
    ),
  );
  assert.deepEqual(log, [
    `faxina das demandas terminais: 3 demandas limpas (I-1, I-2, I-3), ${String(resultado.bytesLiberados)} bytes liberados`,
  ]);
});

test("compacta o transcript das sessões da demanda terminal e deixa o da demanda em andamento com as imagens em base64", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
  demandaComExecucoes(c, "I-2", "em_execucao", { e2: {} });
  const imagem = Buffer.from("imagem-da-conversa");
  const transcript = (sessao: string) => {
    const pasta = join(c.raiz, "sessoes", sessao);
    mkdirSync(pasta, { recursive: true });
    const arquivo = join(pasta, `2026-01-01T00-00-00-000Z_${sessao}.jsonl`);
    const bloco = { type: "image", data: imagem.toString("base64"), mimeType: "image/png" };
    writeFileSync(arquivo, JSON.stringify({ type: "message", message: { role: "toolResult", content: [bloco] } }));
    return arquivo;
  };
  const daTerminal = transcript("s-e1");
  const daEmAndamento = transcript("s-e2");
  const resultado = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, () => undefined);
  assert.deepEqual(resultado.demandasLimpas, ["I-1"]);
  assert.equal(existsSync(daTerminal), false);
  assert.doesNotMatch(lerTextoTalvezComprimido(daTerminal) ?? "", /"data":"aW1hZ2Vt/);
  assert.equal(existsSync(daEmAndamento), true);
  assert.match(lerTextoTalvezComprimido(daEmAndamento) ?? "", /"data":"aW1hZ2Vt/);
});

test("a demanda em andamento não perde a saida nem comprime log e prompt, nem a terminal com execução ainda aberta até ela fechar", async () => {
  const c = cenario();
  demandaComExecucoes(c, "I-1", "em_execucao", { e1: { aberta: true } });
  demandaComExecucoes(c, "I-2", "cancelada", { e2: { aberta: true } });
  writeFileSync(logDeOperacao(c.raiz, "planejamento-I-1.log"), TEXTO);
  const log: string[] = [];
  const registrar = (texto: string) => log.push(texto);
  assert.deepEqual(await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar), {
    demandasLimpas: [],
    bytesLiberados: 0,
  });
  assert.equal(existsSync(join(saida(c.raiz, "e1"), "tela.png")), true);
  assert.equal(existsSync(join(saida(c.raiz, "e2"), "build", "lib.rlib")), true);
  for (const arquivo of [...arquivosDaExecucao(c.raiz, "e1"), ...arquivosDaExecucao(c.raiz, "e2")]) {
    assert.equal(existsSync(arquivo), true);
    assert.equal(existsSync(`${arquivo}.zst`), false);
  }
  assert.equal(existsSync(logDeOperacao(c.raiz, "planejamento-I-1.log")), true);
  assert.deepEqual(passosRegistrados(c.banco), []);
  assert.deepEqual(log, []);
  c.banco.prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = 'e2'").run(INICIO);
  const depois = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
  assert.deepEqual(depois.demandasLimpas, ["I-2"]);
  assert.equal(existsSync(saida(c.raiz, "e1")), true);
  assert.equal(existsSync(`${arquivosDaExecucao(c.raiz, "e2")[0] ?? ""}.zst`), true);
  assert.equal(existsSync(arquivosDaExecucao(c.raiz, "e1")[0] ?? ""), true);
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
      const bytes =
        8 + bytesLiberadosPorComprimir([...arquivosDaExecucao(c.raiz, "e1"), ...arquivosDaExecucao(c.raiz, "e2")]);
      assert.deepEqual(primeira, { demandasLimpas: ["I-2"], bytesLiberados: bytes });
      assert.equal(log.length, 2);
      assert.match(log[0] ?? "", new RegExp(`a I-1 não foi limpa: .*${travada}`));
      assert.match(log[1] ?? "", new RegExp(`1 demandas limpas \\(I-2\\), ${String(bytes)} bytes liberados`));
      assert.deepEqual(
        passosRegistrados(c.banco).map((passo) => [passo.demanda_id, passo.passo]),
        [
          ["I-1", "log_e_prompt_comprimidos"],
          ["I-1", "transcripts_compactados"],
          ["I-2", "log_e_prompt_comprimidos"],
          ["I-2", "saida_removida"],
          ["I-2", "transcripts_compactados"],
        ],
      );
    } finally {
      destravarPastaParaEscrita(travada);
    }
    const segunda = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
    assert.equal(segunda.demandasLimpas.join(), "I-1");
    assert.equal(segunda.bytesLiberados, 3);
    assert.equal(existsSync(saida(c.raiz, "e1")), false);
  },
);

test(
  "a falha ao comprimir vai ao log com o caminho, e a demanda que já tinha a saida removida só repete a compressão",
  { skip: MOTIVO_PARA_PULAR_A_TRAVA_DE_PASTA },
  async () => {
    const c = cenario();
    demandaComExecucoes(c, "I-1", "concluida", { e1: {} });
    registrarPassoDaFaxina(c.banco, "I-1", "saida_removida", relogio.agora());
    const pasta = pastasDoProcesso(c.raiz, "e1").dir;
    travarPastaContraEscrita(pasta);
    const log: string[] = [];
    const registrar = (texto: string) => log.push(texto);
    try {
      const primeira = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
      assert.deepEqual(primeira, { demandasLimpas: [], bytesLiberados: 0 });
      assert.match(log.join("\n"), new RegExp(`a I-1 não foi limpa: .*${pasta}`));
    } finally {
      destravarPastaParaEscrita(pasta);
    }
    const segunda = await faxinaDasDemandasTerminais(c.banco, c.sessoes, relogio, registrar);
    assert.equal(segunda.demandasLimpas.join(), "I-1");
    assert.equal(segunda.bytesLiberados, bytesLiberadosPorComprimir(arquivosDaExecucao(c.raiz, "e1")));
    assert.equal(existsSync(join(saida(c.raiz, "e1"), "tela.png")), true);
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
