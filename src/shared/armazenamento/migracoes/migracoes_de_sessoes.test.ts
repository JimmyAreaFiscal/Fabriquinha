/**
 * A migração do catálogo de preços sobre um banco com Uso antigo gravado: o catálogo nasce vazio, o Uso antigo não ganha
 * referência de preço e o custo dele não muda, nem quando o catálogo passa a ter o preço do modelo. A migração das
 * personas cria as tabelas e as três personas padrão.
 */
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { migrarBancoDaFabriquinha } from "../../../server/system/banco_da_fabriquinha.ts";
import { listarFatosDaPersona } from "../../../modulos/sessoes/memoria/armazenamento/fatos.ts";
import { lerUsoDasExecucoes } from "../../../modulos/sessoes/metricas_de_execucao/armazenamento/uso_das_execucoes.ts";
import { gravarCatalogoDePrecos } from "../../../modulos/sessoes/modelos/armazenamento/catalogo_de_precos.ts";
import {
  MIGRACOES_DE_SESSOES,
  VERSAO_DA_ATRIBUICAO_POR_PERSONA,
  VERSAO_DA_BUSCA_POR_SEMELHANCA,
  VERSAO_DA_CONVERSA_COM_PERSONA,
  VERSAO_DA_EQUIPE_PADRAO,
  VERSAO_DA_IMAGEM_DA_CONVERSA,
  VERSAO_DA_LEMBRANCA_DA_REFLEXAO,
  VERSAO_DA_MEMORIA_DA_PERSONA,
  VERSAO_DA_PERSONA_DELETADA,
  VERSAO_DA_PERSONA_NO_COMMIT,
  VERSAO_DAS_INSTRUCOES_REVISADAS,
  VERSAO_DO_APRENDIZADO_NA_MEMORIA,
  VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA,
  VERSAO_DAS_ENTRADAS_DA_MEMORIA,
  VERSAO_DO_DONO_DA_SESSAO,
  VERSAO_DO_FEEDBACK_NA_MEMORIA,
  VERSAO_DAS_PERSONAS,
  VERSAO_DO_CATALOGO_DE_PRECOS,
  VERSAO_DO_ROSTO_DA_PERSONA,
  VERSAO_DOS_FATOS_DA_MEMORIA,
} from "./migracoes_de_sessoes.ts";

test("a migração cria o catálogo vazio e não muda o custo do Uso já gravado", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_CATALOGO_DE_PRECOS - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${T}');
    INSERT INTO trabalho_agentico VALUES ('s1', 'I-1', 1, 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha)
      VALUES ('E-1', 's1', '${T}', '${T}', 0), ('E-2', 's1', '${T}', '${T}', 0);
    INSERT INTO uso_modelo_execucao VALUES
      ('E-1', 'anthropic', 'claude-sonnet-5-5', 1000, 500, 0, 0, 4.2),
      ('E-2', 'anthropic', 'claude-sonnet-5-5', 2000, 500, 0, 0, NULL);`);
  const usoAntes = banco.prepare("SELECT * FROM uso_modelo_execucao ORDER BY rowid").all();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_CATALOGO_DE_PRECOS);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DO_CATALOGO_DE_PRECOS);
  assert.deepEqual(banco.prepare("SELECT * FROM preco_do_modelo").all(), []);
  assert.deepEqual(
    banco
      .prepare("SELECT * FROM uso_modelo_execucao ORDER BY rowid")
      .all()
      .map((uso) => ({ ...uso })),
    usoAntes.map((uso) => ({ ...uso, preco_id: null })),
  );
  gravarCatalogoDePrecos(
    banco,
    [
      {
        modelo: { provedor: "anthropic", nome: "claude-sonnet-5-5" },
        usd_por_milhao: { entrada: 2, saida: 10, cache_leitura: 0.1, cache_escrita: 2.5 },
        origem: "pi",
      },
    ],
    "2026-11-13T10:00:00.000Z",
  );
  const [informado, desconhecido] = lerUsoDasExecucoes(banco, ["E-1", "E-2"]);
  assert.deepEqual([informado?.custo, informado?.preco_id], [4.2, undefined]);
  assert.equal(desconhecido?.custo, undefined, "a execução antiga sem custo segue desconhecida");
  assert.deepEqual(
    MIGRACOES_DE_SESSOES.migracoes.map(({ versao }) => versao),
    [
      VERSAO_DO_CATALOGO_DE_PRECOS,
      VERSAO_DAS_PERSONAS,
      VERSAO_DA_ATRIBUICAO_POR_PERSONA,
      VERSAO_DA_PERSONA_NO_COMMIT,
      VERSAO_DA_MEMORIA_DA_PERSONA,
      VERSAO_DAS_ENTRADAS_DA_MEMORIA,
      VERSAO_DA_IMAGEM_DA_CONVERSA,
      VERSAO_DO_FEEDBACK_NA_MEMORIA,
      VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA,
      VERSAO_DO_ROSTO_DA_PERSONA,
      VERSAO_DOS_FATOS_DA_MEMORIA,
      VERSAO_DO_APRENDIZADO_NA_MEMORIA,
      VERSAO_DA_EQUIPE_PADRAO,
      VERSAO_DA_CONVERSA_COM_PERSONA,
      VERSAO_DAS_INSTRUCOES_REVISADAS,
      VERSAO_DA_LEMBRANCA_DA_REFLEXAO,
      VERSAO_DA_BUSCA_POR_SEMELHANCA,
      VERSAO_DA_PERSONA_DELETADA,
      VERSAO_DO_DONO_DA_SESSAO,
    ],
  );
  banco.close();
});

test("a referência do preço só existe com custo: o banco recusa estimativa sem valor", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  banco.exec("PRAGMA foreign_keys = OFF");
  assert.throws(() => {
    banco.exec(`INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida,
        tokens_cache_leitura, tokens_cache_escrita, custo, preco_id) VALUES ('E-1', 'a', 'm', 1, 1, 0, 0, NULL, 1)`);
  }, /CHECK constraint failed/);
  banco.close();
});

test("a migração das personas cria as três personas padrão e recusa o nome repetido", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DAS_PERSONAS - 1);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'persona'").get()?.n, 0);

  migrarBancoDaFabriquinha(banco, VERSAO_DAS_PERSONAS);

  assert.deepEqual(
    banco
      .prepare("SELECT nome, autor_nome, autor_email, modelo_provedor, modelo_nome, effort FROM persona ORDER BY id")
      .all()
      .map((persona) => ({ ...persona })),
    [
      ["Desenvolvimento", "desenvolvimento@fabriquinha.local", "claude-sonnet-5-5", "medium"],
      ["Revisão", "revisao@fabriquinha.local", "claude-opus-5-5", "medium"],
      ["Encerramento", "encerramento@fabriquinha.local", "claude-sonnet-5-5", "low"],
    ].map(([nome, autor_email, modelo_nome, effort]) => ({
      nome,
      autor_nome: nome,
      autor_email,
      modelo_provedor: "claude-bridge",
      modelo_nome,
      effort,
    })),
  );
  assert.equal(banco.prepare("SELECT count(*) AS n FROM persona WHERE length(prompt_base) > 0").get()?.n, 3);
  assert.throws(() => {
    banco.exec(
      "INSERT INTO persona SELECT 9, 'Revisão', papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort FROM persona WHERE id = 2",
    );
  }, /UNIQUE constraint failed/);
  banco.close();
});

const lerEquipePadrao = (banco: DatabaseSync) =>
  banco
    .prepare("SELECT id, nome, autor_email, modelo_nome, effort FROM persona WHERE id > 3 ORDER BY id")
    .all()
    .map((persona) => ({ ...persona }));

const EQUIPE_PADRAO = [
  {
    id: 4,
    nome: "Johnny Dev",
    autor_email: "johnny@fabriquinha.local",
    modelo_nome: "claude-sonnet-5-5",
    effort: "medium",
  },
  {
    id: 5,
    nome: "Ruth Tech Lead",
    autor_email: "ruth@fabriquinha.local",
    modelo_nome: "claude-sonnet-5-5",
    effort: "medium",
  },
  {
    id: 6,
    nome: "Amanda QA",
    autor_email: "amanda@fabriquinha.local",
    modelo_nome: "claude-opus-5-5",
    effort: "medium",
  },
  {
    id: 7,
    nome: "Montesquieu Revisor",
    autor_email: "montesquieu@fabriquinha.local",
    modelo_nome: "claude-opus-5-5",
    effort: "medium",
  },
  { id: 8, nome: "Fátima", autor_email: "fatima@fabriquinha.local", modelo_nome: "claude-sonnet-5-5", effort: "low" },
];

test("a migração da equipe padrão cria as cinco personas com os ids 4 a 8, cada uma com o seu prompt base e a sua semente do rosto", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_EQUIPE_PADRAO - 1);
  assert.deepEqual(lerEquipePadrao(banco), []);

  migrarBancoDaFabriquinha(banco, VERSAO_DA_EQUIPE_PADRAO);

  assert.deepEqual(lerEquipePadrao(banco), EQUIPE_PADRAO);
  assert.deepEqual(
    banco
      .prepare(
        "SELECT substr(prompt_base, 1, instr(prompt_base, ',') - 1) AS abertura FROM persona WHERE id > 3 ORDER BY id",
      )
      .all()
      .map((persona) => persona.abertura),
    EQUIPE_PADRAO.map(({ nome }) => `Você é ${nome}`),
  );
  const sementes = banco
    .prepare("SELECT semente_do_rosto FROM persona WHERE id > 3 ORDER BY id")
    .all()
    .map((persona) => String(persona.semente_do_rosto));
  assert.ok(sementes.every((semente) => /^[0-9a-f]{32}$/.test(semente)));
  assert.equal(new Set(sementes).size, EQUIPE_PADRAO.length);
  banco.close();
});

test("a migração da equipe padrão deixa como está a persona já cadastrada com o mesmo id e o mesmo nome", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_EQUIPE_PADRAO - 1);
  banco.exec(
    "INSERT INTO persona SELECT 4, 'Johnny Dev', 'papel do operador', autor_nome, 'operador@fabriquinha.local', 'prompt do operador', modelo_provedor, modelo_nome, effort, 'semente-do-operador' FROM persona WHERE id = 1",
  );

  migrarBancoDaFabriquinha(banco, VERSAO_DA_EQUIPE_PADRAO);

  assert.deepEqual(
    lerEquipePadrao(banco).map(({ id, autor_email }) => ({ id, autor_email })),
    EQUIPE_PADRAO.map(({ id, autor_email }) => ({
      id,
      autor_email: id === 4 ? "operador@fabriquinha.local" : autor_email,
    })),
  );
  assert.equal(banco.prepare("SELECT prompt_base FROM persona WHERE id = 4").get()?.prompt_base, "prompt do operador");
  banco.close();
});

test("a migração da atribuição por persona deixa a execução antiga sem persona e cria o registro das respostas", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_ATRIBUICAO_POR_PERSONA - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${T}');
    INSERT INTO trabalho_agentico VALUES ('s1', 'I-1', 1, 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-1', 's1', '${T}', '${T}', 0);`);

  migrarBancoDaFabriquinha(banco, VERSAO_DA_ATRIBUICAO_POR_PERSONA);

  assert.equal(banco.prepare("SELECT persona_id FROM processo_do_trabalho WHERE id = 'E-1'").get()?.persona_id, null);
  banco.exec(`INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em)
    VALUES ('p', 'r', 'E-1', 1, '${T}')`);
  assert.throws(() => {
    banco.exec(`INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em)
      VALUES ('p', 'r', 'E-1', 99, '${T}')`);
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("a migração da persona no commit deixa o commit antigo sem persona", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_PERSONA_NO_COMMIT - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${T}');
    INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em)
      VALUES ('${"a".repeat(40)}', 'I-1', 1, 'm', '${T}');`);

  migrarBancoDaFabriquinha(banco, VERSAO_DA_PERSONA_NO_COMMIT);

  assert.equal(banco.prepare("SELECT persona_id FROM commit_ticket_demanda").get()?.persona_id, null);
  assert.throws(() => {
    banco.exec("UPDATE commit_ticket_demanda SET persona_id = 99");
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("a migração da memória da persona cria as versões por arquivo, com a versão única e a persona existente", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_MEMORIA_DA_PERSONA);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`INSERT INTO versao_memoria_persona VALUES (1, 'testes.md', 1, '# Testes', 'usuario', NULL, '${T}')`);
  banco.exec(`INSERT INTO versao_memoria_persona VALUES (1, 'testes.md', 2, NULL, 'usuario', NULL, '${T}')`);
  assert.throws(() => {
    banco.exec(`INSERT INTO versao_memoria_persona VALUES (1, 'testes.md', 2, 'x', 'usuario', NULL, '${T}')`);
  }, /UNIQUE constraint failed/);
  assert.throws(() => {
    banco.exec(`INSERT INTO versao_memoria_persona VALUES (99, 'testes.md', 1, 'x', 'usuario', NULL, '${T}')`);
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("a migração das entradas da memória cria entradas pendentes e reprocessamentos com a persona existente", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DAS_ENTRADAS_DA_MEMORIA);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, em)
    VALUES (1, 'aprendizado', 'rode a fitness', 'I-1', '${T}')`);
  assert.equal(banco.prepare("SELECT reprocessamento_id FROM entrada_memoria_persona").get()?.reprocessamento_id, null);
  banco.exec(`INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, motivo, em)
    VALUES (1, 'I-1', 'falha', 'o pi caiu', '${T}')`);
  banco.exec(`INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em)
    VALUES (1, 'I-1', 'sucesso', '${T}')`);
  const recusas: [string, RegExp][] = [
    [
      `INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, em) VALUES (1, 'feedback', 'x', 'I-1', '${T}')`,
      /CHECK constraint failed/,
    ],
    [
      `INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, em) VALUES (1, 'aprendizado', '', 'I-1', '${T}')`,
      /CHECK constraint failed/,
    ],
    [
      `INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, em) VALUES (99, 'aprendizado', 'x', 'I-1', '${T}')`,
      /FOREIGN KEY constraint failed/,
    ],
    [
      `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em) VALUES (1, 'I-1', 'falha', '${T}')`,
      /CHECK constraint failed/,
    ],
    [
      `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, motivo, em) VALUES (1, 'I-1', 'sucesso', 'x', '${T}')`,
      /CHECK constraint failed/,
    ],
    ["UPDATE entrada_memoria_persona SET reprocessamento_id = 99", /FOREIGN KEY constraint failed/],
  ];
  for (const [instrucao, erro] of recusas) {
    assert.throws(() => {
      banco.exec(instrucao);
    }, erro);
  }
  banco.close();
});

test("a migração do feedback preserva as entradas e passa a aceitar o feedback com o artefato, e só ele", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_IMAGEM_DA_CONVERSA);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(
    `INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, em) VALUES (1, 'I-1', 'sucesso', '${T}')`,
  );
  banco.exec(`INSERT INTO entrada_memoria_persona (persona_id, fonte, texto, demanda_id, rodada_id, em, reprocessamento_id)
    VALUES (1, 'aprendizado', 'rode a fitness', 'I-1', 2, '${T}', 1)`);
  const antes = banco
    .prepare("SELECT * FROM entrada_memoria_persona")
    .all()
    .map((linha) => ({ ...linha }));

  migrarBancoDaFabriquinha(banco, VERSAO_DO_FEEDBACK_NA_MEMORIA);
  assert.deepEqual(
    banco
      .prepare("SELECT * FROM entrada_memoria_persona")
      .all()
      .map((linha) => ({ ...linha })),
    [{ ...antes[0], artefato_tipo: null, artefato_id: null }],
  );
  const entrada = (campos: string, valores: string) =>
    `INSERT INTO entrada_memoria_persona (persona_id, texto, demanda_id, em, ${campos}) VALUES (1, 'x', 'I-1', '${T}', ${valores})`;
  banco.exec(entrada("fonte, artefato_tipo, artefato_id", "'feedback', 'commit', 'abc123'"));
  const recusas = [
    entrada("fonte", "'feedback'"),
    entrada("fonte, artefato_tipo, artefato_id", "'aprendizado', 'commit', 'abc123'"),
    entrada("fonte, artefato_tipo", "'feedback', 'commit'"),
    entrada("fonte, artefato_tipo, artefato_id", "'feedback', 'pr', 'abc123'"),
    entrada("fonte, artefato_tipo, artefato_id", "'feedback', 'commit', ''"),
  ];
  for (const instrucao of recusas) {
    assert.throws(() => {
      banco.exec(instrucao);
    }, /CHECK constraint failed/);
  }
  assert.equal(
    banco.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'entrada_memoria_da_persona'").get()?.n,
    1,
  );
  banco.close();
});

test("a migração do arquivo único apaga os arquivos de tema, com origem usuario, e preserva o histórico e o memoria.md", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_FEEDBACK_NA_MEMORIA);
  const T = "2026-10-01T12:00:00.000Z";
  const temasDaDesenvolvimento = ["a", "b", "c", "d", "e", "f"].map((tema) => `${tema}.md`);
  const temasDaRevisao = ["g", "h", "i", "j"].map((tema) => `${tema}.md`);
  const gravar = (persona: number, arquivo: string, versao: number, conteudo: string | null) =>
    banco
      .prepare("INSERT INTO versao_memoria_persona VALUES (?, ?, ?, ?, 'agente', NULL, ?)")
      .run(persona, arquivo, versao, conteudo, T);
  for (const arquivo of temasDaDesenvolvimento) {
    gravar(1, arquivo, 1, "# v1");
    gravar(1, arquivo, 2, "# v2");
  }
  for (const arquivo of temasDaRevisao) gravar(2, arquivo, 1, "# v1");
  gravar(2, "removido.md", 1, "# v1");
  gravar(2, "removido.md", 2, null);
  gravar(1, "memoria.md", 1, "# Memória");
  const versoes = () =>
    banco
      .prepare("SELECT persona_id, arquivo, versao, conteudo, origem FROM versao_memoria_persona ORDER BY 1, 2, 3")
      .all()
      .map((linha) => ({ ...linha }));
  const antes = versoes();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA);
  migrarBancoDaFabriquinha(banco, VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA);

  const depois = versoes();
  const novas = depois.filter(
    (linha) =>
      !antes.some(
        (antiga) =>
          antiga.persona_id === linha.persona_id && antiga.arquivo === linha.arquivo && antiga.versao === linha.versao,
      ),
  );
  assert.equal(novas.length, 10);
  assert.ok(novas.every((linha) => linha.conteudo === null && linha.origem === "usuario"));
  assert.deepEqual(
    novas.map((linha) => [linha.persona_id, linha.arquivo, linha.versao]).sort(),
    [
      ...temasDaDesenvolvimento.map((arquivo) => [1, arquivo, 3]),
      ...temasDaRevisao.map((arquivo) => [2, arquivo, 2]),
    ].sort(),
  );
  assert.deepEqual(
    depois.filter((linha) =>
      antes.some(
        (antiga) =>
          antiga.persona_id === linha.persona_id && antiga.arquivo === linha.arquivo && antiga.versao === linha.versao,
      ),
    ),
    antes,
  );
  const memoriaAtual = banco
    .prepare(
      `SELECT arquivo FROM versao_memoria_persona AS v
       WHERE conteudo IS NOT NULL AND versao = (SELECT max(versao) FROM versao_memoria_persona WHERE persona_id = v.persona_id AND arquivo = v.arquivo)`,
    )
    .all()
    .map((linha) => linha.arquivo);
  assert.deepEqual(memoriaAtual, ["memoria.md"]);
  banco.close();
});

test("a migração da imagem da conversa registra cada imagem uma vez por sessão, com o SHA-256 completo", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_IMAGEM_DA_CONVERSA);
  const sha256 = "a".repeat(64);
  banco.exec(`INSERT INTO imagem_da_conversa VALUES ('pi-1', '${sha256}'), ('pi-2', '${sha256}')`);
  assert.throws(() => {
    banco.exec(`INSERT INTO imagem_da_conversa VALUES ('pi-1', '${sha256}')`);
  }, /UNIQUE constraint failed/);
  assert.throws(() => {
    banco.exec("INSERT INTO imagem_da_conversa VALUES ('pi-1', 'curto')");
  }, /CHECK constraint failed/);
  assert.throws(() => {
    banco.exec(`INSERT INTO imagem_da_conversa VALUES ('', '${sha256}')`);
  }, /CHECK constraint failed/);
  banco.close();
});

test("a migração do rosto dá a cada persona que já existia uma semente própria, e o banco migrado a guarda", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_FEEDBACK_NA_MEMORIA);
  migrarBancoDaFabriquinha(banco, VERSAO_DO_ROSTO_DA_PERSONA);
  const sementes = banco
    .prepare("SELECT semente_do_rosto AS semente FROM persona ORDER BY id")
    .all()
    .map(({ semente }) => String(semente));
  assert.equal(sementes.length, 3);
  assert.ok(sementes.every((semente) => /^[0-9a-f]{32}$/.test(semente)));
  assert.equal(new Set(sementes).size, 3, "cada persona tem a sua semente");
  banco.close();
});

test("a migração dos fatos cria o índice que acha sem acento, a lembrança do fato e recusa lembrança de fato inexistente", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_ROSTO_DA_PERSONA);
  assert.equal(
    banco.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name = 'fato_memoria_persona'").get()?.n,
    0,
  );

  migrarBancoDaFabriquinha(banco, VERSAO_DOS_FATOS_DA_MEMORIA);

  banco.exec(`INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
    VALUES (1, 'a migração quebrou', 'r', 'c', 'j', 'I-1', '2026-10-01T12:00:00.000Z')`);
  assert.equal(
    banco
      .prepare("SELECT count(*) AS n FROM fato_memoria_persona_busca WHERE fato_memoria_persona_busca MATCH 'migracao'")
      .get()?.n,
    1,
  );
  banco.exec(
    "INSERT INTO lembranca_memoria_persona (fato_id, demanda_id, execucao_id, em) VALUES (1, 'I-1', 'E-1', 'agora')",
  );
  assert.throws(() => {
    banco.exec(
      "INSERT INTO lembranca_memoria_persona (fato_id, demanda_id, execucao_id, em) VALUES (99, 'I-1', 'E-1', 'agora')",
    );
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("CA-8: a migração da busca por semelhança tira o índice de palavras e guarda um vetor por fato, sem perder os fatos", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_BUSCA_POR_SEMELHANCA - 1);
  const inserirFatoAntigo = `INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
    VALUES (1, 'f', 'r', 'c', 'j', 'I-1', '2026-10-01T12:00:00.000Z')`;
  banco.exec(inserirFatoAntigo);

  migrarBancoDaFabriquinha(banco);

  banco.exec(inserirFatoAntigo);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM fato_memoria_persona").get()?.n, 2);
  assert.equal(
    banco.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name LIKE 'fato_memoria_persona_%'").get()?.n,
    0,
  );
  banco.exec("INSERT INTO vetor_memoria_persona (fato_id, modelo, vetor) VALUES (1, 'm', x'00000000')");
  assert.throws(() => {
    banco.exec("INSERT INTO vetor_memoria_persona (fato_id, modelo, vetor) VALUES (99, 'm', x'00000000')");
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("a migração do aprendizado preserva as versões antigas com os três campos nulos e recusa texto vazio", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DOS_FATOS_DA_MEMORIA);
  banco.exec(`INSERT INTO versao_memoria_persona (persona_id, arquivo, versao, conteudo, origem, em)
    VALUES (1, 'memoria.md', 1, 'antigo', 'usuario', '2026-10-01T12:00:00.000Z')`);

  migrarBancoDaFabriquinha(banco, VERSAO_DO_APRENDIZADO_NA_MEMORIA);

  assert.deepEqual(
    { ...banco.prepare("SELECT aprendizado, justificativa, execucao_id FROM versao_memoria_persona").get() },
    { aprendizado: null, justificativa: null, execucao_id: null },
  );
  assert.throws(() => {
    banco.exec("UPDATE versao_memoria_persona SET aprendizado = ''");
  }, /CHECK constraint failed/);
  banco.close();
});

test("CA-11: a migração marca as lembranças da reflexão do encerramento, que saem da contagem do fato", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_LEMBRANCA_DA_REFLEXAO - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${T}'), ('I-1', 2, 'encerrar_demanda', 'aberto', '${T}');
    INSERT INTO trabalho_agentico VALUES ('trabalho', 'I-1', 1, 'autonomo', 'c1'),
      ('reflexao', 'I-1', 2, 'autonomo', 'c2'), ('conversa', NULL, NULL, 'interativo', 'c3');
    INSERT INTO conversa_com_persona VALUES ('conversa', 1);
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
      ('E-trabalho', 'trabalho', '${T}', '${T}', 0), ('E-reflexao', 'reflexao', '${T}', '${T}', 0),
      ('E-conversa', 'conversa', '${T}', '${T}', 0);
    INSERT INTO fato_memoria_persona (persona_id, fato, resultado, conclusao, justificativa, demanda_id, em)
      VALUES (1, 'f', 'r', 'c', 'j', 'I-1', '${T}'), (1, 'g', 'r', 'c', 'j', 'I-1', '${T}');`);
  const lembrar = banco.prepare(
    "INSERT INTO lembranca_memoria_persona (fato_id, demanda_id, execucao_id, em) VALUES (?, 'I-1', ?, ?)",
  );
  for (const execucao of [...Array<string>(2).fill("E-trabalho"), ...Array<string>(5).fill("E-reflexao")]) {
    lembrar.run(1, execucao, T);
  }
  lembrar.run(2, "E-conversa", T);

  migrarBancoDaFabriquinha(banco);

  assert.deepEqual(
    Object.fromEntries(listarFatosDaPersona(banco, 1).map(({ fato, lembrancas }) => [fato, lembrancas])),
    { f: 2, g: 1 },
  );
  assert.throws(() => {
    banco.exec("UPDATE lembranca_memoria_persona SET da_reflexao = 2");
  }, /CHECK constraint failed/);
  banco.close();
});

test("a migração da conversa preserva as sessões de ticket e aceita a sessão sem demanda nem ticket, os dois juntos", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_CONVERSA_COM_PERSONA - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'aberto', '${T}');
    INSERT INTO trabalho_agentico VALUES ('s1', 'I-1', 1, 'autonomo', 'c1'), ('s2', 'I-1', 1, 'interativo', 'c2');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-1', 's2', '${T}', '${T}', 0);`);

  migrarBancoDaFabriquinha(banco, VERSAO_DA_CONVERSA_COM_PERSONA);

  assert.deepEqual(
    banco
      .prepare("SELECT * FROM trabalho_agentico ORDER BY rowid")
      .all()
      .map((s) => ({ ...s })),
    [
      { id: "s1", demanda_id: "I-1", ticket_id: 1, modo: "autonomo", conversa_referencia: "c1" },
      { id: "s2", demanda_id: "I-1", ticket_id: 1, modo: "interativo", conversa_referencia: "c2" },
    ],
  );
  assert.equal(banco.prepare("SELECT trabalho_id FROM processo_do_trabalho").get()?.trabalho_id, "s2");
  banco.exec("INSERT INTO trabalho_agentico VALUES ('c3', NULL, NULL, 'interativo', 'c3')");
  banco.exec("INSERT INTO conversa_com_persona VALUES ('c3', 1)");
  assert.throws(() => {
    banco.exec("INSERT INTO trabalho_agentico VALUES ('c4', 'I-1', NULL, 'interativo', 'c4')");
  }, /CHECK constraint failed/);
  assert.throws(() => {
    banco.exec("INSERT INTO trabalho_agentico VALUES ('c5', 'I-1', 9, 'interativo', 'c5')");
  }, /FOREIGN KEY constraint failed/);
  assert.throws(() => {
    banco.exec("INSERT INTO conversa_com_persona VALUES ('c3', 99)");
  }, /constraint failed/);
  assert.throws(() => {
    banco.exec("INSERT INTO conversa_com_persona VALUES ('nao-existe', 1)");
  }, /FOREIGN KEY constraint failed/);
  banco.close();
});

test("a migração da persona deletada mantém ativas as personas anteriores", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DA_PERSONA_DELETADA - 1);
  const antes = banco.prepare("SELECT count(*) AS total FROM persona").get()?.total;

  migrarBancoDaFabriquinha(banco, VERSAO_DA_PERSONA_DELETADA);

  assert.equal(banco.prepare("PRAGMA user_version").get()?.user_version, VERSAO_DA_PERSONA_DELETADA);
  assert.equal(banco.prepare("SELECT count(*) AS total FROM persona WHERE deletada_em IS NULL").get()?.total, antes);
  banco.close();
});

test("a migração do dono da sessão traduz ticket e persona, preserva a ordem, as execuções e o Uso, e troca o modo consulta", () => {
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco, VERSAO_DO_DONO_DA_SESSAO - 1);
  const T = "2026-10-01T12:00:00.000Z";
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe/loja', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta,
      criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '${T}', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
      VALUES ('I-1', 'em_execucao', '${T}', 'fabriquinha/I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 12, 'implementar', 'aberto', '${T}');
    INSERT INTO trabalho_agentico VALUES ('z', 'I-1', 12, 'autonomo', 'cz'), ('b', NULL, NULL, 'interativo', 'cb'),
      ('a', 'I-1', 12, 'consulta', 'ca');
    INSERT INTO conversa_com_persona VALUES ('b', 2);
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('E-1', 'a', '${T}', '${T}', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida,
      tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('E-1', 'p', 'm', 1, 2, 3, 4, 0.5);`);
  const execucoesEUso = () =>
    JSON.stringify([
      banco.prepare("SELECT * FROM processo_do_trabalho").all(),
      banco.prepare("SELECT * FROM uso_modelo_execucao").all(),
    ]);
  const antes = execucoesEUso();

  migrarBancoDaFabriquinha(banco, VERSAO_DO_DONO_DA_SESSAO);

  const doTicket = { dono_tipo: "ticket", dono_id: "I-1.T12", dono_grupo: "I-1" };
  assert.deepEqual(
    banco
      .prepare("SELECT * FROM trabalho_agentico ORDER BY rowid")
      .all()
      .map((s) => ({ ...s })),
    [
      { id: "z", ...doTicket, modo: "autonomo", conversa_referencia: "cz" },
      { id: "b", dono_tipo: "persona", dono_id: "2", dono_grupo: null, modo: "interativo", conversa_referencia: "cb" },
      { id: "a", ...doTicket, modo: "interativo", conversa_referencia: "ca" },
    ],
  );
  assert.equal(execucoesEUso(), antes);
  assert.deepEqual(banco.prepare("PRAGMA foreign_key_check").all(), []);
  assert.throws(() => {
    banco.exec("INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES ('E-2', 'nao', '2026', 0)");
  }, /FOREIGN KEY constraint failed/);
  assert.throws(() => {
    banco.exec("INSERT INTO trabalho_agentico VALUES ('x', 'ticket', 'I-1.T12', 'I-1', 'consulta', 'cx')");
  }, /CHECK constraint failed/);
  banco.close();
});
