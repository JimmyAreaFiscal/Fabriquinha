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
  gravarSessoesEExecucoes,
  lerSessoesEExecucoes,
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
