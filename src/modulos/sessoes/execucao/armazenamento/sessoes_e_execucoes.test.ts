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
  apagarSessoesDosGrupos,
  donoDaExecucao,
  execucoesAbertas,
  gravarSessoesEExecucoes,
  lerSessoesEExecucoes,
  resumosDasSessoesEmLote,
} from "./sessoes_e_execucoes.ts";

const TICKET = { tipo: "ticket", id: "I-1.T1", grupo: "I-1" };
const PERSONA = { tipo: "persona", id: "2" };

test("a lista pela execução traz a sessão e o dono dela, aberta ou terminada, e nada da que não existe", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const escopo = (fim: string | null) => {
    const [resumo] = resumosDasSessoesEmLote(banco, { execucoes: [trabalho_id] });
    assert.partialDeepStrictEqual(resumo, { id: `s-${trabalho_id}`, dono: TICKET });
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
  const antes = lerSessoesEExecucoes(banco, TICKET);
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

  const depois = lerSessoesEExecucoes(banco, TICKET).execucoes;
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
  apagarSessoesDosGrupos(banco, ["I-1"]);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM resposta_automatica").get()?.n, 0);
  fechar();
});

test("as sessões de um dono não se misturam às de outro, e apagar um grupo deixa os donos sem ele", () => {
  const { banco, fechar } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const conversa = { id: "c-1", dono: PERSONA, modo: "interativo" as const, conversa_referencia: "c-1" };
  const execucao = { id: "E-c", trabalho_id: "c-1", inicio: "2026-01-02T00:00:00.000Z", falha: false, persona_id: 2 };
  const vazio = lerSessoesEExecucoes(banco, PERSONA);
  assert.deepEqual(vazio, { sessoes: [], execucoes: [] });

  gravarSessoesEExecucoes(banco, vazio, { sessoes: [conversa], execucoes: [execucao] });
  gravarSessoesEExecucoes(banco, lerSessoesEExecucoes(banco, PERSONA), {
    sessoes: [conversa],
    execucoes: [{ ...execucao, fim: "2026-01-02T00:01:00.000Z" }],
  });

  const lida = lerSessoesEExecucoes(banco, PERSONA);
  assert.deepEqual(lida.sessoes, [conversa]);
  assert.equal(lida.execucoes[0]?.fim, "2026-01-02T00:01:00.000Z");
  assert.deepEqual(lerSessoesEExecucoes(banco, { ...PERSONA, id: "1" }), { sessoes: [], execucoes: [] });
  const idsDoFiltro = (filtro: Parameters<typeof resumosDasSessoesEmLote>[1]) =>
    resumosDasSessoesEmLote(banco, filtro).map(({ id }) => id);
  assert.deepEqual(idsDoFiltro({}), [`s-${trabalho_id}`, "c-1"]);
  assert.deepEqual(idsDoFiltro({ donos: { tipo: "ticket" } }), [`s-${trabalho_id}`]);
  assert.deepEqual(idsDoFiltro({ donos: { tipo: "persona", ids: ["2"] } }), ["c-1"]);
  assert.deepEqual(idsDoFiltro({ donos: { tipo: "persona" }, sessoes: [`s-${trabalho_id}`] }), []);
  assert.deepEqual(idsDoFiltro({ abertas: true }), [`s-${trabalho_id}`]);
  assert.deepEqual(donoDaExecucao(banco, "E-c"), PERSONA);
  assert.deepEqual(donoDaExecucao(banco, trabalho_id), TICKET);
  assert.equal(donoDaExecucao(banco, "nao-existe"), undefined);

  gravarSessoesEExecucoes(banco, lida, { sessoes: lida.sessoes, execucoes: [{ ...execucao, fim: undefined }] });
  assert.deepEqual(
    execucoesAbertas(banco).map(({ id }) => id),
    [trabalho_id, "E-c"],
  );
  apagarSessoesDosGrupos(banco, ["I-1"]);
  assert.deepEqual(idsDoFiltro({}), ["c-1"]);
  fechar();
});
