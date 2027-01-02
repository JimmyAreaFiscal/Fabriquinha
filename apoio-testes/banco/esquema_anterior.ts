import { DatabaseSync } from "node:sqlite";
import { migrar } from "../../src/shared/armazenamento/banco.ts";
import { ESQUEMA_V36, MIGRACOES, VERSAO_LINHA_DE_BASE } from "../../src/shared/armazenamento/migracoes/migracoes.ts";

export const ESTADO_NOVO_DA_DEMANDA: Readonly<Record<string, string>> = {
  registro: "entender_e_desenhar",
  aprovacao_demanda: "gate_demanda",
  planejamento: "planejar",
  aprovacao_planejamento: "gate_planejamento",
  execucao: "em_execucao",
  revisao_demanda: "revisar_demanda",
  encerramento: "encerrar_demanda",
  concluida: "concluida",
  arquivada: "arquivada",
  cancelada: "cancelada",
};
export const ESTADO_NOVO_DA_RODADA: Readonly<Record<string, string>> = {
  desenvolvimento: "implementar",
  revisao: "revisar_rodada",
  encerramento: "encerrar_rodada",
  aprovacao_pull_request: "gate_pr",
  sessao: "ajustar_resultado",
  concluida: "concluida",
};
export const ESTADO_NOVO_DO_TICKET: Readonly<Record<string, string>> = {
  aberto: "aberto",
  em_execucao: "em_execucao",
  concluido: "concluido",
  falhou: "falhou",
  fechado: "cancelado",
  cancelado: "cancelado",
};
export const ETAPA_NOVA: Readonly<Record<string, string>> = {
  demanda: "entender_e_desenhar",
  planejar: "planejar",
  implementar: "implementar",
  revisar_rodada: "revisar_rodada",
  encerrar_rodada: "encerrar_rodada",
  sessao_em_aberto: "ajustar_resultado",
  revisar_demanda: "revisar_demanda",
  encerrar_demanda: "encerrar_demanda",
  resolver_conflito: "resolver_conflito",
};

export const ESTADOS_DA_DEMANDA_EM_ANDAMENTO = Object.entries(ESTADO_NOVO_DA_DEMANDA).slice(0, 7);
export const ESTADOS_DA_RODADA_EM_ANDAMENTO = Object.entries(ESTADO_NOVO_DA_RODADA).slice(0, 5);

function voltaDoMapeamento(coluna: string, novoDoAntigo: Readonly<Record<string, string>>): string {
  const casos = Object.entries(novoDoAntigo)
    .filter(([antigo, novo]) => antigo !== novo && antigo !== "fechado")
    .map(([antigo, novo]) => `WHEN '${novo}' THEN '${antigo}'`);
  return `CASE ${coluna} ${casos.join(" ")} ELSE ${coluna} END`;
}

function criacaoAnterior(esquemaAnterior: DatabaseSync, tabela: string, nome: string): string {
  const linha = esquemaAnterior.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(tabela);
  return String(linha?.sql).replace(new RegExp(`^CREATE TABLE "?${tabela}"?`), `CREATE TABLE ${nome}`);
}

export function rebaixarParaEsquemaAnterior(banco: DatabaseSync): void {
  const esquemaAnterior = new DatabaseSync(":memory:");
  esquemaAnterior.exec(ESQUEMA_V36);
  esquemaAnterior.exec(`PRAGMA user_version = ${String(VERSAO_LINHA_DE_BASE)}`);
  migrar(esquemaAnterior, MIGRACOES.slice(0, 1));

  const colunas = (tabela: string) =>
    (esquemaAnterior.prepare(`PRAGMA table_info(${tabela})`).all() as { name: string }[]).map((c) => c.name);
  const copiar = (tabela: string, expressoes: Readonly<Record<string, string>>) => {
    const antigas = colunas(tabela);
    const nova = `${tabela}_antiga`;
    const selecao = antigas.map((coluna) => expressoes[coluna] ?? coluna);
    banco.exec(criacaoAnterior(esquemaAnterior, tabela, nova));
    banco.exec(
      `INSERT INTO ${nova} (${antigas.join(", ")}) SELECT ${selecao.join(", ")} FROM ${tabela} ORDER BY rowid`,
    );
  };

  banco.exec("PRAGMA foreign_keys = OFF");
  banco.exec("BEGIN");
  try {
    banco.exec(`
      CREATE TABLE configuracao_etapa_projeto_antiga (
        projeto TEXT NOT NULL REFERENCES projeto(nome) ON DELETE CASCADE,
        etapa TEXT NOT NULL,
        modelo_provedor TEXT,
        modelo_nome TEXT,
        effort TEXT,
        PRIMARY KEY (projeto, etapa)
      );
      INSERT INTO configuracao_etapa_projeto_antiga (projeto, etapa, modelo_provedor, modelo_nome, effort)
        SELECT configuracao.projeto, configuracao.etapa, persona.modelo_provedor, persona.modelo_nome, configuracao.effort
        FROM configuracao_etapa_projeto configuracao
        JOIN persona ON persona.id = configuracao.persona_id;
      DROP TABLE configuracao_etapa_projeto;
      DROP TABLE vez_do_e2e;
      ALTER TABLE configuracao_etapa_projeto_antiga RENAME TO configuracao_etapa_projeto;
      ALTER TABLE projeto DROP COLUMN persona_auditor_automatico;
      ALTER TABLE projeto DROP COLUMN effort_auditor_automatico;
      ALTER TABLE projeto DROP COLUMN harness;
      ALTER TABLE projeto DROP COLUMN modelo_provedor_auditor_automatico;
      ALTER TABLE projeto DROP COLUMN modelo_nome_auditor_automatico;
      ALTER TABLE demanda DROP COLUMN objetivo;
      ALTER TABLE demanda DROP COLUMN itens_do_boards;
    `);
    const doProcesso = (coluna: string) =>
      `(SELECT p.${coluna} FROM processo_demanda p WHERE p.demanda_id = demanda.id)`;
    copiar("demanda", {
      fase: voltaDoMapeamento(doProcesso("estado"), ESTADO_NOVO_DA_DEMANDA),
      fase_alterada_em: doProcesso("estado_alterado_em"),
      branch: doProcesso("branch"),
    });
    banco.exec(
      "ALTER TABLE commit_ticket_demanda DROP COLUMN persona_id; DROP TABLE resposta_automatica; ALTER TABLE processo_do_trabalho DROP COLUMN persona_id; DROP TABLE lembranca_memoria_persona; DROP TABLE vetor_memoria_persona; DROP TABLE fato_memoria_persona; DROP TABLE entrada_memoria_persona; DROP TABLE reprocessamento_memoria; DROP TABLE versao_memoria_persona; DROP TABLE alteracao_persona; DROP TABLE persona;",
    );
    banco.exec("ALTER TABLE uso_modelo_execucao DROP COLUMN preco_id; DROP TABLE preco_do_modelo;");
    banco.exec(
      "DROP TABLE imagem_da_conversa; DROP TABLE faxina_demanda; DROP TABLE comentario_do_pr; DROP TABLE acao_externa_demanda; DROP TABLE encerramento_anterior_demanda; DROP TABLE problema_demanda; DROP TABLE processo_demanda; DROP TABLE configuracao_ambiente;",
    );
    banco.exec(
      "DROP TABLE skill_execucao; DROP TABLE skill_ajuste_projeto; DROP TABLE skill_padrao_etapa; DROP TABLE versao_skill_conteudo; DROP TABLE skill;",
    );
    copiar("rodada", { fase: voltaDoMapeamento("estado", ESTADO_NOVO_DA_RODADA) });
    copiar("ticket_demanda", {
      etapa: voltaDoMapeamento("etapa", ETAPA_NOVA),
      status: "estado",
      status_alterado_em: "estado_alterado_em",
      enviado_em: "NULL",
      origem_ticket_id: "NULL",
      devolucoes: "0",
      motivo_falha: "NULL",
      retomadas_automaticas: "0",
    });
    copiar("configuracao_etapa_projeto", { etapa: voltaDoMapeamento("etapa", ETAPA_NOVA) });
    copiar("decisao_ticket", { resultado: "CASE resultado WHEN 'reprovado' THEN 'recusado' ELSE resultado END" });
    banco.exec(`
      DROP INDEX ux_processo_do_trabalho_hash_do_token;
      ALTER TABLE processo_do_trabalho DROP COLUMN hash_do_token;
    `);
    banco.exec(`
      ALTER TABLE commit_humano_posterior RENAME TO retrabalho_demanda;
      DROP INDEX ix_commit_humano_posterior_origem;
      DROP INDEX ix_commit_humano_posterior_alterador;
      CREATE INDEX ix_retrabalho_demanda_origem ON retrabalho_demanda(demanda_id, ticket_origem_id);
      CREATE INDEX ix_retrabalho_demanda_alterador ON retrabalho_demanda(alterador_demanda_id, ticket_id);
    `);
    banco.exec(`
      DROP TABLE versao_plano;
      DROP TABLE arquivo_previsto_rodada;
      DROP TABLE arquivo_previsto_demanda;
    `);
    banco.exec("DROP TABLE instancia_da_fabriquinha;");
    banco.exec("DROP TABLE comando_instalacao_projeto;");
    banco.exec(`
      ALTER TABLE projeto ADD COLUMN imagem_do_ambiente TEXT CHECK (imagem_do_ambiente IS NULL OR length(imagem_do_ambiente) > 0);
      ALTER TABLE projeto DROP COLUMN arquivos_de_dependencias;
    `);
    banco.exec(`
      DROP TABLE ambiente;
      ALTER TABLE configuracao DROP COLUMN ambiente_tipo;
      ALTER TABLE configuracao DROP COLUMN ambiente_memoria_maxima_mb;
      ALTER TABLE configuracao DROP COLUMN ambiente_cpus;
      ALTER TABLE configuracao DROP COLUMN ambiente_ociosidade_para_eliminar_min;
      ALTER TABLE projeto DROP COLUMN imagem_do_ambiente;
      ALTER TABLE processo_do_trabalho DROP COLUMN ambiente_id;
    `);
    banco.exec(`
      CREATE TABLE sessao_externa_demanda (
        ferramenta TEXT NOT NULL,
        sessao     TEXT NOT NULL,
        demanda_id TEXT NOT NULL REFERENCES demanda(id),
        PRIMARY KEY (ferramenta, sessao)
      );
      INSERT INTO sessao_externa_demanda SELECT ferramenta, sessao, demanda_id FROM trabalho_nao_gerenciado;
      DROP TABLE trabalho_nao_gerenciado;
      DROP TABLE uso_declarado;
      ALTER TABLE processo_do_trabalho RENAME COLUMN trabalho_id TO sessao_id;
      ALTER TABLE processo_do_trabalho RENAME TO execucao_sessao;
      CREATE TABLE trabalho_do_ticket (
        id TEXT PRIMARY KEY,
        demanda_id TEXT NOT NULL,
        ticket_id INTEGER NOT NULL,
        modo TEXT NOT NULL,
        conversa_referencia TEXT NOT NULL,
        FOREIGN KEY (demanda_id, ticket_id) REFERENCES ticket_demanda(demanda_id, ticket_id)
      );
      INSERT INTO trabalho_do_ticket
        SELECT id, dono_grupo, CAST(substr(dono_id, length(dono_grupo) + 3) AS INTEGER), modo, conversa_referencia
        FROM trabalho_agentico ORDER BY rowid;
      DROP TABLE trabalho_agentico;
      ALTER TABLE trabalho_do_ticket RENAME TO trabalho_agentico;
      ALTER TABLE trabalho_agentico RENAME TO sessao;
      CREATE INDEX ix_sessao_ticket ON sessao(demanda_id, ticket_id);
      DROP INDEX ix_processo_do_trabalho_trabalho;
      CREATE INDEX ix_execucao_sessao_sessao ON execucao_sessao(sessao_id);
      ALTER TABLE avaliacao DROP COLUMN grupo_processo;
    `);
    banco.exec(`
      DROP TABLE tentativa;
      ALTER TABLE execucao_sessao ADD COLUMN erro TEXT CHECK (erro IS NULL OR length(erro) > 0);
    `);
    copiar("encerramento_demanda", {
      pr_numero:
        "(SELECT numero FROM pull_request p WHERE p.demanda_id = encerramento_demanda.demanda_id AND p.rodada_id IS NULL)",
      pr_url:
        "(SELECT url FROM pull_request p WHERE p.demanda_id = encerramento_demanda.demanda_id AND p.rodada_id IS NULL)",
    });
    banco.exec("DROP TABLE pull_request");
    copiar("sequencia", { nome: "CASE nome WHEN 'demanda' THEN 'issue' ELSE nome END" });
    for (const tabela of [
      "ticket_demanda",
      "rodada",
      "demanda",
      "configuracao_etapa_projeto",
      "sequencia",
      "decisao_ticket",
      "encerramento_demanda",
    ]) {
      banco.exec(`DROP TABLE ${tabela}`);
    }
    for (const tabela of [
      "demanda",
      "rodada",
      "ticket_demanda",
      "configuracao_etapa_projeto",
      "sequencia",
      "decisao_ticket",
      "encerramento_demanda",
    ]) {
      banco.exec(`ALTER TABLE ${tabela}_antiga RENAME TO ${tabela}`);
    }
    banco.exec(criacaoAnterior(esquemaAnterior, "decisao_ticket_historico", "decisao_ticket_historico"));
    banco.exec(`
      ALTER TABLE projeto RENAME COLUMN raiz_git TO repo;
      ALTER TABLE projeto RENAME COLUMN chave_sonarqube TO sonar_project_key;
      ALTER TABLE projeto ADD COLUMN cursor_commit_humano TEXT CHECK (cursor_commit_humano IS NULL OR length(cursor_commit_humano) > 0);
    `);
    banco.exec(`PRAGMA user_version = ${String(VERSAO_LINHA_DE_BASE + 1)}`);
    banco.exec("COMMIT");
  } catch (erro) {
    banco.exec("ROLLBACK");
    throw erro;
  } finally {
    banco.exec("PRAGMA foreign_keys = ON");
    esquemaAnterior.close();
  }
}
