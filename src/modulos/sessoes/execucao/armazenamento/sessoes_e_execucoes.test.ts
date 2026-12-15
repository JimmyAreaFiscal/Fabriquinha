import assert from "node:assert/strict";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import {
  apagarSessoesDasDemandas,
  contextoDaExecucao,
  execucoesAbertas,
  gravarSessoesEExecucoes,
  lerSessoesEExecucoes,
  resumoDaConversaComPersona,
  resumosDasSessoesEmLote,
} from "./sessoes_e_execucoes.ts";

test("a lista pela execução traz a sessão e o ticket dela, aberta ou terminada, e nada da que não existe", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const escopo = (fim: string | null) => {
    const [resumo] = resumosDasSessoesEmLote(banco, { execucoes: [trabalho_id] });
    assert.partialDeepStrictEqual(resumo, { id: `s-${trabalho_id}`, demanda_id: "I-1", ticket_id: 1 });
    assert.equal(resumo?.execucoes.find((e) => e.id === trabalho_id)?.fim, fim);
  };
  escopo(null);
  banco.prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = ?").run("2026-01-02T00:00:00.000Z", trabalho_id);
  escopo("2026-01-02T00:00:00.000Z");
  assert.deepEqual(resumosDasSessoesEmLote(banco, { execucoes: ["inexistente"] }), []);
  fechar();
});

test("a persona da execução é gravada e lida, e a execução anterior à atribuição segue sem persona", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const contexto = { demanda_id: "I-1", ticket_id: 1 };
  const antes = lerSessoesEExecucoes(banco, contexto);
  assert.equal(antes.execucoes[0]?.persona_id, undefined);

  gravarSessoesEExecucoes(banco, antes, {
    ...antes,
    execucoes: [
      ...antes.execucoes,
      {
        id: "E-nova",
        trabalho_id: `s-${trabalho_id}`,
        inicio: "2026-01-02T00:00:00.000Z",
        falha: false,
        persona_id: 2,
      },
    ],
  });

  const depois = lerSessoesEExecucoes(banco, contexto).execucoes;
  assert.deepEqual(
    depois.map((e) => [e.id, e.persona_id]),
    [
      [trabalho_id, undefined],
      ["E-nova", 2],
    ],
  );
  assert.equal(
    banco.prepare("SELECT persona_id FROM processo_do_trabalho WHERE id = ?").get(trabalho_id)?.persona_id,
    null,
  );
  banco
    .prepare(
      "INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em) VALUES ('p', 'r', 'E-nova', 2, '2026-01-02T00:00:00.000Z')",
    )
    .run();
  apagarSessoesDasDemandas(banco, ["I-1"]);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM resposta_automatica").get()?.n, 0);
  fechar();
});

const donoDaExecucaoAberta = (aberta: ReturnType<typeof execucoesAbertas>[number]) => [
  aberta.id,
  "persona_id" in aberta ? aberta.persona_id : aberta.demanda_id,
];

test("a conversa com a persona é gravada e lida pela persona, sem aparecer entre as sessões de ticket", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const conversa = { id: "c-1", persona_id: 2, modo: "interativo" as const, conversa_referencia: "c-1" };
  const execucao = { id: "E-c", trabalho_id: "c-1", inicio: "2026-01-02T00:00:00.000Z", falha: false, persona_id: 2 };
  const vazio = lerSessoesEExecucoes(banco, { persona_id: 2 });
  assert.deepEqual(vazio, { sessoes: [], execucoes: [] });

  gravarSessoesEExecucoes(banco, vazio, { sessoes: [conversa], execucoes: [execucao] });
  gravarSessoesEExecucoes(banco, lerSessoesEExecucoes(banco, { persona_id: 2 }), {
    sessoes: [conversa],
    execucoes: [{ ...execucao, fim: "2026-01-02T00:01:00.000Z" }],
  });

  const lida = lerSessoesEExecucoes(banco, { persona_id: 2 });
  assert.deepEqual(lida.sessoes, [conversa]);
  assert.equal(lida.execucoes[0]?.fim, "2026-01-02T00:01:00.000Z");
  assert.deepEqual(lerSessoesEExecucoes(banco, { persona_id: 1 }), { sessoes: [], execucoes: [] });
  assert.deepEqual(
    lerSessoesEExecucoes(banco, { demanda_id: "I-1", ticket_id: null }).sessoes.map((s) => s.id),
    [`s-${trabalho_id}`],
  );
  assert.deepEqual(
    resumosDasSessoesEmLote(banco).map((s) => s.id),
    [`s-${trabalho_id}`],
  );
  assert.deepEqual(resumosDasSessoesEmLote(banco, { abertas: true }).length, 1);
  assert.deepEqual(contextoDaExecucao(banco, "E-c"), { persona_id: 2 });
  assert.deepEqual(contextoDaExecucao(banco, trabalho_id), { demanda_id: "I-1", ticket_id: 1 });
  assert.equal(contextoDaExecucao(banco, "nao-existe"), undefined);
  assert.deepEqual(execucoesAbertas(banco).map(donoDaExecucaoAberta), [[trabalho_id, "I-1"]]);

  gravarSessoesEExecucoes(banco, lida, { sessoes: lida.sessoes, execucoes: [{ ...execucao, fim: undefined }] });
  assert.deepEqual(execucoesAbertas(banco).map(donoDaExecucaoAberta), [
    [trabalho_id, "I-1"],
    ["E-c", 2],
  ]);
  apagarSessoesDasDemandas(banco, ["I-1"]);
  assert.deepEqual(lerSessoesEExecucoes(banco, { persona_id: 2 }).sessoes, [conversa]);
  fechar();
});

test("a conversa de uma persona que não existe não é gravada", () => {
  const { banco, fechar } = abrirBancoTemporario();
  const vazio = lerSessoesEExecucoes(banco, { persona_id: 999 });
  assert.throws(() => {
    gravarSessoesEExecucoes(banco, vazio, {
      sessoes: [{ id: "c-1", persona_id: 999, modo: "interativo", conversa_referencia: "c-1" }],
      execucoes: [],
    });
  }, /FOREIGN KEY constraint failed/);
  fechar();
});

test("o resumo da conversa traz a persona e as execuções, e a sessão de ticket ou inexistente não é conversa", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const conversa = { id: "c-1", persona_id: 2, modo: "interativo" as const, conversa_referencia: "c-1" };
  const execucao = { id: "E-c", trabalho_id: "c-1", inicio: "2026-01-02T00:00:00.000Z", falha: false, persona_id: 2 };
  gravarSessoesEExecucoes(banco, lerSessoesEExecucoes(banco, { persona_id: 2 }), {
    sessoes: [conversa],
    execucoes: [execucao],
  });

  assert.deepEqual(resumoDaConversaComPersona(banco, "c-1"), { ...conversa, execucoes: [{ ...execucao, fim: null }] });
  assert.equal(resumoDaConversaComPersona(banco, `s-${trabalho_id}`), undefined);
  assert.equal(resumoDaConversaComPersona(banco, "nao-existe"), undefined);
  fechar();
});
