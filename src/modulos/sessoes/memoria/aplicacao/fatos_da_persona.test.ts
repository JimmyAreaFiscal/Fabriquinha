/**
 * A consulta dos fatos da persona: o mais parecido primeiro, sem acento, até 5, a lembrança gravada por fato
 * devolvido, e nada de fato arquivado, de outra persona ou de situação sem palavra.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { inserirFato } from "../armazenamento/fatos.ts";
import type { NovoFato } from "../nucleo/fato.ts";
import { lembrarFatos, refletirFato } from "./fatos_da_persona.ts";

const T = "2026-10-01T12:00:00.000Z";
const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};
const fatoDaPersona = (personaId: number, fato: string): NovoFato => ({
  persona_id: personaId,
  fato,
  resultado: "deu errado",
  conclusao: "faça diferente",
  justificativa: "aconteceu duas vezes",
  demanda_id: "I-1",
  em: T,
});
const pedido = (situacao: string, personaId = 1) => ({
  persona_id: personaId,
  situacao,
  demanda_id: "I-50",
  execucao_id: "E-10",
  da_reflexao: false,
  em: T,
});
const lembrancas = (banco: DatabaseSync) =>
  banco.prepare("SELECT fato_id, demanda_id, execucao_id, em FROM lembranca_memoria_persona ORDER BY id").all();

test("CA-1: o fato da migração vem primeiro, com id, fato, resultado e conclusão", () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "o deploy esqueceu a variável de ambiente"));
  const id = inserirFato(banco, fatoDaPersona(1, "migração do banco quebrou ao renomear coluna no SQLite"));
  inserirFato(banco, fatoDaPersona(1, "o teste de interface ficou instável"));

  const [primeiro] = lembrarFatos(banco, pedido("renomear coluna em migração do SQLite"));

  assert.deepEqual(primeiro, {
    id,
    fato: "migração do banco quebrou ao renomear coluna no SQLite",
    resultado: "deu errado",
    conclusao: "faça diferente",
  });
  banco.close();
});

test("CA-2: a situação sem acento acha o fato com acento", () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  assert.deepEqual(
    lembrarFatos(banco, pedido("migracao")).map((fato) => fato.id),
    [id],
  );
  banco.close();
});

test("CA-3: com 8 fatos que casam, devolve exatamente 5", () => {
  const banco = bancoEmMemoria();
  for (let n = 1; n <= 8; n++) inserirFato(banco, fatoDaPersona(1, `a migração ${String(n)} quebrou`));
  assert.equal(lembrarFatos(banco, pedido("migração")).length, 5);
  banco.close();
});

test("CA-4: cada fato devolvido vira uma lembrança com a demanda, a execução e o instante", () => {
  const banco = bancoEmMemoria();
  const primeiro = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  const segundo = inserirFato(banco, fatoDaPersona(1, "a migração demorou"));
  inserirFato(banco, fatoDaPersona(1, "o teste ficou instável"));

  const devolvidos = lembrarFatos(banco, pedido("migração"));

  assert.deepEqual(
    lembrancas(banco).map((lembranca) => ({ ...lembranca })),
    devolvidos.map(({ id }) => ({ fato_id: id, demanda_id: "I-50", execucao_id: "E-10", em: T })),
  );
  assert.deepEqual(devolvidos.map(({ id }) => id).sort(), [primeiro, segundo]);
  banco.close();
});

test("CA-5: o fato arquivado não é lembrado e a lista vazia não grava lembrança", () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  banco.exec(
    `UPDATE fato_memoria_persona SET arquivado_em = '${T}', arquivado_por = 'usuario' WHERE id = ${String(id)}`,
  );
  assert.deepEqual(lembrarFatos(banco, pedido("migração")), []);
  assert.deepEqual(lembrancas(banco), []);
  banco.close();
});

test("CA-6: o fato de outra persona não aparece", () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(2, "a migração quebrou"));
  assert.deepEqual(lembrarFatos(banco, pedido("migração", 1)), []);
  assert.equal(lembrarFatos(banco, pedido("migração", 2)).length, 1);
  banco.close();
});

test("a situação sem palavra devolve a lista vazia, sem consultar o índice", () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  assert.deepEqual(lembrarFatos(banco, pedido(" ?! ")), []);
  banco.close();
});

test("CA-1: refletirFato grava o fato com a persona, a demanda, o ticket, a execução e o instante", () => {
  const banco = bancoEmMemoria();
  const id = refletirFato(banco, {
    ...fatoDaPersona(1, "teste de integração com mock passou e o deploy quebrou"),
    demanda_id: "I-50",
    ticket_id: 7,
    execucao_id: "E-10",
  });
  assert.deepEqual(
    { ...banco.prepare("SELECT * FROM fato_memoria_persona WHERE id = ?").get(id) },
    {
      id,
      persona_id: 1,
      fato: "teste de integração com mock passou e o deploy quebrou",
      resultado: "deu errado",
      conclusao: "faça diferente",
      justificativa: "aconteceu duas vezes",
      demanda_id: "I-50",
      ticket_id: 7,
      execucao_id: "E-10",
      em: T,
      arquivado_em: null,
      arquivado_por: null,
    },
  );
  banco.close();
});

test("CA-2: o fato refletido é lembrado pela situação, só pela mesma persona", () => {
  const banco = bancoEmMemoria();
  const id = refletirFato(banco, fatoDaPersona(1, "teste de integração com mock passou e o deploy quebrou"));
  assert.deepEqual(
    lembrarFatos(banco, pedido("mock em teste de integração")).map((fato) => fato.id),
    [id],
  );
  assert.deepEqual(lembrarFatos(banco, pedido("mock em teste de integração", 2)), []);
  banco.close();
});

test("refletirFato recusa a conclusão vazia sem gravar", () => {
  const banco = bancoEmMemoria();
  assert.throws(() => refletirFato(banco, { ...fatoDaPersona(1, "a migração quebrou"), conclusao: "  " }));
  assert.deepEqual(lembrarFatos(banco, pedido("migração")), []);
  banco.close();
});
