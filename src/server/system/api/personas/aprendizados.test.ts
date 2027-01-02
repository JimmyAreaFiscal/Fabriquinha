import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirConversaDoAgente,
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { aprenderNaMemoria } from "../../../../modulos/sessoes/publico.ts";
import { PaginaDeAprendizadosDaPersona } from "../contrato/personas.ts";

const data = "2026-10-01T12:00:00.000Z";
const abrirBancoTemporario = fabricaDeBancosTemporarios();

test("GET lista aprendizados e POST arquiva fato, repetição responde conflito", async () => {
  const banco = abrirBancoTemporario().banco;
  const { pedir } = await servir(banco);
  const fato = banco
    .prepare(
      `INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
      VALUES (1, 'o deploy falhou', 'falhou', 'rode testes', 'sem teste', 'I-10', ?)`,
    )
    .run(data);
  banco
    .prepare(
      `INSERT INTO versao_memoria_persona
    (persona_id, arquivo, versao, conteudo, origem, referencia, aprendizado, justificativa, em)
    VALUES (1, 'memoria.md', 1, 'memória', 'reprocessamento', 'I-10', 'rode testes', 'evita falha', ?)`,
    )
    .run(data);
  const primeira = await pedir("/api/personas/1/aprendizados");
  assert.equal(primeira.status, 200);
  const pagina = PaginaDeAprendizadosDaPersona.parse(primeira.json());
  assert.equal(pagina.itens.length, 2);
  assert.equal((await pedir("/api/personas/1/aprendizados?pagina=-1")).status, 400);
  assert.equal((await pedir("/api/personas/99/aprendizados")).status, 404);

  const caminho = `/api/personas/1/fatos/${String(fato.lastInsertRowid)}/arquivar`;
  assert.equal((await pedir(caminho, { metodo: "POST" })).status, 204);
  const listado = PaginaDeAprendizadosDaPersona.parse((await pedir("/api/personas/1/aprendizados")).json());
  assert.equal(listado.itens.find((item) => item.tipo === "refletir")?.tipo, "refletir");
  assert.equal((await pedir(caminho, { metodo: "POST" })).status, 409);
  assert.equal((await pedir("/api/personas/1/fatos/999/arquivar", { metodo: "POST" })).status, 404);
});

test("POST desfaz o aprender da versão atual e recusa o que já não é a atual", async () => {
  const banco = abrirBancoTemporario().banco;
  const { pedir } = await servir(banco);
  const gravar = banco.prepare(
    `INSERT INTO versao_memoria_persona
    (persona_id, arquivo, versao, conteudo, origem, referencia, aprendizado, justificativa, em)
    VALUES (1, 'memoria.md', ?, ?, 'reprocessamento', 'I-10', 'rode testes', 'evita falha', ?)`,
  );
  gravar.run(1, "v1", data);
  gravar.run(2, "v2", data);
  assert.equal((await pedir("/api/personas/1/aprendizados/1/desfazer", { metodo: "POST" })).status, 409);
  assert.equal((await pedir("/api/personas/1/aprendizados/2/desfazer", { metodo: "POST" })).status, 204);
  const atual = banco.prepare("SELECT versao, conteudo, origem FROM versao_memoria_persona ORDER BY versao DESC").get();
  assert.deepEqual({ ...atual }, { versao: 3, conteudo: "v1", origem: "reversao" });
});

test("GET diz o ticket em que a persona aprendeu, e não o diz do que ela aprendeu na conversa", async () => {
  const banco = abrirBancoTemporario().banco;
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "em_execucao"));
  const doTicket = abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  const daConversa = abrirConversaDoAgente(banco, 1);
  const aprender = (origem: { demanda_id: string } | { sessao_da_conversa: string }, execucao_id: string, em: string) =>
    aprenderNaMemoria(banco, {
      persona_id: 1,
      aprendizado: "rode testes",
      justificativa: "evita falha",
      texto: `memória de ${em}`,
      ...origem,
      execucao_id,
      em,
    });
  aprender({ demanda_id: "I-1" }, doTicket.trabalho_id, "2026-10-01T12:00:00.000Z");
  aprender({ sessao_da_conversa: daConversa.sessao }, daConversa.trabalho_id, "2026-10-02T12:00:00.000Z");
  const { pedir } = await servir(banco);

  const { itens } = (await pedir("/api/personas/1/aprendizados")).json<{ itens: Record<string, unknown>[] }>();

  assert.deepEqual(
    itens.map(({ execucao_id, ticket_id, dono_da_execucao }) => [execucao_id, ticket_id, dono_da_execucao]),
    [
      [daConversa.trabalho_id, undefined, undefined],
      [doTicket.trabalho_id, 1, undefined],
    ],
  );
});
