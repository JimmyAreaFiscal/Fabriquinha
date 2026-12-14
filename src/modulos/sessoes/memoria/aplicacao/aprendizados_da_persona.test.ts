import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { ErroDeInexistente, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { refletirFato } from "./fatos_da_persona.ts";
import { inserirVersaoDaMemoria } from "../armazenamento/memoria.ts";
import { aprenderNaMemoria, editarArquivoDaMemoria } from "./memoria_da_persona.ts";
import { arquivarFatoPeloUsuario, listarAprendizadosDaPersona } from "./aprendizados_da_persona.ts";

const bancoEmMemoria = (): DatabaseSync => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  return banco;
};

const fato = (em: string) => ({
  persona_id: 1,
  fato: "a implantação falhou",
  resultado: "falha",
  conclusao: "rode os testes",
  justificativa: "o teste não foi executado",
  demanda_id: "I-10",
  em,
});

test("lista aprendizagens e fatos na ordem mais recente, com origem e diferença anterior", () => {
  const banco = bancoEmMemoria();
  editarArquivoDaMemoria(banco, 1, "memoria.md", "memoria antiga", "2026-10-01T11:00:00.000Z");
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "rodar os testes afetados",
    justificativa: "evita regressões",
    texto: "memoria atualizada",
    demanda_id: "I-10",
    execucao_id: "E-10",
    em: "2026-10-02T12:00:00.000Z",
  });
  refletirFato(banco, fato("2026-10-01T12:00:00.000Z"));
  const pagina = listarAprendizadosDaPersona(banco, 1);
  assert.deepEqual(
    pagina.itens.map(({ tipo }) => tipo),
    ["aprender", "refletir"],
  );
  assert.deepEqual(pagina.itens[0], {
    tipo: "aprender",
    id: 2,
    versao: 2,
    aprendizado: "rodar os testes afetados",
    justificativa: "evita regressões",
    demanda_id: "I-10",
    execucao_id: "E-10",
    em: "2026-10-02T12:00:00.000Z",
    conteudo_anterior: "memoria antiga",
  });
  const reflexao = pagina.itens[1];
  assert.ok(reflexao?.tipo === "refletir");
  assert.equal(reflexao.lembrancas, 0);
  banco.close();
});

test("paginação devolve 50 itens e sinaliza se há mais", () => {
  const banco = bancoEmMemoria();
  for (let numero = 0; numero < 51; numero++) {
    const em = new Date(Date.UTC(2026, 9, 1 + numero)).toISOString();
    refletirFato(banco, { ...fato(em), fato: `fato ${String(numero)}` });
  }
  const primeira = listarAprendizadosDaPersona(banco, 1);
  const segunda = listarAprendizadosDaPersona(banco, 1, 1);
  assert.deepEqual(
    [primeira.itens.length, primeira.tem_mais, segunda.itens.length, segunda.tem_mais],
    [50, true, 1, false],
  );
  assert.throws(() => listarAprendizadosDaPersona(banco, 1, -1), ErroDeRegra);
  banco.close();
});

test("resolve ticket de execução quando a tabela existe, mesmo sem uma sessão correspondente", () => {
  const banco = bancoEmMemoria();
  banco.exec("CREATE TABLE sessao (id TEXT PRIMARY KEY, ticket_id INTEGER NOT NULL)");
  banco.exec("CREATE TABLE execucao_sessao (id TEXT PRIMARY KEY, sessao_id TEXT NOT NULL)");
  banco.exec("INSERT INTO sessao (id, ticket_id) VALUES ('S-1', 7)");
  banco.exec("INSERT INTO execucao_sessao (id, sessao_id) VALUES ('E-1', 'S-1')");
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "um aprendizado",
    justificativa: "uma justificativa",
    texto: "uma memória",
    demanda_id: "I-10",
    execucao_id: "E-1",
    em: "2026-10-01T12:00:00.000Z",
  });
  aprenderNaMemoria(banco, {
    persona_id: 1,
    aprendizado: "outro aprendizado",
    justificativa: "outra justificativa",
    texto: "outra memória",
    demanda_id: "I-11",
    execucao_id: "E-2",
    em: "2026-10-02T12:00:00.000Z",
  });
  inserirVersaoDaMemoria(banco, {
    persona_id: 1,
    arquivo: "memoria.md",
    conteudo: "memória sem execução",
    origem: "reprocessamento",
    referencia: "I-12",
    aprendizado: "sem execução",
    justificativa: "origem antiga",
    em: "2026-10-03T12:00:00.000Z",
  });
  const itens = listarAprendizadosDaPersona(banco, 1).itens;
  assert.deepEqual(
    itens.map((item) => (item.tipo === "aprender" ? item.ticket_id : undefined)),
    [undefined, undefined, 7],
  );
  banco.close();
});

test("arquiva fato pelo usuário e recusa repetir ou arquivar fato inexistente", () => {
  const banco = bancoEmMemoria();
  const fatoId = refletirFato(banco, fato("2026-10-01T12:00:00.000Z"));
  arquivarFatoPeloUsuario(banco, 1, fatoId, "2026-10-03T12:00:00.000Z");
  const arquivado = listarAprendizadosDaPersona(banco, 1).itens[0];
  assert.ok(arquivado?.tipo === "refletir");
  assert.equal(arquivado.arquivado_por, "usuario");
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 1, fatoId, "2026-10-04T12:00:00.000Z");
  }, /já está arquivado/);
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 1, 99, "2026-10-04T12:00:00.000Z");
  }, ErroDeInexistente);
  assert.throws(() => {
    arquivarFatoPeloUsuario(banco, 99, fatoId, "2026-10-04T12:00:00.000Z");
  }, ErroDeInexistente);
  assert.throws(() => listarAprendizadosDaPersona(banco, 99), ErroDeInexistente);
  banco.close();
});
