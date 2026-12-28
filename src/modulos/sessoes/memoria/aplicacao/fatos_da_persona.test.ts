/**
 * A consulta dos fatos da persona: os semelhantes à situação, o mais semelhante primeiro, até 5, a lembrança gravada por
 * fato devolvido, nada de fato arquivado ou de outra persona, e o que acontece sem o modelo.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { modeloFalso } from "../../../../../apoio-testes/falsos/modelo_falso.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { arquivarFato, inserirFato } from "../armazenamento/fatos.ts";
import type { NovoFato } from "../nucleo/fato.ts";
import { MODELO_INDISPONIVEL } from "../nucleo/semelhanca.ts";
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
  banco
    .prepare("SELECT fato_id, demanda_id, execucao_id, em FROM lembranca_memoria_persona ORDER BY id")
    .all()
    .map((lembranca) => ({ ...lembranca }));
const textos = (fatos: { fato: string }[]) => fatos.map(({ fato }) => fato);

test("CA-3: traz só os 2 fatos ligados à situação entre 22, com id, fato, resultado e conclusão", async () => {
  const banco = bancoEmMemoria();
  for (let n = 1; n <= 20; n++) inserirFato(banco, fatoDaPersona(1, `outro assunto ${String(n)}`));
  const primeiro = inserirFato(banco, fatoDaPersona(1, "deploy sem variável"));
  const segundo = inserirFato(banco, fatoDaPersona(1, "deploy sem segredo"));
  const modelo = modeloFalso({ outro: 0.1, variável: 0.9, segredo: 0.5 });

  const fatos = await lembrarFatos(banco, modelo, pedido("publicar"));

  assert.deepEqual(fatos, [
    { id: primeiro, fato: "deploy sem variável", resultado: "deu errado", conclusao: "faça diferente" },
    { id: segundo, fato: "deploy sem segredo", resultado: "deu errado", conclusao: "faça diferente" },
  ]);
  banco.close();
});

test("CA-4: com 7 fatos ligados, traz os 5 mais semelhantes, do mais para o menos semelhante", async () => {
  const banco = bancoEmMemoria();
  const notas = { a: 0.4, b: 0.9, c: 0.5, d: 1, e: 0.6, f: 0.8, g: 0.7 };
  for (const letra of Object.keys(notas)) inserirFato(banco, fatoDaPersona(1, `[${letra}]`));
  const modelo = modeloFalso(Object.fromEntries(Object.entries(notas).map(([letra, nota]) => [`[${letra}]`, nota])));

  assert.deepEqual(textos(await lembrarFatos(banco, modelo, pedido("s"))), ["[d]", "[b]", "[f]", "[g]", "[e]"]);
  banco.close();
});

test("CA-2: sem fato semelhante, a lista é vazia e nada é gravado", async () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "o fato de outro assunto"));
  assert.deepEqual(await lembrarFatos(banco, modeloFalso({ outro: 0.2 }), pedido("de em")), []);
  assert.deepEqual(lembrancas(banco), []);
  banco.close();
});

test("cada fato devolvido vira uma lembrança com a demanda, a execução e o instante", async () => {
  const banco = bancoEmMemoria();
  const primeiro = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  const segundo = inserirFato(banco, fatoDaPersona(1, "a migração demorou"));

  await lembrarFatos(banco, modeloFalso(), pedido("migração"));

  assert.deepEqual(
    lembrancas(banco),
    [primeiro, segundo].map((id) => ({ fato_id: id, demanda_id: "I-50", execucao_id: "E-10", em: T })),
  );
  banco.close();
});

test("o fato arquivado e o de outra persona não aparecem", async () => {
  const banco = bancoEmMemoria();
  arquivarFato(banco, 1, inserirFato(banco, fatoDaPersona(1, "arquivado")), T);
  inserirFato(banco, fatoDaPersona(2, "de outra persona"));

  assert.deepEqual(await lembrarFatos(banco, modeloFalso(), pedido("s")), []);
  assert.deepEqual(textos(await lembrarFatos(banco, modeloFalso(), pedido("s", 2))), ["de outra persona"]);
  banco.close();
});

test("CA-5: sem o modelo, lembrar diz que a busca por semelhança está indisponível e não grava", async () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));

  await assert.rejects(
    lembrarFatos(banco, MODELO_INDISPONIVEL, pedido("migração")),
    (erro) => erro instanceof ErroDeRegra && erro.message.startsWith("a busca por semelhança está indisponível"),
  );

  assert.deepEqual(lembrancas(banco), []);
  banco.close();
});

test("refletirFato grava o fato com a persona, a demanda, o ticket, a execução, o instante e o vetor", async () => {
  const banco = bancoEmMemoria();
  const id = await refletirFato(banco, modeloFalso(), {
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
  assert.equal(
    banco.prepare("SELECT modelo FROM vetor_memoria_persona WHERE fato_id = ?").get(id)?.modelo,
    "modelo-falso",
  );
  banco.close();
});

test("CA-6: sem o modelo, o fato é gravado e é encontrado depois que o modelo volta", async () => {
  const banco = bancoEmMemoria();
  const id = await refletirFato(banco, MODELO_INDISPONIVEL, fatoDaPersona(1, "a migração quebrou"));
  assert.equal(banco.prepare("SELECT count(*) AS n FROM vetor_memoria_persona").get()?.n, 0);

  const fatos = await lembrarFatos(banco, modeloFalso(), pedido("migração"));

  assert.deepEqual(
    fatos.map((fato) => fato.id),
    [id],
  );
  banco.close();
});

test("refletirFato recusa a conclusão vazia sem gravar", async () => {
  const banco = bancoEmMemoria();
  await assert.rejects(refletirFato(banco, modeloFalso(), { ...fatoDaPersona(1, "a"), conclusao: "  " }));
  assert.equal(banco.prepare("SELECT count(*) AS n FROM fato_memoria_persona").get()?.n, 0);
  banco.close();
});

test("a conferência que recusa na hora de gravar desfaz a escrita", async () => {
  const banco = bancoEmMemoria();
  const recusar = () => {
    throw new Error("a execução terminou");
  };
  await assert.rejects(refletirFato(banco, modeloFalso(), fatoDaPersona(1, "a"), recusar), /a execução terminou/);
  inserirFato(banco, fatoDaPersona(1, "b"));
  await assert.rejects(lembrarFatos(banco, modeloFalso(), pedido("b"), recusar), /a execução terminou/);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM fato_memoria_persona").get()?.n, 1);
  assert.deepEqual(lembrancas(banco), []);
  banco.close();
});
