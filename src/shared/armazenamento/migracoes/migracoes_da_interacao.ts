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

/** As migrações de Interação, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
const MIGRACAO_DO_INICIO_DA_MEDICAO = `
CREATE TABLE IF NOT EXISTS inicio_da_medicao (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    instante TEXT NOT NULL
  );
INSERT OR IGNORE INTO inicio_da_medicao (id, instante)
  VALUES (1, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));
`;

export const MIGRACOES_DA_INTERACAO = {
  dominio: "interacao",
  migracoes: [
    { versao: VERSAO_DOS_EVENTOS_DE_INTERACAO - 1, migracao: MIGRACAO_DOS_EVENTOS_DE_INTERACAO },
    { versao: VERSAO_DOS_EVENTOS_DE_INTERACAO, migracao: MIGRACAO_DO_INICIO_DA_MEDICAO },
  ],
};
