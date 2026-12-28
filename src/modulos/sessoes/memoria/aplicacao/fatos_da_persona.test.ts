/**
 * A consulta dos fatos da persona: os semelhantes à situação, o mais semelhante primeiro, até 5, a lembrança gravada por
 * fato devolvido, nada de fato arquivado ou de outra persona, a recusa do fato repetido, a compilação e o que acontece
 * sem o modelo.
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

const NOTAS = { ativo: 1, vizinho: 0.9, alheio: 0, novo: 0.95 };
const situacaoDosFatos = (banco: DatabaseSync) =>
  banco
    .prepare("SELECT fato, arquivado_em, arquivado_por FROM fato_memoria_persona ORDER BY id")
    .all()
    .map((fato) => ({ ...fato }));
const ativo = (fato: string) => ({ fato, arquivado_em: null, arquivado_por: null });
const compilado = (fato: string) => ({ fato, arquivado_em: T, arquivado_por: "compilacao" });

function bancoComDoisSemelhantes() {
  const banco = bancoEmMemoria();
  const primeiro = inserirFato(banco, fatoDaPersona(1, "ativo"));
  const segundo = inserirFato(banco, fatoDaPersona(1, "vizinho"));
  return { banco, primeiro, segundo };
}

test("CA-1: sem fato ativo semelhante, o fato é gravado e o número dele é devolvido", async () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "alheio"));
  inserirFato(banco, fatoDaPersona(2, "de outra persona"));
  arquivarFato(banco, 1, inserirFato(banco, fatoDaPersona(1, "arquivado")), T);

  assert.equal(await refletirFato(banco, modeloFalso(NOTAS), fatoDaPersona(1, "novo")), 4);
  banco.close();
});

test("CA-2: com semelhante e sem escolha, recusa com id, fato, conclusão e o pedido de compilar, sem gravar", async () => {
  const { banco, primeiro, segundo } = bancoComDoisSemelhantes();
  const antes = situacaoDosFatos(banco);

  await assert.rejects(refletirFato(banco, modeloFalso(NOTAS), fatoDaPersona(1, "novo")), (erro) => {
    assert.ok(erro instanceof ErroDeRegra);
    for (const id of [primeiro, segundo]) assert.match(erro.message, new RegExp(`#${String(id)} `));
    assert.match(erro.message, /ativo \| conclusão: faça diferente/);
    assert.match(erro.message, /vizinho \| conclusão: faça diferente/);
    assert.match(erro.message, /--substitui 2,1;.*--distinto-de 2,1 .*--justificativa/);
    return true;
  });

  assert.deepEqual(situacaoDosFatos(banco), antes);
  banco.close();
});

test("CA-2: o pedido de compilar lista todos os semelhantes, sem o limite da lembrança", async () => {
  const banco = bancoEmMemoria();
  for (let n = 1; n <= 7; n++) inserirFato(banco, fatoDaPersona(1, `repetido ${String(n)}`));

  await assert.rejects(refletirFato(banco, modeloFalso(), fatoDaPersona(1, "novo")), /--substitui 1,2,3,4,5,6,7;/);
  banco.close();
});

test("CA-3: com --substitui, grava o compilado e arquiva os citados por compilação", async () => {
  const { banco, primeiro, segundo } = bancoComDoisSemelhantes();

  await refletirFato(banco, modeloFalso(NOTAS), fatoDaPersona(1, "novo"), {
    substitui: [primeiro, segundo, primeiro],
  });

  assert.deepEqual(situacaoDosFatos(banco), [compilado("ativo"), compilado("vizinho"), ativo("novo")]);
  banco.close();
});

test("CA-4: com --distinto-de, grava o fato e mantém o citado ativo", async () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, fatoDaPersona(1, "ativo"));

  await refletirFato(banco, modeloFalso(NOTAS), fatoDaPersona(1, "novo"), { distinto_de: [id] });

  assert.deepEqual(situacaoDosFatos(banco), [ativo("ativo"), ativo("novo")]);
  banco.close();
});

test("CA-5: o semelhante não citado volta no pedido e nada é gravado", async () => {
  const { banco, primeiro, segundo } = bancoComDoisSemelhantes();
  const antes = situacaoDosFatos(banco);

  await assert.rejects(
    refletirFato(banco, modeloFalso(NOTAS), fatoDaPersona(1, "novo"), { distinto_de: [primeiro] }),
    (erro) => {
      assert.ok(erro instanceof ErroDeRegra);
      assert.match(erro.message, new RegExp(`#${String(segundo)} vizinho`));
      assert.doesNotMatch(erro.message, new RegExp(`#${String(primeiro)} `));
      return true;
    },
  );

  assert.deepEqual(situacaoDosFatos(banco), antes);
  banco.close();
});

test("CA-6: --substitui com fato de outra persona, arquivado ou inexistente recusa citando o id", async () => {
  const banco = bancoEmMemoria();
  const doAtivo = inserirFato(banco, fatoDaPersona(1, "ativo"));
  const deOutra = inserirFato(banco, fatoDaPersona(2, "de outra persona"));
  const arquivado = inserirFato(banco, fatoDaPersona(1, "arquivado"));
  arquivarFato(banco, 1, arquivado, T);
  const antes = situacaoDosFatos(banco);

  for (const modelo of [modeloFalso(NOTAS), MODELO_INDISPONIVEL])
    for (const id of [deOutra, arquivado, 99])
      await assert.rejects(
        refletirFato(banco, modelo, fatoDaPersona(1, "novo"), { substitui: [doAtivo, id] }),
        (erro) => erro instanceof ErroDeRegra && erro.message.startsWith(`o fato #${String(id)} não é um fato ativo`),
      );

  assert.deepEqual(situacaoDosFatos(banco), antes);
  banco.close();
});

test("sem o modelo, inclusive ao calcular os vetores pendentes, grava sem comparar", async () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "ativo"));
  const falhaNosPendentes = {
    ...modeloFalso(),
    vetorizar: (papel: "fato" | "situacao", textos: readonly string[]) =>
      textos.some((texto) => texto.startsWith("ativo"))
        ? Promise.reject(new Error("sem memória"))
        : modeloFalso().vetorizar(papel, textos),
  };

  await refletirFato(banco, MODELO_INDISPONIVEL, fatoDaPersona(1, "sem modelo"));
  await refletirFato(banco, falhaNosPendentes, fatoDaPersona(1, "pendente falhou"));

  assert.deepEqual(situacaoDosFatos(banco), [ativo("ativo"), ativo("sem modelo"), ativo("pendente falhou")]);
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
  await assert.rejects(refletirFato(banco, modeloFalso(), fatoDaPersona(1, "a"), {}, recusar), /a execução terminou/);
  inserirFato(banco, fatoDaPersona(1, "b"));
  await assert.rejects(lembrarFatos(banco, modeloFalso(), pedido("b"), recusar), /a execução terminou/);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM fato_memoria_persona").get()?.n, 1);
  assert.deepEqual(lembrancas(banco), []);
  banco.close();
});
