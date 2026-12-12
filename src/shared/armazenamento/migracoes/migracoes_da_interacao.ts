/** A versão do banco que esta migração entrega; trocá-la é trocar só esta linha. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_EVENTOS_DE_INTERACAO = 63;

/**
 * Os eventos da interação do Auditor (resposta a pergunta e mensagem livre): o que é comum a todos nas colunas, e o
 * resto de cada tipo em `dados`. Sem chave estrangeira: medir não pode travar a remoção de projeto nem de demanda.
 */
const MIGRACAO_DOS_EVENTOS_DE_INTERACAO = `
CREATE TABLE IF NOT EXISTS eventos_de_interacao (
    id       INTEGER PRIMARY KEY,
    tipo     TEXT NOT NULL CHECK (tipo IN ('resposta_a_pergunta', 'mensagem_livre')),
    dados    TEXT NOT NULL CHECK (json_valid(dados)),
    projeto  TEXT NOT NULL CHECK (length(projeto) > 0),
    demanda  TEXT NOT NULL CHECK (length(demanda) > 0),
    instante TEXT NOT NULL CHECK (length(instante) > 0)
  );
CREATE INDEX IF NOT EXISTS ix_eventos_de_interacao_instante ON eventos_de_interacao (instante);
CREATE TABLE IF NOT EXISTS inicio_da_medicao (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    instante TEXT NOT NULL
  );
INSERT OR IGNORE INTO inicio_da_medicao (id, instante)
  VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
`;

const MIGRACAO_DO_INICIO_DA_MEDICAO = `
CREATE TABLE IF NOT EXISTS inicio_da_medicao (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    instante TEXT NOT NULL
  );
INSERT OR IGNORE INTO inicio_da_medicao (id, instante)
  VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_EVENTOS_DE_ARTEFATO = 67;

/**
 * A abertura e o fim de artefato entram nos tipos aceitos: o SQLite não altera o CHECK, então a tabela é refeita com os
 * eventos que já existem.
 */
const MIGRACAO_DOS_EVENTOS_DE_ARTEFATO = `
CREATE TABLE eventos_de_interacao_nova (
    id       INTEGER PRIMARY KEY,
    tipo     TEXT NOT NULL CHECK (tipo IN ('resposta_a_pergunta', 'mensagem_livre', 'abertura_de_artefato', 'fim_de_artefato')),
    dados    TEXT NOT NULL CHECK (json_valid(dados)),
    projeto  TEXT NOT NULL CHECK (length(projeto) > 0),
    demanda  TEXT NOT NULL CHECK (length(demanda) > 0),
    instante TEXT NOT NULL CHECK (length(instante) > 0)
  );
INSERT INTO eventos_de_interacao_nova (id, tipo, dados, projeto, demanda, instante)
  SELECT id, tipo, dados, projeto, demanda, instante FROM eventos_de_interacao;
DROP TABLE eventos_de_interacao;
ALTER TABLE eventos_de_interacao_nova RENAME TO eventos_de_interacao;
CREATE INDEX ix_eventos_de_interacao_instante ON eventos_de_interacao (instante);
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_EVENTOS_DE_VISITA = 68;

/**
 * A visita à página, o clique e o fim da visita entram nos tipos aceitos, e o projeto e a demanda passam a poder faltar
 * (as páginas globais não têm nenhum): a tabela é refeita com os eventos que já existem.
 */
const MIGRACAO_DOS_EVENTOS_DE_VISITA = `
CREATE TABLE eventos_de_interacao_nova (
    id       INTEGER PRIMARY KEY,
    tipo     TEXT NOT NULL CHECK (tipo IN ('resposta_a_pergunta', 'mensagem_livre', 'abertura_de_artefato', 'fim_de_artefato', 'visita_de_tela', 'clique_na_visita', 'fim_da_visita')),
    dados    TEXT NOT NULL CHECK (json_valid(dados)),
    projeto  TEXT CHECK (projeto IS NULL OR length(projeto) > 0),
    demanda  TEXT CHECK (demanda IS NULL OR length(demanda) > 0),
    instante TEXT NOT NULL CHECK (length(instante) > 0)
  );
INSERT INTO eventos_de_interacao_nova (id, tipo, dados, projeto, demanda, instante)
  SELECT id, tipo, dados, projeto, demanda, instante FROM eventos_de_interacao;
DROP TABLE eventos_de_interacao;
ALTER TABLE eventos_de_interacao_nova RENAME TO eventos_de_interacao;
CREATE INDEX ix_eventos_de_interacao_instante ON eventos_de_interacao (instante);
`;

/** As migrações de Interação, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
export const MIGRACOES_DA_INTERACAO = {
  dominio: "interacao",
  migracoes: [
    { versao: VERSAO_DOS_EVENTOS_DE_INTERACAO - 1, migracao: MIGRACAO_DOS_EVENTOS_DE_INTERACAO },
    { versao: VERSAO_DOS_EVENTOS_DE_INTERACAO, migracao: MIGRACAO_DO_INICIO_DA_MEDICAO },
    { versao: VERSAO_DOS_EVENTOS_DE_ARTEFATO, migracao: MIGRACAO_DOS_EVENTOS_DE_ARTEFATO },
    { versao: VERSAO_DOS_EVENTOS_DE_VISITA, migracao: MIGRACAO_DOS_EVENTOS_DE_VISITA },
  ],
};
