/**
 * decidirGate, o ponto de entrada único dos gates do motor (todos menos o da demanda): a entrada reprovada pela regra
 * não muda o banco e o erro é o do ensaio do núcleo. A reprovação de cada gate vira entrada da memória das personas que
 * fizeram o que ele reprovou.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoComPullRequestAberto,
  agregadoEmRevisao,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  cenarioRevisao,
  gravarAgregadoPronto,
  INSTANTE_DO_CENARIO,
  REF_GLOBAL,
  REF_RODADA,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { type AgregadoDemanda, carregarDemanda } from "../../processo/publico.ts";
import { type Ator, AUDITOR, Endereco, type NomeGate } from "../../etapas/publico.ts";
import { GATES, decidirGate } from "./gates.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { modulosDoCicloDeTeste } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  ate,
  cenarioDeAjustes,
  concluirComCorrecao,
  DEMANDA as DEMANDA_DOS_AJUSTES,
  MOTIVO,
  reprovarPRRodada,
} from "../../../../../apoio-testes/cenarios/cenario_de_ajustes.ts";
import {
  aprovarGateDoPlanejamento,
  cenarioDePlanejamento,
  reprovarGateDoPlanejamento,
} from "../../../../../apoio-testes/cenarios/cenario_de_planejamento.ts";
import { listarEntradasDaPersona } from "../../../sessoes/publico.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
type Banco = ReturnType<typeof abrirBancoTemporario>["banco"];

interface CasoDeEntradaReprovada {
  nome: Exclude<NomeGate, "gate_demanda">;
  agregado: AgregadoDemanda;
  endereco: Endereco;
  entrada: unknown;
  ator: (banco: ReturnType<typeof abrirBancoTemporario>["banco"]) => Ator;
}

const casos: CasoDeEntradaReprovada[] = [
  {
    nome: "gate_planejamento",
    agregado: agregadoNoEstado("I-1", "gate_planejamento"),
    endereco: Endereco.daDemanda("I-1"),
    entrada: { resultado: "aprovado" },
    ator: () => AUDITOR,
  },
  {
    nome: "gate_pr",
    agregado: agregadoComPullRequestAberto("I-1"),
    endereco: Endereco.daRodada("I-1", 2),
    entrada: { resultado: "aprovado" },
    ator: () => AUDITOR,
  },
  {
    nome: "gate_revisao_rodada",
    agregado: agregadoEmRevisao(),
    endereco: Endereco.daRodada("I-1", 1),
    entrada: {
      resultado: "reprovado",
      motivo: "corrigir",
      correcoes: [],
      defeitos: [{ id: "D-1", descricao: "falha", caso_concreto: "src/a.ts:1 devolve vazio" }],
    },
    ator: (banco) => abrirTrabalhoDoAgente(banco, REF_RODADA),
  },
  {
    nome: "gate_revisao_demanda",
    agregado: agregadoEmRevisao({ integral: true }),
    endereco: Endereco.daDemanda("I-1"),
    entrada: { resultado: "reprovado", motivo: "corrigir" },
    ator: (banco) => abrirTrabalhoDoAgente(banco, REF_GLOBAL),
  },
];

test("CA-4: o gate de revisão da rodada grava o instante do Relogio injetado", async () => {
  const { banco } = await cenarioRevisao();
  const instante = "2030-03-04T05:06:07.000Z";
  const correcao = {
    demanda_id: "I-1",
    ticket_id: 1,
    rodada_id: 1,
    titulo: "corrige",
    descricao: "d",
    arquivos_previstos: [],
    depende: [],
  };
  const { demanda } = await decidirGate(
    modulosDoCicloDeTeste(banco),
    "gate_revisao_rodada",
    Endereco.daRodada("I-1", 1),
    {
      resultado: "reprovado",
      motivo: "corrigir",
      correcoes: [correcao],
      defeitos: [{ id: "D-1", descricao: "falha", caso_concreto: "src/a.ts:1 devolve vazio" }],
    },
    abrirTrabalhoDoAgente(banco, REF_RODADA),
    relogioFixo(instante),
  );
  assert.ok(demanda.rodadas.some((r) => r.estado_alterado_em === instante));
});

for (const { nome, agregado, endereco, entrada, ator } of casos) {
  test(`${nome}: a entrada reprovada pela regra não muda o banco e o erro é o do ensaio do núcleo`, async () => {
    const { banco } = abrirBancoTemporario();
    cadastrarProjetoLoja(banco);
    gravarAgregadoPronto(banco, agregado);
    const decisor = ator(banco);
    const antes = carregarDemanda(banco, "I-1");

    let esperado: unknown;
    try {
      GATES[nome].regra.ensaiar(antes, endereco, entrada, decisor, { agora: INSTANTE_DO_CENARIO });
    } catch (erro) {
      esperado = erro;
    }
    assert.ok(esperado, "o ensaio do núcleo devia reprovar a entrada");

    await assert.rejects(decidirGate(modulosDoCicloDeTeste(banco), nome, endereco, entrada, decisor), (erro) => {
      assert.deepEqual(erro, esperado);
      return true;
    });
    assert.deepEqual(carregarDemanda(banco, "I-1"), antes);
  });
}

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ENCERRAMENTO = 3;

/** Grava a execução do ticket com a persona, ou sem ela (a execução anterior às personas). */
function executarComPersona(banco: Banco, demanda: string, ticket: number, persona: number | undefined): void {
  const id = `e-${demanda}-T${String(ticket)}-${String(persona)}`;
  banco
    .prepare(
      "INSERT INTO trabalho_agentico (id, dono_tipo, dono_id, dono_grupo, modo, conversa_referencia) VALUES (?1, 'ticket', ?2 || '.T' || CAST(?3 AS INTEGER), ?2, 'autonomo', 'c')",
    )
    .run(`s-${id}`, demanda, ticket);
  banco
    .prepare("INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha, persona_id) VALUES (?, ?, ?, 0, ?)")
    .run(id, `s-${id}`, INSTANTE_DO_CENARIO, persona ?? null);
}

const entradasDaPersona = (banco: Banco, persona: number) =>
  listarEntradasDaPersona(banco, persona).map(({ fonte, texto, demanda_id, rodada_id, reprocessamento_id }) => ({
    fonte,
    texto,
    demanda_id,
    rodada_id,
    reprocessamento_id,
  }));

test("CA-1: reprovar o PR da rodada deixa o motivo pendente em cada persona que atuou na rodada", async () => {
  const { banco, ag, prompts } = await cenarioDeAjustes();
  banco.exec("UPDATE ticket_demanda SET etapa = 'revisar_rodada' WHERE ticket_id = 7");
  executarComPersona(banco, DEMANDA_DOS_AJUSTES, 3, DESENVOLVIMENTO);
  executarComPersona(banco, DEMANDA_DOS_AJUSTES, 3, undefined);
  executarComPersona(banco, DEMANDA_DOS_AJUSTES, 7, REVISAO);
  executarComPersona(banco, DEMANDA_DOS_AJUSTES, 8, ENCERRAMENTO);

  await reprovarPRRodada(banco, "faltou teste de borda");

  const pendente = {
    fonte: "reprovacao_gate",
    texto: "faltou teste de borda",
    demanda_id: DEMANDA_DOS_AJUSTES,
    rodada_id: 2,
    reprocessamento_id: undefined,
  };
  for (const persona of [DESENVOLVIMENTO, REVISAO, ENCERRAMENTO]) {
    assert.deepEqual(entradasDaPersona(banco, persona), [pendente], `persona ${String(persona)}`);
  }
  await ate(() => prompts().length === 1);
  await concluirComCorrecao(banco, ag);
});

test("CA-1: a reprovação que a regra recusa não registra entrada em persona nenhuma", async () => {
  const { banco } = await cenarioDeAjustes();
  executarComPersona(banco, DEMANDA_DOS_AJUSTES, 3, DESENVOLVIMENTO);
  await assert.rejects(reprovarPRRodada(banco, MOTIVO, { tipo: "fabriquinha" }));
  assert.deepEqual(entradasDaPersona(banco, DESENVOLVIMENTO), []);
});

test("CA-2: reprovar o gate do planejamento deixa o motivo só na persona que fez o planejar", async () => {
  const { banco } = cenarioDePlanejamento({
    estado: "gate_planejamento",
    estadoDoTicket: "em_execucao",
    comPlano: true,
  });
  executarComPersona(banco, "I-1", 1, DESENVOLVIMENTO);

  await reprovarGateDoPlanejamento(banco, "o plano não cobre o CA-2");

  assert.deepEqual(entradasDaPersona(banco, DESENVOLVIMENTO), [
    {
      fonte: "reprovacao_gate",
      texto: "o plano não cobre o CA-2",
      demanda_id: "I-1",
      rodada_id: undefined,
      reprocessamento_id: undefined,
    },
  ]);
  assert.deepEqual(entradasDaPersona(banco, REVISAO), []);
});

test("aprovar o gate do planejamento não registra entrada", async () => {
  const { banco } = cenarioDePlanejamento({
    estado: "gate_planejamento",
    estadoDoTicket: "em_execucao",
    comPlano: true,
  });
  executarComPersona(banco, "I-1", 1, DESENVOLVIMENTO);
  await aprovarGateDoPlanejamento(banco);
  assert.deepEqual(entradasDaPersona(banco, DESENVOLVIMENTO), []);
});

test("CA-3: a reprovação da revisão da rodada deixa o motivo na persona que implementou, e não na que revisou", async () => {
  const { banco } = await cenarioRevisao();
  executarComPersona(banco, "I-1", 1, DESENVOLVIMENTO);
  const revisor = abrirTrabalhoDoAgente(banco, REF_RODADA);
  banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(REVISAO, revisor.trabalho_id);
  const correcao = {
    demanda_id: "I-1",
    ticket_id: 1,
    rodada_id: 1,
    titulo: "corrige",
    descricao: "d",
    arquivos_previstos: [],
    depende: [],
  };

  await decidirGate(
    modulosDoCicloDeTeste(banco),
    "gate_revisao_rodada",
    Endereco.daRodada("I-1", 1),
    {
      resultado: "reprovado",
      motivo: "faltou o caso vazio",
      correcoes: [correcao],
      defeitos: [{ id: "D-1", descricao: "falha", caso_concreto: "src/a.ts:1 devolve vazio" }],
    },
    revisor,
  );

  assert.deepEqual(entradasDaPersona(banco, DESENVOLVIMENTO), [
    {
      fonte: "reprovacao_gate",
      texto: "faltou o caso vazio",
      demanda_id: "I-1",
      rodada_id: 1,
      reprocessamento_id: undefined,
    },
  ]);
  assert.deepEqual(entradasDaPersona(banco, REVISAO), []);
});
