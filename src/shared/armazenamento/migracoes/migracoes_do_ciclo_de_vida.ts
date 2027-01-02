import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { relogioDoSistema } from "../../nucleo/relogio.ts";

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

const VERSAO_DA_DATA_DAS_VERSOES_DE_SKILL = 75;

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

/**
 * A migração 75, do Ciclo de Vida: cada versão salva de uma skill de conteúdo guarda o instante em que foi salva
 * (`salva_em`, ISO). As versões que já existiam recebem o instante da migração.
 */
const MIGRACAO_DA_DATA_DAS_VERSOES_DE_SKILL = `
ALTER TABLE versao_skill_conteudo ADD COLUMN salva_em TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z' CHECK (length(salva_em) > 0);
UPDATE versao_skill_conteudo SET salva_em = strftime('%Y-%m-%dT%H:%M:%fZ', 'now');
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_PARTIDA_DA_DEMANDA = 71;

/**
 * A migração 71, do Ciclo de Vida: a branch e o commit de onde a branch da demanda partiu, quando partiu da branch de
 * uma predecessora e não de `origin/<branch_base>`. As demandas que existem ficam sem partida (nulos), e as duas colunas
 * andam juntas.
 */
const MIGRACAO_DA_PARTIDA_DA_DEMANDA = `
ALTER TABLE processo_demanda ADD COLUMN partida_branch TEXT CHECK (partida_branch IS NULL OR length(partida_branch) > 0);
ALTER TABLE processo_demanda ADD COLUMN partida_commit TEXT CHECK (partida_commit IS NULL OR length(partida_commit) > 0);
CREATE TRIGGER processo_demanda_partida_completa_ao_inserir BEFORE INSERT ON processo_demanda
  WHEN (NEW.partida_branch IS NULL) <> (NEW.partida_commit IS NULL)
  BEGIN SELECT RAISE(ABORT, 'a partida da demanda exige a branch e o commit juntos'); END;
CREATE TRIGGER processo_demanda_partida_completa_ao_atualizar BEFORE UPDATE ON processo_demanda
  WHEN (NEW.partida_branch IS NULL) <> (NEW.partida_commit IS NULL)
  BEGIN SELECT RAISE(ABORT, 'a partida da demanda exige a branch e o commit juntos'); END;
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_DEFEITOS_DA_DECISAO = 73;

/**
 * A migração 73, do Ciclo de Vida: os defeitos que a revisão integral reprova e a conferência que a revisão seguinte
 * faz deles, em JSON na Decisão. As decisões que existem ficam sem os dois (nulos).
 */
const MIGRACAO_DOS_DEFEITOS_DA_DECISAO = `
ALTER TABLE decisao_ticket ADD COLUMN defeitos TEXT CHECK (defeitos IS NULL OR json_valid(defeitos));
ALTER TABLE decisao_ticket ADD COLUMN conferencia TEXT CHECK (conferencia IS NULL OR json_valid(conferencia));
`;

const VERSAO_DA_FAXINA_DE_DEMANDA = 74;

/**
 * A migração 74, do Ciclo de Vida: `faxina_demanda` registra cada passo de faxina já feito numa demanda terminal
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

const VERSAO_DAS_SKILLS_DE_PARTIDA = 79;

const PASTA_DAS_SKILLS_DE_PARTIDA = fileURLToPath(new URL("../../../modulos/sessoes/skills/partida", import.meta.url));

const PREFIXO_DAS_SKILLS_DE_METODO = "metodo-";

/**
 * A migração 79, do Ciclo de Vida: semeia, uma vez só, cada `metodo-<etapa>` de `skills/partida` como skill de conteúdo
 * na versão 1 e a acrescenta ao padrão global da etapa. Skill de mesmo nome já existente fica como está, sem entrar no
 * padrão, e a retirada que o operador fizer depois não volta, porque a migração não roda de novo. É escrita sobre as
 * tabelas porque o shared não importa o catálogo do domínio.
 */
function semearSkillsDePartida(banco: DatabaseSync): void {
  const semearSkillDeConteudo = criarSemeadorDeSkillDeConteudo(banco);
  for (const nome of readdirSync(PASTA_DAS_SKILLS_DE_PARTIDA).sort((a, b) => a.localeCompare(b))) {
    const conteudo = readFileSync(`${PASTA_DAS_SKILLS_DE_PARTIDA}/${nome}/SKILL.md`, "utf8");
    const etapa = nome.slice(PREFIXO_DAS_SKILLS_DE_METODO.length).replaceAll("-", "_");
    semearSkillDeConteudo(nome, conteudo, [etapa]);
  }
}

function criarSemeadorDeSkillDeConteudo(
  banco: DatabaseSync,
): (nome: string, conteudo: string, etapas: readonly string[]) => boolean {
  const instante = relogioDoSistema.agora();
  const existe = banco.prepare("SELECT 1 FROM skill WHERE nome = ?");
  const criarSkill = banco.prepare("INSERT INTO skill (nome, origem) VALUES (?, 'conteudo')");
  const gravarVersao = banco.prepare(
    "INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em) VALUES (?, 1, ?, ?, ?)",
  );
  const acrescentarAoPadrao = banco.prepare("INSERT INTO skill_padrao_etapa (etapa, skill_nome) VALUES (?, ?)");
  return (nome, conteudo, etapas) => {
    if (existe.get(nome) !== undefined) return false;
    criarSkill.run(nome);
    gravarVersao.run(nome, conteudo, createHash("sha256").update(conteudo).digest("hex"), instante);
    for (const etapa of etapas) acrescentarAoPadrao.run(etapa, nome);
    return true;
  };
}

const VERSAO_DAS_SKILLS_DA_EQUIPE = 84;

const PASTA_DAS_SKILLS_DA_EQUIPE = fileURLToPath(new URL("../../../modulos/sessoes/skills/equipe", import.meta.url));

const ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE = ["implementar", "ajustar_resultado"];

const SKILLS_DA_EQUIPE: Record<string, { etapas: string[]; metodoSubstituido?: string }> = {
  tdd: { etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  "diagnosticar-bug": { etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  "simplificar-o-diff": { etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  "verificar-antes-de-concluir": { etapas: [...ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE, "resolver_conflito"] },
  "resolver-conflito": { etapas: ["resolver_conflito"] },
  "revisar-rodada": { etapas: ["revisar_rodada"], metodoSubstituido: "metodo-revisar-rodada" },
  "revisar-demanda": { etapas: ["revisar_demanda"], metodoSubstituido: "metodo-revisar-demanda" },
};

/**
 * A migração 80, do Ciclo de Vida: semeia, uma vez só, as skills da equipe de `sessoes/skills/equipe` como skills de
 * conteúdo na versão 1 e as acrescenta ao padrão global das etapas, conforme `SKILLS_DA_EQUIPE`. `revisar-rodada` e
 * `revisar-demanda` tiram do padrão a `metodo-*` da etapa, que continua instalada. Skill de mesmo nome já existente fica
 * como está, sem entrar no padrão nem tirar a `metodo-*`, e a retirada que o operador fizer depois não volta, porque a
 * migração não roda de novo.
 */
function semearSkillsDaEquipe(banco: DatabaseSync): void {
  const semearSkillDeConteudo = criarSemeadorDeSkillDeConteudo(banco);
  const retirarDoPadrao = banco.prepare("DELETE FROM skill_padrao_etapa WHERE etapa = ? AND skill_nome = ?");
  for (const [nome, { etapas, metodoSubstituido }] of Object.entries(SKILLS_DA_EQUIPE)) {
    const conteudo = readFileSync(`${PASTA_DAS_SKILLS_DA_EQUIPE}/${nome}/SKILL.md`, "utf8");
    if (!semearSkillDeConteudo(nome, conteudo, etapas) || metodoSubstituido === undefined) continue;
    for (const etapa of etapas) retirarDoPadrao.run(etapa, metodoSubstituido);
  }
}

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DO_PROBLEMA_DA_DEMANDA = 92;

/**
 * A migração 92, do Ciclo de Vida: `problema_demanda` guarda cada problema registrado no encerramento da demanda, com a
 * origem, o passo do encerramento, a descrição e o ticket `revisar_demanda` que ele abriu. As demandas que existem ficam
 * sem problema.
 */
const MIGRACAO_DO_PROBLEMA_DA_DEMANDA = `
CREATE TABLE problema_demanda (
    demanda_id    TEXT NOT NULL REFERENCES demanda(id),
    numero        INTEGER NOT NULL CHECK (typeof(numero) = 'integer' AND numero >= 1),
    origem        TEXT NOT NULL CHECK (origem IN ('fabriquinha','auditor','externo')),
    passo         TEXT NOT NULL CHECK (passo IN ('check_final','integracao','limpeza','manual')),
    descricao     TEXT NOT NULL CHECK (length(descricao) > 0),
    registrado_em TEXT NOT NULL CHECK (length(registrado_em) > 0),
    ticket_id     INTEGER NOT NULL,
    PRIMARY KEY (demanda_id, numero),
    FOREIGN KEY (demanda_id, ticket_id) REFERENCES ticket_demanda(demanda_id, ticket_id)
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DO_ENCERRAMENTO_ANTERIOR = 94;

/**
 * A migração 94, do Ciclo de Vida: `encerramento_anterior_demanda` guarda cada encerramento que a demanda concluída deixou
 * ao ser reaberta por um problema: a base, o SHA do merge e o PR final integrado, que o encerramento seguinte não
 * confunde com o atual. As demandas que existem ficam sem encerramento anterior.
 */
const MIGRACAO_DO_ENCERRAMENTO_ANTERIOR = `
CREATE TABLE encerramento_anterior_demanda (
    demanda_id       TEXT NOT NULL REFERENCES demanda(id),
    numero           INTEGER NOT NULL CHECK (typeof(numero) = 'integer' AND numero >= 1),
    base             TEXT NOT NULL CHECK (length(base) > 0),
    integracao_sha   TEXT NOT NULL CHECK (length(integracao_sha) > 0),
    pr_numero        INTEGER NOT NULL CHECK (typeof(pr_numero) = 'integer' AND pr_numero > 0),
    pr_url           TEXT NOT NULL CHECK (length(pr_url) > 0),
    pr_head          TEXT NOT NULL CHECK (length(pr_head) > 0),
    pr_estado        TEXT NOT NULL CHECK (pr_estado IN ('aberto','integrado','fechado')),
    pr_atualizado_em TEXT NOT NULL CHECK (length(pr_atualizado_em) > 0),
    PRIMARY KEY (demanda_id, numero)
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_COMENTARIOS_DO_PR = 95;

/**
 * A migração 95, do Ciclo de Vida: `comentario_do_pr` guarda cada comentário do PR final levado a um problema da demanda,
 * com a resposta proposta, o desfecho e o que o Auditor já fez dela.
 */
const MIGRACAO_DOS_COMENTARIOS_DO_PR = `
CREATE TABLE comentario_do_pr (
    demanda_id TEXT NOT NULL,
    pr         INTEGER NOT NULL,
    thread     TEXT NOT NULL CHECK (length(thread) > 0),
    autor      TEXT NOT NULL,
    texto      TEXT NOT NULL,
    arquivo    TEXT,
    linha      INTEGER,
    url        TEXT NOT NULL,
    problema   INTEGER NOT NULL,
    resposta   TEXT,
    desfecho   TEXT CHECK (desfecho IN ('corrigido','nao_corrigido')),
    indicacao  TEXT,
    estado     TEXT NOT NULL CHECK (estado IN ('aberto','proposta','aceita','respondida','postada')),
    PRIMARY KEY (demanda_id, pr, thread),
    FOREIGN KEY (demanda_id, problema) REFERENCES problema_demanda(demanda_id, numero),
    CHECK (estado = 'aberto' OR (resposta IS NOT NULL AND desfecho IS NOT NULL))
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_COMENTARIOS_DA_RODADA = 96;

/**
 * A migração 96, do Ciclo de Vida: `comentario_do_pr` passa a guardar também os comentários do PR da rodada, que têm
 * `rodada_id` e `ticket_id` (o `implementar` corretivo) no lugar do problema da demanda; `ticket_da_reprovacao_id` é o
 * `implementar` criado pela última reprovação da resposta.
 */
const MIGRACAO_DOS_COMENTARIOS_DA_RODADA = `
CREATE TABLE comentario_do_pr_96 (
    demanda_id TEXT NOT NULL,
    pr         INTEGER NOT NULL,
    thread     TEXT NOT NULL CHECK (length(thread) > 0),
    autor      TEXT NOT NULL,
    texto      TEXT NOT NULL,
    arquivo    TEXT,
    linha      INTEGER,
    url        TEXT NOT NULL,
    problema   INTEGER,
    rodada_id  INTEGER,
    ticket_id  INTEGER,
    ticket_da_reprovacao_id INTEGER,
    resposta   TEXT,
    desfecho   TEXT CHECK (desfecho IN ('corrigido','nao_corrigido')),
    indicacao  TEXT,
    estado     TEXT NOT NULL CHECK (estado IN ('aberto','proposta','aceita','respondida','postada')),
    PRIMARY KEY (demanda_id, pr, thread),
    FOREIGN KEY (demanda_id, problema) REFERENCES problema_demanda(demanda_id, numero),
    CHECK (estado = 'aberto' OR (resposta IS NOT NULL AND desfecho IS NOT NULL)),
    CHECK ((problema IS NOT NULL AND rodada_id IS NULL AND ticket_id IS NULL)
        OR (problema IS NULL AND rodada_id IS NOT NULL AND ticket_id IS NOT NULL))
  );
INSERT INTO comentario_do_pr_96
    (demanda_id, pr, thread, autor, texto, arquivo, linha, url, problema, resposta, desfecho, indicacao, estado)
  SELECT demanda_id, pr, thread, autor, texto, arquivo, linha, url, problema, resposta, desfecho, indicacao, estado
  FROM comentario_do_pr ORDER BY rowid;
DROP TABLE comentario_do_pr;
ALTER TABLE comentario_do_pr_96 RENAME TO comentario_do_pr;
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DAS_ACOES_EXTERNAS = 102;

/**
 * A migração 102, do Ciclo de Vida: a Decisão ganha a ferramenta e a sessão que a enviaram pelo Auditor, e
 * `acao_externa_demanda` guarda o que uma ferramenta cancelou, reabriu ou arquivou.
 */
const MIGRACAO_DAS_ACOES_EXTERNAS = `
ALTER TABLE decisao_ticket ADD COLUMN por_ferramenta TEXT;
ALTER TABLE decisao_ticket ADD COLUMN por_sessao TEXT;
CREATE TABLE acao_externa_demanda (
    demanda_id TEXT NOT NULL REFERENCES demanda(id),
    numero     INTEGER NOT NULL CHECK (typeof(numero) = 'integer' AND numero >= 1),
    acao       TEXT NOT NULL CHECK (acao IN ('cancelar','reabrir','arquivar')),
    ticket_id  INTEGER,
    ferramenta TEXT NOT NULL CHECK (length(ferramenta) > 0),
    sessao     TEXT NOT NULL CHECK (length(sessao) > 0),
    em         TEXT NOT NULL CHECK (length(em) > 0),
    PRIMARY KEY (demanda_id, numero)
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DOS_TIPOS_DO_PROBLEMA = 105;

/**
 * A migração 105, do Ciclo de Vida: `problema_demanda` guarda os checks falhos (JSON) e a quantidade de comentários
 * abertos de cada devolução automática. Os problemas que existem ficam sem os dois.
 */
const MIGRACAO_DOS_TIPOS_DO_PROBLEMA = `
ALTER TABLE problema_demanda ADD COLUMN checks_falhos TEXT;
ALTER TABLE problema_demanda ADD COLUMN comentarios_abertos INTEGER;
`;

/** As migrações do Ciclo de Vida, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
export const MIGRACOES_DO_CICLO_DE_VIDA = {
  dominio: "ciclo_de_vida",
  migracoes: [
    { versao: 52, migracao: MIGRACAO_52_ESTADO_DO_PROCESSO },
    { versao: VERSAO_DO_CATALOGO_DE_SKILLS, migracao: MIGRACAO_DO_CATALOGO_DE_SKILLS },
    { versao: VERSAO_DA_PARTIDA_DA_DEMANDA, migracao: MIGRACAO_DA_PARTIDA_DA_DEMANDA },
    { versao: VERSAO_DOS_DEFEITOS_DA_DECISAO, migracao: MIGRACAO_DOS_DEFEITOS_DA_DECISAO },
    { versao: VERSAO_DA_FAXINA_DE_DEMANDA, migracao: MIGRACAO_DA_FAXINA_DE_DEMANDA },
    { versao: VERSAO_DA_DATA_DAS_VERSOES_DE_SKILL, migracao: MIGRACAO_DA_DATA_DAS_VERSOES_DE_SKILL },
    { versao: VERSAO_DAS_SKILLS_DE_PARTIDA, migracao: semearSkillsDePartida },
    { versao: VERSAO_DAS_SKILLS_DA_EQUIPE, migracao: semearSkillsDaEquipe },
    { versao: VERSAO_DO_PROBLEMA_DA_DEMANDA, migracao: MIGRACAO_DO_PROBLEMA_DA_DEMANDA },
    { versao: VERSAO_DO_ENCERRAMENTO_ANTERIOR, migracao: MIGRACAO_DO_ENCERRAMENTO_ANTERIOR },
    { versao: VERSAO_DOS_COMENTARIOS_DO_PR, migracao: MIGRACAO_DOS_COMENTARIOS_DO_PR },
    { versao: VERSAO_DOS_COMENTARIOS_DA_RODADA, migracao: MIGRACAO_DOS_COMENTARIOS_DA_RODADA },
    { versao: VERSAO_DAS_ACOES_EXTERNAS, migracao: MIGRACAO_DAS_ACOES_EXTERNAS },
    { versao: VERSAO_DOS_TIPOS_DO_PROBLEMA, migracao: MIGRACAO_DOS_TIPOS_DO_PROBLEMA },
  ],
};
