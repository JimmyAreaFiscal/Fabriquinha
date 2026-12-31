import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../apoio-testes/banco/banco_temporario.ts";
import { cadastrarProjetoLoja } from "../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { migrarBancoDaFabriquinha, montarDemandasDoBanco } from "../../../server/system/banco_da_fabriquinha.ts";
import { EstadoDemanda } from "../../../modulos/ciclo_de_vida/publico.ts";
import { MIGRACOES_DE_DEMANDAS } from "./migracoes_de_demandas.ts";

/** A situação administrativa do pedido `id`, lida direto da linha. */
const situacaoGravada = (banco: DatabaseSync, id: string): unknown =>
  banco.prepare("SELECT situacao FROM demanda WHERE id = ?").get(id)?.situacao;

const versaoDo = (banco: DatabaseSync): unknown => banco.prepare("PRAGMA user_version").get()?.user_version;

/** Cada tabela do banco com todas as linhas, na ordem da primeira coluna, sem as colunas `ignoradas`. */
function linhasDeTodasAsTabelas(banco: DatabaseSync, ignoradas: readonly string[] = []): Record<string, unknown[]> {
  const tabelas = banco
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((linha) => String(linha.name));
  return Object.fromEntries(
    tabelas.map((tabela) => [
      tabela,
      banco
        .prepare(`SELECT * FROM "${tabela}" ORDER BY 1`)
        .all()
        .map((linha) => Object.fromEntries(Object.entries(linha).filter(([coluna]) => !ignoradas.includes(coluna)))),
    ]),
  );
}

/**
 * O banco na `versao` com uma demanda em cada estado (`I-1` a `I-10`), gravadas como as versões até a 51 gravavam a
 * linha, um rascunho cancelado (`I-11`), dependências e tickets.
 */
function bancoComDemandasGravadasNaLinha(versao: number): {
  banco: DatabaseSync;
  estadoDe: Map<string, EstadoDemanda>;
} {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, versao);
  cadastrarProjetoLoja(banco);
  const estadoDe = new Map(EstadoDemanda.options.map((estado, posicao) => [`I-${String(posicao + 1)}`, estado]));
  estadoDe.set("I-11", "cancelada");
  const inserir = banco.prepare(
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
       criada_por_sessao, enviada, branch) VALUES (?, 'loja', ?, 'problema', 'd', ?, '2026-01-01T00:00:00.000Z', 'f', 's', ?, ?)`,
  );
  for (const [id, estado] of estadoDe) {
    const enviada = id !== "I-11" && estado !== "entender_e_desenhar";
    inserir.run(id, `Demanda ${id}`, estado, Number(enviada), `fabriquinha/${id}`);
    banco
      .prepare(
        `INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
         VALUES (?, 1, 'entender_e_desenhar', 'concluido', '2026-01-01T00:00:00.000Z')`,
      )
      .run(id);
  }
  banco.exec("INSERT INTO dependencia_demanda VALUES ('I-1', 'I-8'), ('I-2', 'I-1')");
  return { banco, estadoDe };
}

/** A situação que a migração dá ao pedido em cada estado do processo, com o envio que esse estado implica. */
const SITUACAO_DO_ESTADO: Record<EstadoDemanda, string> = {
  entender_e_desenhar: "rascunho",
  gate_demanda: "enviado",
  planejar: "enviado",
  gate_planejamento: "enviado",
  em_execucao: "enviado",
  revisar_demanda: "enviado",
  encerrar_demanda: "enviado",
  concluida: "concluido",
  arquivada: "concluido",
  cancelada: "cancelado",
};

test("a 51 deriva a situação de cada pedido do estado e do envio, sem perder linha, coluna nem valor", () => {
  const { banco, estadoDe } = bancoComDemandasGravadasNaLinha(50);
  const linhasAntes = linhasDeTodasAsTabelas(banco);

  migrarBancoDaFabriquinha(banco, 51);

  assert.equal(versaoDo(banco), 51);
  assert.deepEqual(linhasDeTodasAsTabelas(banco, ["situacao"]), linhasAntes);
  assert.deepEqual(
    Object.fromEntries([...estadoDe.keys()].map((id) => [id, situacaoGravada(banco, id)])),
    Object.fromEntries([...estadoDe].map(([id, estado]) => [id, SITUACAO_DO_ESTADO[estado]])),
  );
  banco.close();
});

test("a 53 deixa a linha da demanda só com o pedido: guarda todas as linhas e valores, e o pedido novo nasce sem o estado", () => {
  const { banco } = bancoComDemandasGravadasNaLinha(52);
  const linhasAntes = linhasDeTodasAsTabelas(banco);

  migrarBancoDaFabriquinha(banco, 53);

  assert.equal(versaoDo(banco), 53);
  assert.deepEqual(linhasDeTodasAsTabelas(banco), linhasAntes);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  const colunasOpcionais = banco
    .prepare("SELECT name FROM pragma_table_info('demanda') WHERE \"notnull\" = 0 AND pk = 0 ORDER BY cid")
    .all()
    .map((coluna) => String(coluna.name));
  assert.deepEqual(colunasOpcionais, ["estado", "estado_alterado_em", "branch"]);
  banco.close();
});

test("a migração 65 substitui modelo de etapa pela persona padrão e preserva o effort", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 64);
  cadastrarProjetoLoja(banco);
  banco
    .prepare(
      "INSERT INTO configuracao_etapa_projeto (projeto, etapa, modelo_provedor, modelo_nome, effort) VALUES ('loja', ?, ?, ?, ?)",
    )
    .run("implementar", "openai-codex", "gpt-6.2-sol", "high");
  banco
    .prepare(
      "INSERT INTO configuracao_etapa_projeto (projeto, etapa, modelo_provedor, modelo_nome, effort) VALUES ('loja', ?, ?, ?, ?)",
    )
    .run("revisar_demanda", "anthropic", "claude-opus-5-5", "medium");

  migrarBancoDaFabriquinha(banco, 65);

  assert.deepEqual(
    banco
      .prepare("SELECT etapa, persona_id, effort FROM configuracao_etapa_projeto WHERE projeto = 'loja' ORDER BY etapa")
      .all()
      .map((linha) => ({ ...linha })),
    [
      { etapa: "ajustar_resultado", persona_id: 1, effort: null },
      { etapa: "encerrar_rodada", persona_id: 3, effort: null },
      { etapa: "implementar", persona_id: 1, effort: "high" },
      { etapa: "planejar", persona_id: 1, effort: null },
      { etapa: "resolver_conflito", persona_id: 1, effort: null },
      { etapa: "revisar_demanda", persona_id: 2, effort: "medium" },
      { etapa: "revisar_rodada", persona_id: 2, effort: null },
    ],
  );
  assert.equal(
    banco.prepare("SELECT persona_auditor_automatico FROM projeto WHERE nome = 'loja'").get()
      ?.persona_auditor_automatico,
    1,
  );
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  banco.close();
});

test("a migração 88 põe o harness pi nos projetos gravados e recusa valor fora de pi e claude-code", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 87);
  cadastrarProjetoLoja(banco);
  const antes = linhasDeTodasAsTabelas(banco);

  migrarBancoDaFabriquinha(banco, 88);

  assert.equal(banco.prepare("SELECT harness FROM projeto WHERE nome = 'loja'").get()?.harness, "pi");
  assert.deepEqual(linhasDeTodasAsTabelas(banco, ["harness"]), antes);
  assert.throws(() => {
    banco.exec("UPDATE projeto SET harness = 'codex'");
  }, /CHECK/);
  banco.close();
});

test("a migração 89 acrescenta o objetivo nulo à demanda, sem mudar linha nem quebrar chave estrangeira", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 88);
  cadastrarProjetoLoja(banco);
  banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, criada_por_ferramenta, criada_por_sessao, enviada, situacao)
    VALUES ('I-1', 'loja', 'T', 'problema', 'd', 'f', 's', 0, 'rascunho')`);
  const antes = linhasDeTodasAsTabelas(banco);

  migrarBancoDaFabriquinha(banco, 89);

  assert.equal(banco.prepare("SELECT objetivo FROM demanda WHERE id = 'I-1'").get()?.objetivo, null);
  assert.deepEqual(linhasDeTodasAsTabelas(banco, ["objetivo"]), antes);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  banco.close();
});

test("a migração 104 acrescenta os itens do Boards nulos à demanda, sem mudar linha nem quebrar chave estrangeira", () => {
  const banco = new DatabaseSync(":memory:");
  banco.exec("PRAGMA foreign_keys = ON");
  migrarBancoDaFabriquinha(banco, 103);
  cadastrarProjetoLoja(banco);
  banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, criada_por_ferramenta, criada_por_sessao, enviada, situacao)
    VALUES ('I-1', 'loja', 'T', 'problema', 'd', 'f', 's', 0, 'rascunho')`);
  const antes = linhasDeTodasAsTabelas(banco);

  migrarBancoDaFabriquinha(banco, 104);

  assert.equal(banco.prepare("SELECT itens_do_boards FROM demanda WHERE id = 'I-1'").get()?.itens_do_boards, null);
  assert.deepEqual(linhasDeTodasAsTabelas(banco, ["itens_do_boards"]), antes);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  banco.close();
});

test("o banco aberto pela Fabriquinha registra a 51, a 53, a 58, a 59, a 65, a 88, a 89, a 91 e a 104 de Demandas, e o pedido novo nasce em rascunho", () => {
  const { banco, fechar } = abrirBancoTemporario();
  assert.deepEqual(
    MIGRACOES_DE_DEMANDAS.migracoes.map(({ versao }) => versao),
    [51, 53, 58, 59, 65, 88, 89, 91, 104],
  );
  cadastrarProjetoLoja(banco);
  const autor = { tipo: "externo", ferramenta: "claude", sessao: "s1" } as const;
  const conteudo = { projeto: "loja", titulo: "Título", tipo: "problema", descricao: "d", objetivo: "o" };
  const pedido = montarDemandasDoBanco(banco).registrar(conteudo, autor, (registrado) => registrado);
  assert.equal(situacaoGravada(banco, pedido.id), "rascunho");
  assert.equal(banco.prepare("SELECT estado FROM demanda WHERE id = ?").get(pedido.id)?.estado, null);
  fechar();
});
