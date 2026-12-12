/**
 * A migração 52, do Ciclo de Vida (MELHORIAS §5.1 e §11, regra 1): o estado do desenvolvimento de cada demanda ganha
 * tabela própria, `processo_demanda`, do Processo, que é o único escritor dele. Até a versão 51 o estado, o instante da
 * última mudança e a branch moravam na linha da `demanda`, que é dos Pedidos; a migração os copia, na ordem das linhas,
 * e não apaga nada (a 53, dos Pedidos, só deixa as colunas antigas sem uso).
 */
const MIGRACAO_52_ESTADO_DO_PROCESSO = `
CREATE TABLE processo_demanda (
    demanda_id         TEXT PRIMARY KEY REFERENCES demanda(id),
    estado             TEXT NOT NULL CHECK (estado IN ('entender_e_desenhar','gate_demanda','planejar','gate_planejamento','em_execucao','revisar_demanda','encerrar_demanda','concluida','arquivada','cancelada')),
    estado_alterado_em TEXT NOT NULL,
    branch             TEXT NOT NULL
  );
INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch)
  SELECT id, estado, estado_alterado_em, branch FROM demanda ORDER BY rowid;
`;

const VERSAO_DO_CATALOGO_DE_SKILLS = 66;

const ETAPAS_COM_SKILLS = `'planejar','implementar','revisar_rodada','encerrar_rodada','ajustar_resultado','revisar_demanda','encerrar_demanda','resolver_conflito'`;

/**
 * A migração 66, do Ciclo de Vida: o catálogo de skills. `skill` guarda a origem de cada uma (o nome é o `name` do
 * `SKILL.md` e é único); Git exige URL, ref e caminho e pode ter o commit congelado (tag e commit), pasta exige o
 * caminho, embutida e conteúdo não têm nenhum dos quatro. `versao_skill_conteudo` guarda cada versão salva do
 * `SKILL.md`; `skill_padrao_etapa` e `skill_ajuste_projeto` atribuem skills às etapas, e `skill_execucao` registra a
 * versão exata de cada skill entregue a uma execução (commit ou SHA-256).
 */
const MIGRACAO_DO_CATALOGO_DE_SKILLS = `
CREATE TABLE skill (
    nome             TEXT PRIMARY KEY CHECK (length(nome) > 0),
    origem           TEXT NOT NULL CHECK (origem IN ('embutida','git','pasta','conteudo')),
    url              TEXT CHECK (url IS NULL OR length(url) > 0),
    ref              TEXT CHECK (ref IS NULL OR length(ref) > 0),
    caminho          TEXT CHECK (caminho IS NULL OR length(caminho) > 0),
    commit_congelado TEXT CHECK (commit_congelado IS NULL OR length(commit_congelado) > 0),
    CHECK (origem = 'git' OR (url IS NULL AND ref IS NULL AND commit_congelado IS NULL)),
    CHECK ((origem = 'git' AND url IS NOT NULL AND ref IS NOT NULL AND caminho IS NOT NULL)
        OR (origem = 'pasta' AND caminho IS NOT NULL)
        OR (origem IN ('embutida','conteudo') AND caminho IS NULL))
  );
CREATE TABLE versao_skill_conteudo (
    skill_nome TEXT NOT NULL REFERENCES skill(nome),
    versao     INTEGER NOT NULL CHECK (typeof(versao) = 'integer' AND versao >= 1),
    conteudo   TEXT NOT NULL CHECK (length(conteudo) > 0),
    sha256     TEXT NOT NULL CHECK (length(sha256) = 64 AND sha256 NOT GLOB '*[^0-9a-f]*'),
    PRIMARY KEY (skill_nome, versao)
  );
CREATE TABLE skill_padrao_etapa (
    etapa      TEXT NOT NULL CHECK (etapa IN (${ETAPAS_COM_SKILLS})),
    skill_nome TEXT NOT NULL REFERENCES skill(nome),
    PRIMARY KEY (etapa, skill_nome)
  );
CREATE TABLE skill_ajuste_projeto (
    projeto    TEXT NOT NULL REFERENCES projeto(nome),
    etapa      TEXT NOT NULL CHECK (etapa IN (${ETAPAS_COM_SKILLS})),
    skill_nome TEXT NOT NULL REFERENCES skill(nome),
    acao       TEXT NOT NULL CHECK (acao IN ('acrescenta','retira')),
    PRIMARY KEY (projeto, etapa, skill_nome)
  );
CREATE TABLE skill_execucao (
    execucao_id TEXT NOT NULL REFERENCES processo_do_trabalho(id),
    skill_nome  TEXT NOT NULL REFERENCES skill(nome),
    origem      TEXT NOT NULL CHECK (origem IN ('embutida','git','pasta','conteudo')),
    versao      TEXT NOT NULL CHECK (length(versao) > 0),
    PRIMARY KEY (execucao_id, skill_nome)
  );
`;

const VERSAO_DA_FAXINA_DE_DEMANDA = 68;

/**
 * A migração 68, do Ciclo de Vida: `faxina_demanda` registra cada passo de faxina já feito numa demanda terminal
 * (`passo`, `feito_em`), para que a varredura seja idempotente e um passo acrescentado depois valha também para as
 * demandas antigas.
 */
const MIGRACAO_DA_FAXINA_DE_DEMANDA = `
CREATE TABLE faxina_demanda (
    demanda_id TEXT NOT NULL REFERENCES demanda(id),
    passo      TEXT NOT NULL CHECK (length(passo) > 0),
    feito_em   TEXT NOT NULL CHECK (length(feito_em) > 0),
    PRIMARY KEY (demanda_id, passo)
  );
`;

/** As migrações do Ciclo de Vida, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
export const MIGRACOES_DO_CICLO_DE_VIDA = {
  dominio: "ciclo_de_vida",
  migracoes: [
    { versao: 52, migracao: MIGRACAO_52_ESTADO_DO_PROCESSO },
    { versao: VERSAO_DO_CATALOGO_DE_SKILLS, migracao: MIGRACAO_DO_CATALOGO_DE_SKILLS },
    { versao: VERSAO_DA_FAXINA_DE_DEMANDA, migracao: MIGRACAO_DA_FAXINA_DE_DEMANDA },
  ],
};
