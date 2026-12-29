/**
 * A migração do slot, de Ambiente (CONCEITOS.md §7): o container ganha o número do slot, que o nomeia no docker
 * (`fabriquinha-slot-<n>`). É nulo nas linhas que já existem, que a reconciliação da subida elimina, e único entre os
 * que não foram eliminados, então o número de um eliminado volta a servir.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DO_SLOT_DO_AMBIENTE = 57;

/** @testes o teste da instância monta o banco na versão anterior a ela */
export const VERSAO_DA_INSTANCIA = 60;

const MIGRACAO_DO_SLOT_DO_AMBIENTE = `
ALTER TABLE ambiente ADD COLUMN slot INTEGER CHECK (slot IS NULL OR (typeof(slot) = 'integer' AND slot >= 1));
CREATE UNIQUE INDEX ux_ambiente_slot ON ambiente(slot) WHERE estado <> 'eliminado';
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_INSTALACAO_DO_HARNESS = 61;

/** A migração da instância: a Fabriquinha ganha um nome (`fab-3f9a`) que rotula e nomeia os containers dela no docker. */
const MIGRACAO_DA_INSTANCIA = `
CREATE TABLE instancia_da_fabriquinha (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  nome TEXT NOT NULL CHECK (nome GLOB 'fab-[0-9a-f][0-9a-f][0-9a-f][0-9a-f]')
);
INSERT INTO instancia_da_fabriquinha (id, nome) VALUES (1, 'fab-' || lower(hex(randomblob(2))));
`;

/** A instalação do harness (o pi do host) com que o container foi criado; nula nas linhas que existem, que contam como instalação diferente. */
const MIGRACAO_DA_INSTALACAO_DO_HARNESS = "ALTER TABLE ambiente ADD COLUMN instalacao_do_harness TEXT;";

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_REMOCAO_DO_ESTADO_LIVRE = 82;

/**
 * A migração que tira o estado `livre` do Ambiente e as configurações do conjunto que só serviam ao reaproveitamento:
 * o `livre` que ainda existir vira `sujo`, para a gestão eliminá-lo, e a capacidade do conjunto fica.
 */
const MIGRACAO_DA_REMOCAO_DO_ESTADO_LIVRE = `
ALTER TABLE configuracao_ambiente DROP COLUMN conjunto;
ALTER TABLE configuracao_ambiente DROP COLUMN minimo_do_conjunto;
ALTER TABLE configuracao_ambiente DROP COLUMN ociosidade_para_eliminar_min;
CREATE TABLE ambiente_nova (
    id                    TEXT PRIMARY KEY CHECK (length(id) > 0),
    container_id          TEXT NOT NULL UNIQUE CHECK (length(container_id) > 0),
    imagem                TEXT NOT NULL CHECK (length(imagem) > 0),
    estado                TEXT NOT NULL CHECK (estado IN ('alocado','sujo','eliminado')),
    alocado_para          TEXT CHECK (alocado_para IS NULL OR length(alocado_para) > 0),
    criado_em             TEXT NOT NULL,
    liberado_em           TEXT,
    slot                  INTEGER CHECK (slot IS NULL OR (typeof(slot) = 'integer' AND slot >= 1)),
    instalacao_do_harness TEXT,
    CHECK ((estado = 'alocado') = (alocado_para IS NOT NULL))
  );
INSERT INTO ambiente_nova (id, container_id, imagem, estado, alocado_para, criado_em, liberado_em, slot, instalacao_do_harness)
  SELECT id, container_id, imagem, CASE estado WHEN 'livre' THEN 'sujo' ELSE estado END, alocado_para, criado_em, liberado_em, slot, instalacao_do_harness
  FROM ambiente ORDER BY rowid;
DROP TABLE ambiente;
ALTER TABLE ambiente_nova RENAME TO ambiente;
CREATE UNIQUE INDEX ux_ambiente_alocado_para ON ambiente(alocado_para) WHERE estado = 'alocado';
CREATE INDEX ix_ambiente_imagem_estado ON ambiente(imagem, estado);
CREATE UNIQUE INDEX ux_ambiente_slot ON ambiente(slot) WHERE estado <> 'eliminado';
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_VEZ_DO_E2E = 90;

/**
 * A migração da vez do e2e: a fila do e2e de cada projeto, em que quem chegou antes (menor `id`) tem a vez. A linha que não
 * renova `renovada_em` há mais de 2 minutos é descartada por quem pede a vez.
 */
const MIGRACAO_DA_VEZ_DO_E2E = `
CREATE TABLE vez_do_e2e (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    projeto     TEXT NOT NULL,
    ocupante    TEXT NOT NULL,
    origem      TEXT NOT NULL CHECK (origem IN ('verificacao', 'agente')),
    renovada_em TEXT NOT NULL,
    UNIQUE (projeto, ocupante, origem)
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_DESTINOS_DE_REDE = 99;

/**
 * A migração dos destinos de rede: a Configuração do Ambiente ganha a lista `host:porta`, e as CPUs decimais gravadas no
 * tipo container, que a configuração passou a recusar, sobem para o inteiro seguinte para o serviço continuar subindo.
 */
const MIGRACAO_DOS_DESTINOS_DE_REDE = `
ALTER TABLE configuracao_ambiente ADD COLUMN destinos_de_rede TEXT NOT NULL DEFAULT '["api.anthropic.com:443"]';
UPDATE configuracao_ambiente SET cpus = CAST(cpus AS INTEGER) + (cpus > CAST(cpus AS INTEGER)) WHERE tipo = 'container';
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DO_NOME_DE_VAGA_REPETIDO = 100;

/**
 * A migração do nome de vaga repetido: `container_id` passou a guardar o nome do sandbox (`<instância>-slot-<n>`), que
 * volta a servir depois de eliminado, então só é único entre os não eliminados. O SQLite não tira um `UNIQUE` de coluna,
 * então a tabela é reconstruída.
 */
const MIGRACAO_DO_NOME_DE_VAGA_REPETIDO = `
CREATE TABLE ambiente_nova (
    id                    TEXT PRIMARY KEY CHECK (length(id) > 0),
    container_id          TEXT NOT NULL CHECK (length(container_id) > 0),
    imagem                TEXT NOT NULL CHECK (length(imagem) > 0),
    estado                TEXT NOT NULL CHECK (estado IN ('alocado','sujo','eliminado')),
    alocado_para          TEXT CHECK (alocado_para IS NULL OR length(alocado_para) > 0),
    criado_em             TEXT NOT NULL,
    liberado_em           TEXT,
    slot                  INTEGER CHECK (slot IS NULL OR (typeof(slot) = 'integer' AND slot >= 1)),
    instalacao_do_harness TEXT,
    CHECK ((estado = 'alocado') = (alocado_para IS NOT NULL))
  );
INSERT INTO ambiente_nova (id, container_id, imagem, estado, alocado_para, criado_em, liberado_em, slot, instalacao_do_harness)
  SELECT id, container_id, imagem, estado, alocado_para, criado_em, liberado_em, slot, instalacao_do_harness
  FROM ambiente ORDER BY rowid;
DROP TABLE ambiente;
ALTER TABLE ambiente_nova RENAME TO ambiente;
CREATE UNIQUE INDEX ux_ambiente_alocado_para ON ambiente(alocado_para) WHERE estado = 'alocado';
CREATE INDEX ix_ambiente_imagem_estado ON ambiente(imagem, estado);
CREATE UNIQUE INDEX ux_ambiente_slot ON ambiente(slot) WHERE estado <> 'eliminado';
CREATE UNIQUE INDEX ux_ambiente_container_id ON ambiente(container_id) WHERE estado <> 'eliminado';
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_MICROVM = 101;

/**
 * A migração da microVM: o tipo `container` da Configuração do Ambiente passa a se chamar `microvm`, e a coluna
 * `container_id` passa a `nome_da_vaga`. O SQLite não troca o `CHECK` de uma coluna, então a configuração é reconstruída.
 */
const MIGRACAO_DA_MICROVM = `
CREATE TABLE configuracao_ambiente_nova (
    id                     INTEGER PRIMARY KEY CHECK (id = 1),
    tipo                   TEXT NOT NULL DEFAULT 'host_local' CHECK (tipo IN ('host_local','microvm')),
    memoria_maxima_mb      INTEGER NOT NULL DEFAULT 2048 CHECK (typeof(memoria_maxima_mb) = 'integer' AND memoria_maxima_mb >= 512),
    cpus                   REAL NOT NULL DEFAULT 2 CHECK (typeof(cpus) IN ('integer','real') AND cpus > 0),
    capacidade_do_conjunto INTEGER CHECK (capacidade_do_conjunto IS NULL OR (typeof(capacidade_do_conjunto) = 'integer' AND capacidade_do_conjunto >= 1)),
    destinos_de_rede       TEXT NOT NULL DEFAULT '["api.anthropic.com:443"]'
  );
INSERT INTO configuracao_ambiente_nova (id, tipo, memoria_maxima_mb, cpus, capacidade_do_conjunto, destinos_de_rede)
  SELECT id, CASE tipo WHEN 'container' THEN 'microvm' ELSE tipo END, memoria_maxima_mb, cpus, capacidade_do_conjunto, destinos_de_rede
  FROM configuracao_ambiente;
DROP TABLE configuracao_ambiente;
ALTER TABLE configuracao_ambiente_nova RENAME TO configuracao_ambiente;
ALTER TABLE ambiente RENAME COLUMN container_id TO nome_da_vaga;
DROP INDEX ux_ambiente_container_id;
CREATE UNIQUE INDEX ux_ambiente_nome_da_vaga ON ambiente(nome_da_vaga) WHERE estado <> 'eliminado';
`;

/** As migrações de Ambiente, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
export const MIGRACOES_DE_AMBIENTE = {
  dominio: "ambiente",
  migracoes: [
    { versao: VERSAO_DO_SLOT_DO_AMBIENTE, migracao: MIGRACAO_DO_SLOT_DO_AMBIENTE },
    { versao: VERSAO_DA_INSTANCIA, migracao: MIGRACAO_DA_INSTANCIA },
    { versao: VERSAO_DA_INSTALACAO_DO_HARNESS, migracao: MIGRACAO_DA_INSTALACAO_DO_HARNESS },
    { versao: VERSAO_DA_REMOCAO_DO_ESTADO_LIVRE, migracao: MIGRACAO_DA_REMOCAO_DO_ESTADO_LIVRE },
    { versao: VERSAO_DA_VEZ_DO_E2E, migracao: MIGRACAO_DA_VEZ_DO_E2E },
    { versao: VERSAO_DOS_DESTINOS_DE_REDE, migracao: MIGRACAO_DOS_DESTINOS_DE_REDE },
    { versao: VERSAO_DO_NOME_DE_VAGA_REPETIDO, migracao: MIGRACAO_DO_NOME_DE_VAGA_REPETIDO },
    { versao: VERSAO_DA_MICROVM, migracao: MIGRACAO_DA_MICROVM },
  ],
};
