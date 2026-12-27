import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import type { NovoFato } from "../nucleo/fato.ts";
import { inserirReprocessamentoDaMemoria } from "./entradas.ts";
import {
  arquivarFatosEsquecidosPelaConsolidacao,
  buscarFatosAtivosDaPersona,
  inserirFato,
  inserirLembrancaDoFato,
  listarFatosDaPersona,
} from "./fatos.ts";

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

test("o fato mais parecido vem primeiro, com id, fato, resultado e conclusão", () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "o deploy esqueceu a variável de ambiente"));
  const idDoParecido = inserirFato(banco, fatoDaPersona(1, "migração do banco quebrou ao renomear coluna no SQLite"));
  inserirFato(banco, fatoDaPersona(1, "o teste de interface ficou instável"));

  const fatos = buscarFatosAtivosDaPersona(banco, 1, '"renomear" OR "coluna" OR "migração" OR "SQLite"', 5);

  assert.deepEqual(fatos, [
    {
      id: idDoParecido,
      fato: "migração do banco quebrou ao renomear coluna no SQLite",
      resultado: "deu errado",
      conclusao: "faça diferente",
    },
  ]);
  banco.close();
});

test("a busca ignora acento nos dois lados", () => {
  const banco = bancoEmMemoria();
  inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  inserirFato(banco, fatoDaPersona(1, "a decisão ficou sem justificativa"));
  assert.deepEqual(
    buscarFatosAtivosDaPersona(banco, 1, '"migracao"', 5).map(({ fato }) => fato),
    ["a migração quebrou"],
  );
  assert.deepEqual(
    buscarFatosAtivosDaPersona(banco, 1, '"decisão"', 5).map(({ fato }) => fato),
    ["a decisão ficou sem justificativa"],
  );
  banco.close();
});

test("a busca para no limite", () => {
  const banco = bancoEmMemoria();
  for (let n = 1; n <= 8; n++) inserirFato(banco, fatoDaPersona(1, `a migração ${String(n)} quebrou`));
  assert.equal(buscarFatosAtivosDaPersona(banco, 1, '"migração"', 5).length, 5);
  banco.close();
});

test("o fato arquivado e o fato de outra persona não aparecem", () => {
  const banco = bancoEmMemoria();
  const arquivado = inserirFato(banco, fatoDaPersona(1, "a migração arquivada"));
  inserirFato(banco, fatoDaPersona(2, "a migração da outra persona"));
  const ativo = inserirFato(banco, fatoDaPersona(1, "a migração ativa"));
  banco.exec(
    `UPDATE fato_memoria_persona SET arquivado_em = '${T}', arquivado_por = 'usuario' WHERE id = ${String(arquivado)}`,
  );

  assert.deepEqual(
    buscarFatosAtivosDaPersona(banco, 1, '"migração"', 5).map(({ id }) => id),
    [ativo],
  );
  banco.close();
});

test("o fato guarda o ticket e a execução de origem quando a persona os informa", () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, { ...fatoDaPersona(1, "a migração quebrou"), ticket_id: 7, execucao_id: "E-3" });
  assert.deepEqual(
    { ...banco.prepare("SELECT ticket_id, execucao_id FROM fato_memoria_persona WHERE id = ?").get(id) },
    { ticket_id: 7, execucao_id: "E-3" },
  );
  banco.close();
});

test("o banco recusa o arquivamento sem quem arquivou", () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  assert.throws(() => {
    banco.exec(`UPDATE fato_memoria_persona SET arquivado_em = '${T}' WHERE id = ${String(id)}`);
  }, /CHECK constraint failed/);
  banco.close();
});

test("lista fatos arquivados com origem e contagem de lembranças", () => {
  const banco = bancoEmMemoria();
  const fatoId = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  inserirLembrancaDoFato(banco, {
    fato_id: fatoId,
    demanda_id: "I-2",
    execucao_id: "E-2",
    da_reflexao: false,
    em: T,
  });
  const fato = listarFatosDaPersona(banco, 1)[0];
  assert.ok(fato);
  assert.deepEqual(
    [fato.fato, fato.demanda_id, fato.lembrancas, fato.arquivado_por],
    ["a migração quebrou", "I-1", 1, undefined],
  );
  banco.exec(
    `UPDATE fato_memoria_persona SET arquivado_em = '${T}', arquivado_por = 'consolidacao' WHERE id = ${String(fatoId)}`,
  );
  assert.equal(listarFatosDaPersona(banco, 1)[0]?.arquivado_por, "consolidacao");
  const fatoComOrigemId = inserirFato(banco, {
    ...fatoDaPersona(1, "a migração com origem"),
    ticket_id: 7,
    execucao_id: "E-2",
  });
  banco.exec(
    `UPDATE fato_memoria_persona SET arquivado_em = '${T}', arquivado_por = 'usuario' WHERE id = ${String(fatoComOrigemId)}`,
  );
  const fatoComOrigem = listarFatosDaPersona(banco, 1).find(({ id }) => id === fatoComOrigemId);
  assert.deepEqual(
    [fatoComOrigem?.ticket_id, fatoComOrigem?.execucao_id, fatoComOrigem?.arquivado_por],
    [7, "E-2", "usuario"],
  );
  banco.close();
});

test("a lembrança grava o fato, a demanda, a execução e o instante", () => {
  const banco = bancoEmMemoria();
  const id = inserirFato(banco, fatoDaPersona(1, "a migração quebrou"));
  inserirLembrancaDoFato(banco, {
    fato_id: id,
    demanda_id: "I-50",
    execucao_id: "E-10",
    da_reflexao: true,
    em: T,
  });
  assert.deepEqual(
    banco
      .prepare("SELECT fato_id, demanda_id, execucao_id, da_reflexao, em FROM lembranca_memoria_persona")
      .all()
      .map((l) => ({ ...l })),
    [{ fato_id: id, demanda_id: "I-50", execucao_id: "E-10", da_reflexao: 1, em: T }],
  );
  banco.close();
});

test("a consolidação arquiva só o fato ativo atrás das demandas pedidas, com a origem consolidacao", () => {
  const banco = bancoEmMemoria();
  const esquecido = inserirFato(banco, fatoDaPersona(1, "o fato esquecido"));
  const lembrado = inserirFato(banco, fatoDaPersona(1, "o fato lembrado"));
  const jaArquivado = inserirFato(banco, fatoDaPersona(1, "o fato do usuário"));
  banco.exec(
    `UPDATE fato_memoria_persona SET arquivado_em = '${T}', arquivado_por = 'usuario' WHERE id = ${String(jaArquivado)}`,
  );
  inserirLembrancaDoFato(banco, {
    fato_id: lembrado,
    demanda_id: "I-50",
    execucao_id: "E-10",
    da_reflexao: false,
    em: "2026-10-01T15:00:00.000Z",
  });
  for (const demanda of ["I-10", "I-11"]) {
    inserirReprocessamentoDaMemoria(banco, {
      persona_id: 1,
      demanda_id: demanda,
      resultado: "sucesso",
      em: "2026-10-01T14:00:00.000Z",
    });
  }

  arquivarFatosEsquecidosPelaConsolidacao(banco, 2, "2026-10-02T00:30:00.000Z");

  assert.deepEqual(
    banco
      .prepare("SELECT id, arquivado_em, arquivado_por FROM fato_memoria_persona ORDER BY id")
      .all()
      .map((linha) => ({ ...linha })),
    [
      { id: esquecido, arquivado_em: "2026-10-02T00:30:00.000Z", arquivado_por: "consolidacao" },
      { id: lembrado, arquivado_em: null, arquivado_por: null },
      { id: jaArquivado, arquivado_em: T, arquivado_por: "usuario" },
    ],
  );
  banco.close();
});
