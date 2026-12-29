/**
 * A migração do slot sobre um banco com Ambientes antigos: a linha segue como estava, com o slot nulo, e o slot é único só
 * entre os que não foram eliminados.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import {
  VERSAO_DA_INSTALACAO_DO_HARNESS,
  VERSAO_DA_INSTANCIA,
  VERSAO_DA_REMOCAO_DO_ESTADO_LIVRE,
  VERSAO_DA_VEZ_DO_E2E,
  VERSAO_DA_MICROVM,
  VERSAO_DOS_DESTINOS_DE_REDE,
  VERSAO_DO_NOME_DE_VAGA_REPETIDO,
  VERSAO_DO_SLOT_DO_AMBIENTE,
} from "./migracoes_de_ambiente.ts";
import { VERSAO_DA_BUSCA_POR_SEMELHANCA } from "./migracoes_de_sessoes.ts";

const CRIADO_EM_DOS_AMBIENTES = "2026-01-01T00:00:00.000Z";

const inserirAmbiente = (banco: DatabaseSync, id: string, estado: string, slot?: number) => {
  const alocadoPara = estado === "alocado" ? `'${id}-dono'` : "NULL";
  const [colunaDoSlot, valorDoSlot] = slot === undefined ? ["", ""] : [", slot", `, ${String(slot)}`];
  const bancoJaTemNomeDaVaga = banco
    .prepare("SELECT 1 FROM pragma_table_info('ambiente') WHERE name = 'nome_da_vaga'")
    .get();
  const colunaDaVaga = bancoJaTemNomeDaVaga ? "nome_da_vaga" : "container_id";
  banco.exec(
    `INSERT INTO ambiente (id, ${colunaDaVaga}, imagem, estado, alocado_para, criado_em${colunaDoSlot})
     VALUES ('${id}', 'c-${id}', 'alpine', '${estado}', ${alocadoPara}, '${CRIADO_EM_DOS_AMBIENTES}'${valorDoSlot})`,
  );
};

test("a migração acrescenta o slot sem perder linha, nulo nos Ambientes que existem", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_SLOT_DO_AMBIENTE - 1);
  inserirAmbiente(banco, "a1", "alocado");
  inserirAmbiente(banco, "a2", "eliminado");

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(
    banco
      .prepare("SELECT id, slot FROM ambiente ORDER BY id")
      .all()
      .map((linha) => ({ ...linha })),
    [
      { id: "a1", slot: null },
      { id: "a2", slot: null },
    ],
  );
  banco.close();
});

test("o slot é único entre os Ambientes vivos: o do eliminado volta a servir, e o nulo repete", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);

  inserirAmbiente(banco, "b1", "sujo", 1);
  assert.throws(() => {
    inserirAmbiente(banco, "b2", "sujo", 1);
  }, /UNIQUE/);
  banco.exec("UPDATE ambiente SET estado = 'eliminado' WHERE id = 'b1'");
  inserirAmbiente(banco, "b3", "sujo", 1);
  inserirAmbiente(banco, "b4", "sujo");
  inserirAmbiente(banco, "b5", "sujo");
  assert.throws(() => {
    inserirAmbiente(banco, "b6", "sujo", 0);
  }, /CHECK/);
  banco.close();
});

test("a migração da instância dá ao banco um nome fab- com 4 hexadecimais, que o CHECK protege e o reabrir não muda", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_INSTANCIA - 1);
  migrarBancoDaFabriquinha(banco);
  const nome = () => (banco.prepare("SELECT nome FROM instancia_da_fabriquinha").get() as { nome: string }).nome;

  const nomeDaPrimeiraSubida = nome();
  assert.match(nomeDaPrimeiraSubida, /^fab-[0-9a-f]{4}$/);
  migrarBancoDaFabriquinha(banco);
  assert.equal(nome(), nomeDaPrimeiraSubida);
  assert.throws(() => {
    banco.exec("UPDATE instancia_da_fabriquinha SET nome = 'fab-3F9A'");
  }, /CHECK/);
  assert.throws(() => {
    banco.exec("INSERT INTO instancia_da_fabriquinha (id, nome) VALUES (2, 'fab-3f9a')");
  }, /CHECK/);
  banco.close();
});

test("a migração da instalação do harness não perde linha e deixa a coluna nula nos Ambientes que existem", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_INSTALACAO_DO_HARNESS - 1);
  inserirAmbiente(banco, "c1", "sujo");
  inserirAmbiente(banco, "c2", "alocado");

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(
    banco
      .prepare("SELECT id, instalacao_do_harness FROM ambiente ORDER BY id")
      .all()
      .map((linha) => ({ ...linha })),
    [
      { id: "c1", instalacao_do_harness: null },
      { id: "c2", instalacao_do_harness: null },
    ],
  );
  banco.close();
});

test("a remoção do estado livre tira as três colunas do conjunto, guarda a capacidade e converte o livre em sujo sem perder a linha", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_REMOCAO_DO_ESTADO_LIVRE - 1);
  banco.exec(`UPDATE configuracao_ambiente SET tipo = 'container', conjunto = 'fixo', capacidade_do_conjunto = 4,
    minimo_do_conjunto = 2, ociosidade_para_eliminar_min = 30`);
  inserirAmbiente(banco, "d1", "livre", 1);
  inserirAmbiente(banco, "d2", "alocado", 2);
  inserirAmbiente(banco, "d3", "sujo");
  inserirAmbiente(banco, "d4", "eliminado", 3);

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(
    banco
      .prepare("SELECT * FROM configuracao_ambiente")
      .all()
      .map((linha) => ({ ...linha })),
    [
      {
        id: 1,
        tipo: "microvm",
        memoria_maxima_mb: 2048,
        cpus: 2,
        capacidade_do_conjunto: 4,
        destinos_de_rede: '["api.anthropic.com:443"]',
      },
    ],
  );
  assert.deepEqual(
    banco
      .prepare("SELECT id, estado, slot, alocado_para FROM ambiente ORDER BY id")
      .all()
      .map((linha) => ({ ...linha })),
    [
      { id: "d1", estado: "sujo", slot: 1, alocado_para: null },
      { id: "d2", estado: "alocado", slot: 2, alocado_para: "d2-dono" },
      { id: "d3", estado: "sujo", slot: null, alocado_para: null },
      { id: "d4", estado: "eliminado", slot: 3, alocado_para: null },
    ],
  );
  banco.close();
});

test("a migração dos destinos de rede dá o padrão e arredonda para cima as CPUs decimais só do container", () => {
  for (const [tipo, cpus, esperado] of [
    ["container", 0.5, 1],
    ["container", 1.5, 2],
    ["container", 4, 4],
    ["host_local", 1.5, 1.5],
  ] as const) {
    const banco = new DatabaseSync(":memory:");
    migrarBancoDaFabriquinha(banco, VERSAO_DOS_DESTINOS_DE_REDE - 1);
    banco.exec(`UPDATE configuracao_ambiente SET tipo = '${tipo}', cpus = ${String(cpus)}`);

    migrarBancoDaFabriquinha(banco, VERSAO_DOS_DESTINOS_DE_REDE);

    assert.deepEqual(
      { ...banco.prepare("SELECT tipo, cpus, destinos_de_rede FROM configuracao_ambiente").get() },
      { tipo, cpus: esperado, destinos_de_rede: '["api.anthropic.com:443"]' },
      `${tipo} ${String(cpus)}`,
    );
    banco.close();
  }
});

test("a migração da vez do e2e cria a fila, única por projeto, ocupante e origem", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_VEZ_DO_E2E - 1);
  assert.throws(() => {
    banco.exec("SELECT * FROM vez_do_e2e");
  }, /no such table/);

  migrarBancoDaFabriquinha(banco);
  const entrar = (origem: string) => {
    banco.exec(
      `INSERT INTO vez_do_e2e (projeto, ocupante, origem, renovada_em) VALUES ('loja', 'I-1.T1', '${origem}', '2026-01-01T00:00:00.000Z')`,
    );
  };
  entrar("verificacao");
  entrar("agente");
  assert.throws(() => {
    entrar("verificacao");
  }, /UNIQUE/);
  assert.throws(() => {
    entrar("outra");
  }, /CHECK/);
  banco.close();
});

test("a migração do nome de vaga repetido guarda as linhas e só exige o nome único entre os não eliminados", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_NOME_DE_VAGA_REPETIDO - 1);
  inserirAmbiente(banco, "f1", "eliminado", 1);
  inserirAmbiente(banco, "f2", "sujo", 2);
  const linhasAntes = banco.prepare("SELECT * FROM ambiente ORDER BY id").all();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_NOME_DE_VAGA_REPETIDO);

  assert.deepEqual(banco.prepare("SELECT * FROM ambiente ORDER BY id").all(), linhasAntes);
  const inserirComONome = (id: string, nome: string) => {
    banco.exec(
      `INSERT INTO ambiente (id, container_id, imagem, estado, criado_em) VALUES ('${id}', '${nome}', 'kit', 'sujo', '${CRIADO_EM_DOS_AMBIENTES}')`,
    );
  };
  inserirComONome("f3", "c-f1");
  assert.throws(() => {
    inserirComONome("f4", "c-f2");
  }, /UNIQUE/);
  banco.close();
});

test("o banco criado pela main recebe as duas migrações da microVM ao subir", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_BUSCA_POR_SEMELHANCA);
  inserirAmbiente(banco, "g1", "eliminado", 1);

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(
    { ...banco.prepare("SELECT destinos_de_rede FROM configuracao_ambiente").get() },
    { destinos_de_rede: '["api.anthropic.com:443"]' },
  );
  assert.doesNotThrow(() => {
    banco.exec(
      `INSERT INTO ambiente (id, nome_da_vaga, imagem, estado, criado_em) VALUES ('g2', 'c-g1', 'kit', 'sujo', '${CRIADO_EM_DOS_AMBIENTES}')`,
    );
  });
  banco.close();
});

test("a migração da microVM troca o tipo container por microvm e a coluna do nome da vaga sem perder nada", () => {
  for (const [tipoGravado, tipoEsperado] of [
    ["container", "microvm"],
    ["host_local", "host_local"],
  ] as const) {
    const banco = new DatabaseSync(":memory:");
    migrarBancoDaFabriquinha(banco, VERSAO_DA_MICROVM - 1);
    banco.exec(`UPDATE configuracao_ambiente SET tipo = '${tipoGravado}', memoria_maxima_mb = 4096, cpus = 3,
      capacidade_do_conjunto = 5, destinos_de_rede = '["pypi.org:443"]'`);
    inserirAmbiente(banco, "h1", "alocado", 2);

    migrarBancoDaFabriquinha(banco);

    assert.deepEqual(
      { ...banco.prepare("SELECT * FROM configuracao_ambiente").get() },
      {
        id: 1,
        tipo: tipoEsperado,
        memoria_maxima_mb: 4096,
        cpus: 3,
        capacidade_do_conjunto: 5,
        destinos_de_rede: '["pypi.org:443"]',
      },
    );
    assert.deepEqual(
      { ...banco.prepare("SELECT id, nome_da_vaga, slot, estado, alocado_para FROM ambiente").get() },
      { id: "h1", nome_da_vaga: "c-h1", slot: 2, estado: "alocado", alocado_para: "h1-dono" },
    );
    assert.throws(() => {
      banco.exec("UPDATE configuracao_ambiente SET tipo = 'container'");
    }, /CHECK/);
    assert.throws(() => {
      banco.exec(
        `INSERT INTO ambiente (id, nome_da_vaga, imagem, estado, criado_em) VALUES ('h2', 'c-h1', 'kit', 'sujo', '${CRIADO_EM_DOS_AMBIENTES}')`,
      );
    }, /UNIQUE/);
    banco.close();
  }
});

test("depois da remoção, o banco recusa o ambiente livre e mantém o índice do slot", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);

  assert.throws(() => {
    inserirAmbiente(banco, "e1", "livre");
  }, /CHECK/);
  inserirAmbiente(banco, "e2", "sujo", 1);
  assert.throws(() => {
    inserirAmbiente(banco, "e3", "sujo", 1);
  }, /UNIQUE/);
  assert.throws(() => {
    banco.exec("UPDATE ambiente SET estado = 'livre'");
  }, /CHECK/);
  banco.close();
});
