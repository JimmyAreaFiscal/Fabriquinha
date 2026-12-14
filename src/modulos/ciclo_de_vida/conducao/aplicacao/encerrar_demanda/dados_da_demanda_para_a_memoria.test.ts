import assert from "node:assert/strict";
import { test } from "node:test";
import { montarAgregadoDemanda, montarTicket } from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Endereco } from "../../../etapas/publico.ts";
import { Uso } from "../../../../sessoes/publico.ts";
import { montarDemandaParaAMemoria } from "./dados_da_demanda_para_a_memoria.ts";
import { entradasDaJanelaDaExecucao } from "./reprocessamento_da_memoria.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ENCERRAMENTO = 9;

const tentativa = (ticket_id: number, numero: number, resultado?: object) => ({
  ticket: Endereco.doTicket("I-7", ticket_id),
  numero,
  inicio: "2026-01-01T00:00:00.000Z",
  resultado,
});

const decisao = (ticket_id: number, resultado: string, motivo?: string) => ({
  demanda_id: "I-7",
  ticket_id,
  decisao_id: 1,
  gate: "gate_pr",
  resultado,
  motivo,
});

const linhaDeUso = { modelo: "m/x", tokens_cache_leitura: 0, tokens_cache_escrita: 0, custo: null, chamadas: 1 };

const conversaComBashEEdit = [
  { message: { role: "user", content: "faça o ticket" } },
  { message: { role: "assistant", content: [{ type: "toolCall", id: "a", name: "bash", arguments: { c: "ls" } }] } },
  { message: { role: "toolResult", toolCallId: "a", isError: false, content: "conteúdo da ferramenta" } },
  { message: { role: "assistant", content: [{ type: "text", text: "agora edito" }] } },
  { message: { role: "assistant", content: [{ type: "toolCall", id: "b", name: "edit", arguments: {} }] } },
  { message: { role: "toolResult", toolCallId: "b", isError: true, content: "conteúdo da ferramenta" } },
];

const fatos = {
  agregado: montarAgregadoDemanda("I-7", "encerrar", {
    rodadas: [],
    tickets: [
      montarTicket("I-7", 1, "implementar", { titulo: "Cria o módulo", estado: "concluido", rodada_id: 1 }),
      montarTicket("I-7", 2, "implementar", { titulo: "Ajusta a tela", estado: "falhou", rodada_id: 2 }),
      montarTicket("I-7", 3, "implementar", { titulo: "Outro trabalho", estado: "concluido", rodada_id: 3 }),
      montarTicket("I-7", ENCERRAMENTO, "encerrar_demanda", { titulo: "Encerra" }),
    ],
    tentativas: [
      tentativa(1, 1, { tipo: "reprovacao", motivo: "faltou teste" }),
      tentativa(1, 2, { tipo: "sucesso" }),
      tentativa(2, 1, { tipo: "falha_infraestrutura", causa: "cota", motivo: "cota esgotada" }),
      tentativa(3, 1, { tipo: "reprovacao", motivo: "de outra persona" }),
    ],
    decisoes: [
      decisao(1, "reprovado", "nome genérico"),
      decisao(1, "aprovado", "tudo certo"),
      decisao(3, "reprovado", "gate de outro ticket"),
    ],
  }),
  execucoes: [
    { id: "e-1", ticket_id: 1, persona_id: DESENVOLVIMENTO, duracaoMs: 90_000 },
    { id: "e-2", ticket_id: 2, persona_id: DESENVOLVIMENTO, duracaoMs: 5_000 },
    { id: "e-3", ticket_id: 3, persona_id: REVISAO, duracaoMs: 1_000 },
    { id: "e-4", ticket_id: ENCERRAMENTO, persona_id: DESENVOLVIMENTO, duracaoMs: 0 },
  ],
  usoPorExecucao: new Map([
    ["e-1", Uso.de([{ ...linhaDeUso, tokens_entrada: 1000, tokens_saida: 200 }], 1)],
    ["e-3", Uso.de([{ ...linhaDeUso, tokens_entrada: 7, tokens_saida: 7 }], 1)],
  ]),
  conversaPorExecucao: new Map<string, unknown[]>([
    ["e-1", conversaComBashEEdit],
    ["e-3", [{ message: { role: "user", content: "conversa da outra persona" } }]],
  ]),
};

test("CA-5: o demanda.md traz os tickets da persona, as tentativas com o motivo, as reprovações de gate, a duração e os tokens", () => {
  const texto = montarDemandaParaAMemoria(fatos, DESENVOLVIMENTO, ENCERRAMENTO);

  assert.match(texto, /^# Demanda I-7, demanda I-7/);
  assert.match(texto, /### I-7\.T1, Cria o módulo \(estado final: concluido\)/);
  assert.match(texto, /- 1: reprovação técnica: faltou teste\n- 2: sucesso/);
  assert.match(texto, /- gate_pr: nome genérico/);
  assert.match(texto, /- e-1: 90 s, 1000 de entrada e 200 de saída/);
  assert.match(texto, /### I-7\.T2, Ajusta a tela \(estado final: falhou\)/);
  assert.match(texto, /- 1: falha de infraestrutura \(cota\): cota esgotada/);
  assert.match(texto, /- e-2: 5 s, 0 de entrada e 0 de saída/);
});

test("o demanda.md deixa de fora o que é de outra persona, o gate aprovado e o ticket do encerramento", () => {
  const texto = montarDemandaParaAMemoria(fatos, DESENVOLVIMENTO, ENCERRAMENTO);

  assert.doesNotMatch(texto, /Outro trabalho|de outra persona|gate de outro ticket|tudo certo|Encerra|e-3|e-4/);
});

test("o gate sem motivo e a tentativa sem resultado ou interrompida aparecem sem inventar texto", () => {
  const texto = montarDemandaParaAMemoria(
    {
      ...fatos,
      agregado: montarAgregadoDemanda("I-7", "encerrar", {
        tickets: [montarTicket("I-7", 1, "implementar", { estado: "cancelado" })],
        tentativas: [
          tentativa(1, 1),
          tentativa(1, 2, { tipo: "interrompida", por: { tipo: "auditor" } }),
          tentativa(1, 3, { tipo: "interrompida", por: { tipo: "auditor" }, motivo: "parou" }),
        ],
        decisoes: [decisao(1, "reprovado")],
      }),
    },
    DESENVOLVIMENTO,
    ENCERRAMENTO,
  );

  assert.match(texto, /### I-7\.T1, implementar \(estado final: cancelado\)/);
  assert.match(texto, /- 1: sem resultado\n- 2: interrompida\n- 3: interrompida: parou/);
  assert.match(texto, /- gate_pr: sem motivo/);
});

test("o gate reprovado em outro ticket da mesma rodada conta para a persona", () => {
  const texto = montarDemandaParaAMemoria(
    {
      ...fatos,
      agregado: montarAgregadoDemanda("I-7", "encerrar", {
        tickets: [
          montarTicket("I-7", 1, "implementar", { rodada_id: 1 }),
          montarTicket("I-7", 4, "revisar_rodada", { rodada_id: 1 }),
        ],
        decisoes: [decisao(4, "reprovado", "revisão da rodada")],
      }),
    },
    DESENVOLVIMENTO,
    ENCERRAMENTO,
  );

  assert.match(texto, /- gate_pr: revisão da rodada/);
});

test("CA-1, CA-4 e CA-5: a seção da execução traz a conversa em ordem, com o texto entre as chamadas", () => {
  const texto = montarDemandaParaAMemoria(fatos, DESENVOLVIMENTO, ENCERRAMENTO);

  assert.match(
    texto,
    /#### Conversa da execução e-1\nFabriquinha ou usuário: faça o ticket\nChamada bash {"c":"ls"}: funcionou\nAgente: agora edito\nChamada edit {}: falhou/,
  );
  assert.doesNotMatch(texto, /conteúdo da ferramenta/);
});

test("CA-6: a execução sem conversa diz conversa indisponível", () => {
  const texto = montarDemandaParaAMemoria(fatos, DESENVOLVIMENTO, ENCERRAMENTO);

  assert.match(texto, /#### Conversa da execução e-2\nconversa indisponível/);
});

test("CA-7: a conversa de outra persona não entra", () => {
  const texto = montarDemandaParaAMemoria(fatos, DESENVOLVIMENTO, ENCERRAMENTO);

  assert.doesNotMatch(texto, /conversa da outra persona|Conversa da execução e-3/);
});

test("duas execuções na mesma sessão: cada seção traz só as chamadas da janela dela, e a janela vazia fica indisponível", () => {
  const chamada = (timestamp: string, id: string, nome: string) => [
    { timestamp, message: { role: "assistant", content: [{ type: "toolCall", id, name: nome, arguments: {} }] } },
    { timestamp, message: { role: "toolResult", toolCallId: id, isError: false, content: "" } },
  ];
  const entradas = [
    ...chamada("2026-01-01T00:00:05.000Z", "a", "bash"),
    ...chamada("2026-01-01T00:01:05.000Z", "b", "edit"),
  ];
  const primeira = { inicio: "2026-01-01T00:00:00.000Z", duracaoMs: 10_000 };
  const segunda = { inicio: "2026-01-01T00:01:00.000Z", duracaoMs: 10_000 };
  const terceira = { inicio: "2026-01-01T00:02:00.000Z", duracaoMs: 10_000 };
  const semFim = { inicio: "2026-01-01T00:01:00.000Z", duracaoMs: 0 };

  assert.deepEqual(entradasDaJanelaDaExecucao(entradas, primeira), entradas.slice(0, 2));
  assert.deepEqual(entradasDaJanelaDaExecucao(entradas, segunda), entradas.slice(2));
  assert.deepEqual(entradasDaJanelaDaExecucao(entradas, semFim), entradas.slice(2));
  assert.deepEqual(entradasDaJanelaDaExecucao(entradas, terceira), []);
  assert.deepEqual(entradasDaJanelaDaExecucao([{ message: {} }], primeira), []);
  assert.deepEqual(entradasDaJanelaDaExecucao([null, ...entradas], primeira), entradas.slice(0, 2));

  const texto = montarDemandaParaAMemoria(
    {
      ...fatos,
      conversaPorExecucao: new Map([
        ["e-1", entradasDaJanelaDaExecucao(entradas, primeira)],
        ["e-2", entradasDaJanelaDaExecucao(entradas, segunda)],
        ["e-3", []],
      ]),
    },
    DESENVOLVIMENTO,
    ENCERRAMENTO,
  );

  assert.match(texto, /Conversa da execução e-1\nChamada bash \{\}: funcionou\n/);
  assert.doesNotMatch(texto, /e-1\nChamada bash \{\}: funcionou\nChamada edit/);
  assert.match(texto, /Conversa da execução e-2\nChamada edit \{\}: funcionou/);
});
