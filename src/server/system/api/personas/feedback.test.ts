/**
 * As rotas do feedback à persona autora: a persona vem do artefato (commit, decisão, evidência, resposta automática), o
 * artefato sem persona e o texto vazio são recusados com 400 sem gravar, e só o feedback pendente muda ou some.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  comEvidencia,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { PaginaDaDemanda } from "../contrato/demanda.ts";
import { EntradaDaMemoriaDaPersona, ListaDeEntradasDaMemoria } from "../contrato/personas.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const EM = "2026-01-01T00:00:00.000Z";

async function demandaComArtefatosDeTresPersonas() {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const personaDe = (nome: string) => Number(banco.prepare("SELECT id FROM persona WHERE nome = ?").get(nome)?.id);
  const desenvolvimento = personaDe("Desenvolvimento");
  const revisao = personaDe("Revisão");
  const encerramento = personaDe("Encerramento");
  const agenteDe = (ticket: number) => ({ tipo: "agente" as const, trabalho_id: `e-I-1-T${String(ticket)}` });
  const base = agregadoNoEstado("I-1", "em_execucao");
  const decisao = {
    demanda_id: "I-1",
    ticket_id: 2,
    decisao_id: 1,
    gate: "gate_demanda",
    resultado: "aprovado",
    por: agenteDe(2),
    em: EM,
  };
  const agregado = comEvidencia(
    comEvidencia(
      { ...base, decisoes: [decisao] as unknown as typeof base.decisoes },
      { tipo: "execucao_testes", dados: {}, ticket_id: 3 },
      agenteDe(3),
    ),
    { tipo: "relatorio_sonar", dados: {}, ticket_id: 1 },
    agenteDe(1),
  );
  gravarAgregadoPronto(banco, agregado);
  for (const [ticket, persona] of [
    [3, desenvolvimento],
    [2, revisao],
    [1, encerramento],
  ] as const) {
    abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: ticket });
    banco
      .prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?")
      .run(persona, agenteDe(ticket).trabalho_id);
  }
  const commit = (sha: string, ticket: number, persona: number | null) =>
    banco
      .prepare(
        "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-1', ?, 'm', ?, ?)",
      )
      .run(sha, ticket, EM, persona);
  commit("a".repeat(40), 3, desenvolvimento);
  commit("b".repeat(40), 2, null);
  banco
    .prepare(
      "INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em) VALUES ('Corrijo?', 'Sim', ?, ?, ?)",
    )
    .run(agenteDe(3).trabalho_id, desenvolvimento, EM);

  const { pedir } = await servir(banco);
  const pagina = PaginaDaDemanda.parse((await pedir("/api/demandas/I-1")).json());
  const enviar = (artefato_tipo: string, artefato_id: string, texto = "mensagens de commit no imperativo") =>
    pedir("/api/personas/feedback", {
      metodo: "POST",
      corpo: { demanda_id: "I-1", artefato_tipo, artefato_id, texto },
    });
  const listar = async (persona: number) =>
    ListaDeEntradasDaMemoria.parse((await pedir(`/api/personas/${String(persona)}/feedback`)).json());
  return { banco, pedir, pagina, enviar, listar, desenvolvimento, revisao, encerramento };
}

test("CA-1 e CA-4: o feedback no commit e na resposta automática entra pendente na Desenvolvimento, com o artefato", async () => {
  const { enviar, listar, desenvolvimento } = await demandaComArtefatosDeTresPersonas();
  const noCommit = await enviar("commit", "a".repeat(40));
  assert.equal(noCommit.status, 200);
  const entrada = EntradaDaMemoriaDaPersona.parse(noCommit.json());
  assert.deepEqual(
    [entrada.persona_id, entrada.fonte, entrada.artefato_tipo, entrada.artefato_id, entrada.reprocessamento_id],
    [desenvolvimento, "feedback", "commit", "a".repeat(40), undefined],
  );
  assert.equal((await enviar("resposta", `e-I-1-T3@${EM}`, "responda sem rodeios")).status, 200);
  assert.deepEqual(
    (await listar(desenvolvimento)).map(({ artefato_tipo, texto }) => [artefato_tipo, texto]),
    [
      ["commit", "mensagens de commit no imperativo"],
      ["resposta", "responda sem rodeios"],
    ],
  );
});

test("CA-2 e CA-3: o feedback na decisão cai na Revisão e o da evidência na Encerramento, não na Desenvolvimento", async () => {
  const { enviar, listar, pagina, desenvolvimento, revisao, encerramento } = await demandaComArtefatosDeTresPersonas();
  const [decisao] = pagina.decisoes;
  const evidencia = pagina.evidencias.find((e) => e.tipo === "relatorio_sonar");
  assert.ok(decisao && evidencia);
  assert.equal((await enviar("decisao", `${decisao.ticket}@${decisao.em}`)).status, 200);
  assert.equal((await enviar("evidencia", `${evidencia.tipo}@${evidencia.em}`)).status, 200);
  assert.deepEqual(
    (await listar(revisao)).map((e) => e.artefato_tipo),
    ["decisao"],
  );
  assert.deepEqual(
    (await listar(encerramento)).map((e) => e.artefato_tipo),
    ["evidencia"],
  );
  assert.deepEqual(await listar(desenvolvimento), []);
});

test("CA-8: o texto vazio responde 400 e nada é gravado", async () => {
  const { enviar, listar, desenvolvimento } = await demandaComArtefatosDeTresPersonas();
  const resposta = await enviar("commit", "a".repeat(40), "   ");
  assert.equal(resposta.status, 400);
  assert.match(resposta.json().erro ?? "", /vazio/);
  assert.deepEqual(await listar(desenvolvimento), []);
});

test("CA-9: o artefato sem persona responde 400 citando-o, e o inexistente 404, sem gravar", async () => {
  const { enviar, listar, desenvolvimento } = await demandaComArtefatosDeTresPersonas();
  const semPersona = await enviar("commit", "b".repeat(40));
  assert.equal(semPersona.status, 400);
  assert.match(semPersona.json().erro ?? "", /o commit b{40} não tem persona autora/);
  assert.equal((await enviar("commit", "c".repeat(40))).status, 404);
  assert.deepEqual(await listar(desenvolvimento), []);
});

test("PATCH troca o texto do pendente e DELETE o apaga; o incorporado é só leitura e responde 409 (CA-6, CA-10)", async () => {
  const { banco, pedir, enviar, listar, desenvolvimento } = await demandaComArtefatosDeTresPersonas();
  const { id } = EntradaDaMemoriaDaPersona.parse((await enviar("commit", "a".repeat(40))).json());
  const editado = await pedir(`/api/personas/feedback/${String(id)}`, {
    metodo: "PATCH",
    corpo: { texto: "texto novo" },
  });
  assert.equal(editado.status, 204);
  assert.deepEqual(
    (await listar(desenvolvimento)).map((e) => e.texto),
    ["texto novo"],
  );
  assert.equal(
    (await pedir(`/api/personas/feedback/${String(id)}`, { metodo: "PATCH", corpo: { texto: " " } })).status,
    400,
  );

  banco.exec(
    `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em) VALUES (${String(desenvolvimento)}, 'I-1', 'sucesso', '${EM}');
     UPDATE entrada_memoria_persona SET reprocessamento_id = last_insert_rowid() WHERE id = ${String(id)}`,
  );
  const caminho = `/api/personas/feedback/${String(id)}`;
  const recusado = await pedir(caminho, { metodo: "PATCH", corpo: { texto: "outro" } });
  assert.equal(recusado.status, 409);
  assert.match(recusado.json().erro ?? "", /só de leitura/);
  assert.equal((await pedir(caminho, { metodo: "DELETE" })).status, 409);
  assert.deepEqual(
    (await listar(desenvolvimento)).map((e) => e.texto),
    ["texto novo"],
  );
});

test("DELETE apaga o feedback pendente e o inexistente responde 404", async () => {
  const { pedir, enviar, listar, desenvolvimento } = await demandaComArtefatosDeTresPersonas();
  const { id } = EntradaDaMemoriaDaPersona.parse((await enviar("commit", "a".repeat(40))).json());
  assert.equal((await pedir(`/api/personas/feedback/${String(id)}`, { metodo: "DELETE" })).status, 204);
  assert.deepEqual(await listar(desenvolvimento), []);
  assert.equal((await pedir(`/api/personas/feedback/${String(id)}`, { metodo: "DELETE" })).status, 404);
});
