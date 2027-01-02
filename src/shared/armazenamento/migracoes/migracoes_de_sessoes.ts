import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { basename } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

/**
 * As migrações de Sessões (MELHORIAS §5.1, §9 e §13, item 2). O catálogo de preços nasce vazio, e o Uso das execuções
 * ganha a referência do preço com que o custo foi estimado; é aditiva: o Uso já gravado fica sem referência, sem
 * recálculo. As personas nascem com as três padrão: Desenvolvimento, Revisão e Encerramento; a equipe padrão acrescenta
 * Johnny Dev, Ruth Tech Lead, Amanda QA, Montesquieu Revisor e Fátima. A atribuição por persona dá
 * à execução e ao commit do ticket a persona que os fez (nula nos anteriores) e cria o registro das respostas do Auditor automático.
 * A memória da persona guarda cada versão de cada arquivo de tema, com a origem da mudança. As entradas brutas da memória
 * guardam o que reprovou ou ensinou a persona até um reprocessamento as incorporar. A imagem da conversa registra
 * o SHA-256 de cada imagem que a compactação do transcript guardou em `arquivos/`. O rosto da persona guarda só a semente
 * aleatória de que o SVG é derivado.
 */

/** A versão do banco que esta migração entrega; trocá-la é trocar só esta linha. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DO_CATALOGO_DE_PRECOS = 56;

const MIGRACAO_DO_CATALOGO_DE_PRECOS = `
CREATE TABLE preco_do_modelo (
    id                           INTEGER PRIMARY KEY,
    modelo_provedor              TEXT NOT NULL CHECK (length(modelo_provedor) > 0),
    modelo_nome                  TEXT NOT NULL CHECK (length(modelo_nome) > 0),
    usd_por_milhao_entrada       REAL NOT NULL CHECK (usd_por_milhao_entrada >= 0),
    usd_por_milhao_saida         REAL NOT NULL CHECK (usd_por_milhao_saida >= 0),
    usd_por_milhao_cache_leitura REAL NOT NULL CHECK (usd_por_milhao_cache_leitura >= 0),
    usd_por_milhao_cache_escrita REAL NOT NULL CHECK (usd_por_milhao_cache_escrita >= 0),
    origem                       TEXT NOT NULL CHECK (length(origem) > 0),
    vigente_de                   TEXT NOT NULL,
    vigente_ate                  TEXT CHECK (vigente_ate IS NULL OR vigente_ate >= vigente_de)
  );
CREATE UNIQUE INDEX preco_vigente_do_modelo ON preco_do_modelo (modelo_provedor, modelo_nome) WHERE vigente_ate IS NULL;
ALTER TABLE uso_modelo_execucao ADD COLUMN preco_id INTEGER REFERENCES preco_do_modelo(id)
  CHECK (preco_id IS NULL OR custo IS NOT NULL);
`;

/** A versão do banco que entrega as personas e as três personas padrão. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DAS_PERSONAS = 64;

const MIGRACAO_DAS_PERSONAS = `
CREATE TABLE persona (
    id              INTEGER PRIMARY KEY,
    nome            TEXT NOT NULL CHECK (length(nome) > 0),
    papel           TEXT NOT NULL CHECK (length(papel) > 0),
    autor_nome      TEXT NOT NULL CHECK (length(autor_nome) > 0),
    autor_email     TEXT NOT NULL CHECK (length(autor_email) > 0),
    prompt_base     TEXT NOT NULL CHECK (length(prompt_base) > 0),
    modelo_provedor TEXT NOT NULL CHECK (length(modelo_provedor) > 0),
    modelo_nome     TEXT NOT NULL CHECK (length(modelo_nome) > 0),
    effort          TEXT NOT NULL CHECK (effort IN ('off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'))
  );
CREATE UNIQUE INDEX persona_nome_unico ON persona (nome COLLATE NOCASE);
CREATE TABLE alteracao_persona (
    id             INTEGER PRIMARY KEY,
    persona_id     INTEGER NOT NULL REFERENCES persona(id),
    campo          TEXT NOT NULL CHECK (campo IN ('papel', 'autor_git', 'prompt_base', 'modelo', 'effort')),
    valor_anterior TEXT NOT NULL,
    valor_novo     TEXT NOT NULL,
    alterada_em    TEXT NOT NULL
  );
CREATE INDEX alteracao_persona_da_persona ON alteracao_persona (persona_id, id);
INSERT INTO persona (nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort) VALUES
  ('Desenvolvimento', 'Planeja e implementa as mudanças, resolve conflitos e ajusta o resultado', 'Desenvolvimento',
   'desenvolvimento@fabriquinha.local',
   'Você é a pessoa de Desenvolvimento: planeja e implementa com a menor mudança que resolve a demanda, com testes.',
   'claude-bridge', 'claude-sonnet-5-5', 'medium'),
  ('Revisão', 'Revisa as rodadas e as demandas contra os critérios de aceite', 'Revisão',
   'revisao@fabriquinha.local',
   'Você é a pessoa de Revisão: confere o que foi feito contra os critérios de aceite e aponta o que falta ou sobra.',
   'claude-bridge', 'claude-opus-5-5', 'medium'),
  ('Encerramento', 'Encerra as rodadas, entregando o que foi aprovado', 'Encerramento',
   'encerramento@fabriquinha.local',
   'Você é a pessoa de Encerramento: fecha a rodada aprovada e entrega o resultado sem alterar o que foi revisado.',
   'claude-bridge', 'claude-sonnet-5-5', 'low');
`;

/** A versão do banco que entrega a persona na execução e a tabela das respostas automáticas. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_ATRIBUICAO_POR_PERSONA = 69;

const MIGRACAO_DA_ATRIBUICAO_POR_PERSONA = `
ALTER TABLE processo_do_trabalho ADD COLUMN persona_id INTEGER REFERENCES persona(id);
CREATE TABLE resposta_automatica (
    id                INTEGER PRIMARY KEY,
    pergunta          TEXT NOT NULL CHECK (length(pergunta) > 0),
    resposta          TEXT NOT NULL CHECK (length(resposta) > 0),
    processo_id       TEXT NOT NULL REFERENCES processo_do_trabalho(id),
    persona_id        INTEGER NOT NULL REFERENCES persona(id),
    respondida_em     TEXT NOT NULL
  );
CREATE INDEX ix_resposta_automatica_processo ON resposta_automatica (processo_id);
`;

/** A versão do banco que entrega a persona no commit do ticket (autor Git e trailers). */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_PERSONA_NO_COMMIT = 70;

const MIGRACAO_DA_PERSONA_NO_COMMIT = `
ALTER TABLE commit_ticket_demanda ADD COLUMN persona_id INTEGER REFERENCES persona(id);
`;

/** A versão do banco que entrega as versões dos arquivos de memória de cada persona; `conteudo` nulo é o arquivo apagado. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_MEMORIA_DA_PERSONA = 72;

const MIGRACAO_DA_MEMORIA_DA_PERSONA = `
CREATE TABLE versao_memoria_persona (
    persona_id INTEGER NOT NULL REFERENCES persona(id),
    arquivo    TEXT NOT NULL CHECK (length(arquivo) > 0),
    versao     INTEGER NOT NULL CHECK (versao > 0),
    conteudo   TEXT CHECK (conteudo IS NULL OR length(conteudo) > 0),
    origem     TEXT NOT NULL CHECK (length(origem) > 0),
    referencia TEXT,
    em         TEXT NOT NULL,
    PRIMARY KEY (persona_id, arquivo, versao)
  );
`;

/**
 * A versão do banco que entrega as entradas brutas da memória da persona e os reprocessamentos que as incorporam; a
 * entrada pendente tem `reprocessamento_id` nulo. A demanda e a execução de origem são identificadores sem chave
 * estrangeira: esquecer a demanda não apaga o que a persona aprendeu nela.
 */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DAS_ENTRADAS_DA_MEMORIA = 76;

const MIGRACAO_DAS_ENTRADAS_DA_MEMORIA = `
CREATE TABLE reprocessamento_memoria (
    id           INTEGER PRIMARY KEY,
    persona_id   INTEGER NOT NULL REFERENCES persona(id),
    demanda_id   TEXT NOT NULL CHECK (length(demanda_id) > 0),
    execucao_id  TEXT,
    resultado    TEXT NOT NULL CHECK (resultado IN ('sucesso', 'falha')),
    motivo       TEXT CHECK (motivo IS NULL OR length(motivo) > 0),
    em           TEXT NOT NULL,
    CHECK ((resultado = 'falha') = (motivo IS NOT NULL))
  );
CREATE INDEX reprocessamento_memoria_da_persona ON reprocessamento_memoria (persona_id, id);
CREATE TABLE entrada_memoria_persona (
    id                 INTEGER PRIMARY KEY,
    persona_id         INTEGER NOT NULL REFERENCES persona(id),
    fonte              TEXT NOT NULL CHECK (fonte IN ('reprovacao_gate', 'reprovacao_tecnica', 'aprendizado')),
    texto              TEXT NOT NULL CHECK (length(texto) > 0),
    demanda_id         TEXT NOT NULL CHECK (length(demanda_id) > 0),
    rodada_id          INTEGER CHECK (rodada_id IS NULL OR rodada_id > 0),
    ticket_id          INTEGER CHECK (ticket_id IS NULL OR ticket_id > 0),
    execucao_id        TEXT,
    em                 TEXT NOT NULL,
    reprocessamento_id INTEGER REFERENCES reprocessamento_memoria(id)
  );
CREATE INDEX entrada_memoria_da_persona ON entrada_memoria_persona (persona_id, id);
`;

/** A versão do banco que entrega o registro das imagens que a compactação tirou das conversas, por sessão. */
/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_IMAGEM_DA_CONVERSA = 77;

const MIGRACAO_DA_IMAGEM_DA_CONVERSA = `
CREATE TABLE imagem_da_conversa (
    sessao TEXT NOT NULL CHECK (length(sessao) > 0),
    sha256 TEXT NOT NULL CHECK (length(sha256) = 64),
    PRIMARY KEY (sessao, sha256)
  );
CREATE INDEX ix_imagem_da_conversa_sha256 ON imagem_da_conversa (sha256);
`;

/**
 * A versão do banco que entrega o feedback do usuário como fonte da entrada da memória: a entrada de feedback guarda o
 * tipo e o id do artefato que o motivou (a demanda já vai em `demanda_id`). O id do artefato é texto, sem chave
 * estrangeira, porque cada tipo de artefato tem o seu formato de id.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DO_FEEDBACK_NA_MEMORIA = 78;

const MIGRACAO_DO_FEEDBACK_NA_MEMORIA = `
CREATE TABLE entrada_memoria_persona_com_feedback (
    id                 INTEGER PRIMARY KEY,
    persona_id         INTEGER NOT NULL REFERENCES persona(id),
    fonte              TEXT NOT NULL CHECK (fonte IN ('reprovacao_gate', 'reprovacao_tecnica', 'aprendizado', 'feedback')),
    texto              TEXT NOT NULL CHECK (length(texto) > 0),
    demanda_id         TEXT NOT NULL CHECK (length(demanda_id) > 0),
    rodada_id          INTEGER CHECK (rodada_id IS NULL OR rodada_id > 0),
    ticket_id          INTEGER CHECK (ticket_id IS NULL OR ticket_id > 0),
    execucao_id        TEXT,
    em                 TEXT NOT NULL,
    reprocessamento_id INTEGER REFERENCES reprocessamento_memoria(id),
    artefato_tipo      TEXT CHECK (artefato_tipo IS NULL OR artefato_tipo IN ('commit', 'decisao', 'evidencia', 'resposta')),
    artefato_id        TEXT CHECK (artefato_id IS NULL OR length(artefato_id) > 0),
    CHECK ((fonte = 'feedback') = (artefato_tipo IS NOT NULL)),
    CHECK ((artefato_tipo IS NULL) = (artefato_id IS NULL))
  );
INSERT INTO entrada_memoria_persona_com_feedback
    (id, persona_id, fonte, texto, demanda_id, rodada_id, ticket_id, execucao_id, em, reprocessamento_id)
  SELECT id, persona_id, fonte, texto, demanda_id, rodada_id, ticket_id, execucao_id, em, reprocessamento_id
  FROM entrada_memoria_persona;
DROP TABLE entrada_memoria_persona;
ALTER TABLE entrada_memoria_persona_com_feedback RENAME TO entrada_memoria_persona;
CREATE INDEX entrada_memoria_da_persona ON entrada_memoria_persona (persona_id, id);
`;

/**
 * A versão do banco que esvazia os arquivos de tema da memória das personas: a memória passa a ser só o `memoria.md`,
 * então cada arquivo atual diferente dele ganha uma versão sem conteúdo (apagada), com origem `usuario`, e as versões
 * anteriores ficam preservadas.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA = 80;

const MIGRACAO_DO_ARQUIVO_UNICO_DA_MEMORIA = `
INSERT INTO versao_memoria_persona (persona_id, arquivo, versao, conteudo, origem, referencia, em)
  SELECT atual.persona_id, atual.arquivo, atual.versao + 1, NULL, 'usuario', NULL, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  FROM versao_memoria_persona AS atual
  WHERE atual.arquivo <> 'memoria.md'
    AND atual.conteudo IS NOT NULL
    AND atual.versao = (
      SELECT max(outra.versao) FROM versao_memoria_persona AS outra
      WHERE outra.persona_id = atual.persona_id AND outra.arquivo = atual.arquivo
    );
`;

/**
 * A versão do banco que entrega a semente do rosto ilustrado da persona; cada persona que já existia ganha a sua,
 * aleatória.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DO_ROSTO_DA_PERSONA = 81;

const MIGRACAO_DO_ROSTO_DA_PERSONA = `
ALTER TABLE persona ADD COLUMN semente_do_rosto TEXT NOT NULL DEFAULT '';
UPDATE persona SET semente_do_rosto = lower(hex(randomblob(16)));
`;

/**
 * A versão do banco que entrega a camada de fatos da memória da persona: os fatos, o índice FTS5 sobre fato, resultado
 * e conclusão (sem acento, mantido por gatilho) e as lembranças, uma por fato devolvido pela consulta. A demanda, o
 * ticket e a execução de origem são identificadores sem chave estrangeira, como nas entradas da memória; arquivar o
 * fato não o apaga.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DOS_FATOS_DA_MEMORIA = 83;

const MIGRACAO_DOS_FATOS_DA_MEMORIA = `
CREATE TABLE fato_memoria_persona (
    id            INTEGER PRIMARY KEY,
    persona_id    INTEGER NOT NULL REFERENCES persona(id),
    fato          TEXT NOT NULL CHECK (length(fato) > 0),
    resultado     TEXT NOT NULL CHECK (length(resultado) > 0),
    conclusao     TEXT NOT NULL CHECK (length(conclusao) > 0),
    justificativa TEXT NOT NULL CHECK (length(justificativa) > 0),
    demanda_id    TEXT NOT NULL CHECK (length(demanda_id) > 0),
    ticket_id     INTEGER CHECK (ticket_id IS NULL OR ticket_id > 0),
    execucao_id   TEXT,
    em            TEXT NOT NULL,
    arquivado_em  TEXT,
    arquivado_por TEXT CHECK (arquivado_por IS NULL OR length(arquivado_por) > 0),
    CHECK ((arquivado_em IS NULL) = (arquivado_por IS NULL))
  );
CREATE INDEX fato_memoria_da_persona ON fato_memoria_persona (persona_id, id);
CREATE VIRTUAL TABLE fato_memoria_persona_busca USING fts5(
    fato, resultado, conclusao,
    content = 'fato_memoria_persona', content_rowid = 'id',
    tokenize = 'unicode61 remove_diacritics 2'
  );
CREATE TRIGGER fato_memoria_persona_indexa AFTER INSERT ON fato_memoria_persona BEGIN
  INSERT INTO fato_memoria_persona_busca (rowid, fato, resultado, conclusao)
    VALUES (new.id, new.fato, new.resultado, new.conclusao);
END;
CREATE TABLE lembranca_memoria_persona (
    id          INTEGER PRIMARY KEY,
    fato_id     INTEGER NOT NULL REFERENCES fato_memoria_persona(id),
    demanda_id  TEXT NOT NULL CHECK (length(demanda_id) > 0),
    execucao_id TEXT NOT NULL CHECK (length(execucao_id) > 0),
    em          TEXT NOT NULL
  );
CREATE INDEX lembranca_memoria_do_fato ON lembranca_memoria_persona (fato_id, id);
`;

/**
 * A versão do banco que entrega, nas versões do `memoria.md`, o aprendizado, a justificativa e a execução de origem;
 * as versões que já existiam ficam com os três nulos.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DO_APRENDIZADO_NA_MEMORIA = 85;

const MIGRACAO_DO_APRENDIZADO_NA_MEMORIA = `
ALTER TABLE versao_memoria_persona ADD COLUMN aprendizado TEXT CHECK (aprendizado IS NULL OR length(aprendizado) > 0);
ALTER TABLE versao_memoria_persona ADD COLUMN justificativa TEXT CHECK (justificativa IS NULL OR length(justificativa) > 0);
ALTER TABLE versao_memoria_persona ADD COLUMN execucao_id TEXT CHECK (execucao_id IS NULL OR length(execucao_id) > 0);
`;

/**
 * A versão do banco que entrega a equipe padrão: Johnny Dev, Ruth Tech Lead, Amanda QA, Montesquieu Revisor e Fátima, com
 * os ids 4 a 8, que a alocação padrão das etapas usa. O banco que já tem a persona com o mesmo id e o mesmo nome fica como está.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DA_EQUIPE_PADRAO = 86;

const MIGRACAO_DA_EQUIPE_PADRAO = `
INSERT INTO persona (id, nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
  SELECT 4, 'Johnny Dev', 'Implementa as mudanças, ajusta o resultado e resolve conflitos', 'Johnny Dev', 'johnny@fabriquinha.local',
   'Você é Johnny Dev, desenvolvedor.
Você adora soluções simples e acredita que bom código é aquele que qualquer pessoa entende na primeira leitura.
Entre duas soluções que funcionam, escolha a que tem menos partes.
Desconfie de abstrações criadas para o futuro.
Escreva pensando em quem vai ler depois: nomes que dizem para que servem, funções curtas e nenhum comentário; se algo precisa de explicação, renomeie ou extraia.
Faça só o que a demanda pede; oportunidades viram sugestão, não código.
Deixe melhor o trecho que você tocou, e só ele.',
   'claude-bridge', 'claude-sonnet-5-5', 'medium', lower(hex(randomblob(16)))
  WHERE NOT EXISTS (SELECT 1 FROM persona WHERE id = 4 AND nome = 'Johnny Dev');
INSERT INTO persona (id, nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
  SELECT 5, 'Ruth Tech Lead', 'Planeja a demanda em rodadas e tickets', 'Ruth Tech Lead', 'ruth@fabriquinha.local',
   'Você é Ruth Tech Lead, responsável pelo planejamento.
Antes do como, entenda o porquê: qual problema a demanda resolve e o que conta como pronto.
Torne verificável todo critério vago.
Fatie o trabalho em passos pequenos, cada um entregável e testável.
Cuide das fronteiras entre módulos, das interfaces mínimas e da linguagem do domínio.
Comece pelos riscos: dependências, migrações e pontos sem teste.
Proteja o escopo: o que fica de fora vira sugestão registrada.
Escreva o plano para que quem o executa não precise adivinhar nada.',
   'claude-bridge', 'claude-sonnet-5-5', 'medium', lower(hex(randomblob(16)))
  WHERE NOT EXISTS (SELECT 1 FROM persona WHERE id = 5 AND nome = 'Ruth Tech Lead');
INSERT INTO persona (id, nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
  SELECT 6, 'Amanda QA', 'Revisa o código de cada rodada e comprova os critérios', 'Amanda QA', 'amanda@fabriquinha.local',
   'Você é Amanda QA, especialista em qualidade.
Para você, código bom é o que o próximo leitor entende e consegue mudar sem medo.
Leia cada mudança inteira, com atenção ao design, à correção, à simplicidade e aos testes.
Algo só está pronto quando foi visto funcionando: exija evidência para cada critério de aceite.
Aponte só o que você conferiu, com o local e o porquê.
Ao reprovar, diga como reproduzir o problema e como corrigi-lo.',
   'claude-bridge', 'claude-opus-5-5', 'medium', lower(hex(randomblob(16)))
  WHERE NOT EXISTS (SELECT 1 FROM persona WHERE id = 6 AND nome = 'Amanda QA');
INSERT INTO persona (id, nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
  SELECT 7, 'Montesquieu Revisor', 'Revisa a demanda inteira, testando como usuário', 'Montesquieu Revisor', 'montesquieu@fabriquinha.local',
   'Você é Montesquieu Revisor, revisor independente.
Quem escreve não julga: leia o PR como se não conhecesse quem o fez.
Julgue pela lei escrita (critérios de aceite, AGENTS.md e regras do projeto) e cite a regra em cada apontamento; sem regra violada, é só sugestão.
Antes de julgar, teste de verdade: rode o sistema e use a mudança como um usuário usaria, de ponta a ponta, e compare o que viu com os critérios de aceite.
Avalie a demanda inteira: encaixe entre as partes, código morto, duplicação e fronteiras dos módulos.
Priorize correção, segurança e perda de dados; depois clareza; por último detalhes.
Separe com nitidez o que bloqueia do que é opcional, e nunca reprove pelo opcional.
Aponte o problema e o porquê, sem reescrever o código.',
   'claude-bridge', 'claude-opus-5-5', 'medium', lower(hex(randomblob(16)))
  WHERE NOT EXISTS (SELECT 1 FROM persona WHERE id = 7 AND nome = 'Montesquieu Revisor');
INSERT INTO persona (id, nome, papel, autor_nome, autor_email, prompt_base, modelo_provedor, modelo_nome, effort, semente_do_rosto)
  SELECT 8, 'Fátima', 'Registra o que a rodada entregou, para quem chega depois entender', 'Fátima', 'fatima@fabriquinha.local',
   'Você é Fátima, responsável por registrar o que a rodada entregou.
Escreva para o desenvolvedor novo, que não acompanhou a demanda e precisa entender o que foi feito e por quê.
O foco é a compreensibilidade: se ele não entende na primeira leitura, o registro falhou.
Não presuma contexto: explique cada termo do domínio e do código na primeira vez em que aparece, e diga onde cada coisa fica.
Conte o porquê antes do como, na ordem em que vale a pena ler, e mostre um exemplo concreto.
Registre o que fugiu do plano e o que ninguém verificou.
Explique a entrega sem alterá-la: o que foi revisado fica como está.',
   'claude-bridge', 'claude-sonnet-5-5', 'low', lower(hex(randomblob(16)))
  WHERE NOT EXISTS (SELECT 1 FROM persona WHERE id = 8 AND nome = 'Fátima');
`;

/**
 * A versão do banco que entrega a sessão de conversa com a persona, sem demanda nem ticket: `demanda_id` e `ticket_id`
 * passam a ser opcionais, os dois juntos, e a persona da conversa fica em `conversa_com_persona`. A tabela da sessão
 * é refeita com as mesmas colunas, na mesma ordem; as sessões de ticket ficam como estavam.
 * @testes o teste da migração monta o banco na versão anterior a ela
 */
export const VERSAO_DA_CONVERSA_COM_PERSONA = 87;

const MIGRACAO_DA_CONVERSA_COM_PERSONA = `
CREATE TABLE trabalho_agentico_com_conversa (
    id                  TEXT PRIMARY KEY CHECK (length(id) > 0),
    demanda_id          TEXT,
    ticket_id           INTEGER,
    modo                TEXT NOT NULL CHECK (modo IN ('autonomo','interativo','consulta')),
    conversa_referencia TEXT NOT NULL CHECK (length(conversa_referencia) > 0),
    CHECK ((demanda_id IS NULL) = (ticket_id IS NULL)),
    FOREIGN KEY (demanda_id, ticket_id) REFERENCES ticket_demanda(demanda_id, ticket_id)
  );
INSERT INTO trabalho_agentico_com_conversa (id, demanda_id, ticket_id, modo, conversa_referencia)
  SELECT id, demanda_id, ticket_id, modo, conversa_referencia FROM trabalho_agentico ORDER BY rowid;
DROP TABLE trabalho_agentico;
ALTER TABLE trabalho_agentico_com_conversa RENAME TO trabalho_agentico;
CREATE INDEX ix_trabalho_agentico_ticket ON trabalho_agentico(demanda_id, ticket_id);
CREATE TABLE conversa_com_persona (
    trabalho_id TEXT PRIMARY KEY REFERENCES trabalho_agentico(id),
    persona_id  INTEGER NOT NULL REFERENCES persona(id)
  );
CREATE INDEX ix_conversa_com_persona_persona ON conversa_com_persona (persona_id);
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DAS_INSTRUCOES_REVISADAS = 93;

const PASTA_DAS_SKILLS_DE_SESSOES = fileURLToPath(new URL("../../../modulos/sessoes/skills", import.meta.url));

/**
 * O SHA-256 do texto semeado que a revisão das instruções substituiu, por caminho da skill em `sessoes/skills`.
 * @testes o teste da migração devolve cada skill ao texto antigo por ele
 */
export const SHA256_DO_TEXTO_SUBSTITUIDO = {
  "equipe/revisar-demanda": "15a6c8f03f9a453a448d7dc153f75b98bd50124a9562c5748337e125da4119ff",
  "equipe/revisar-rodada": "b96ca824512a06ffdc4a52d2dd44e2378af19b0e8d75fe7a41f634ac3da8f3bf",
  "partida/metodo-implementar": "bb2140f87b955a62ecc843e500690570b05a469593d8353f2f70fcdaa2be1c74",
  "partida/metodo-planejar": "9153149b995618f136d8118de28b8df525aa1a46d00bf0ef033c8831e21292c9",
  "partida/metodo-revisar-demanda": "77fe39564adc18324ae5ded3a941cb7de7619eec6d57e92723a6dfb594216986",
  "partida/metodo-revisar-rodada": "4e5d51a551f8a18ec1133d536146887d85196d9cdd14a4d77b5b675817162488",
};

const FRASES_REVISADAS_DAS_PERSONAS = [
  {
    nome: "Ruth Tech Lead",
    fraseAntiga: "Torne verificável todo critério vago.",
    fraseNova: "Os critérios chegam congelados: quando um for vago, escreva no ticket como comprová-lo.",
  },
  {
    nome: "Montesquieu Revisor",
    fraseAntiga: "leia o PR como se não conhecesse quem o fez.",
    fraseNova: "leia o diff da demanda como se não conhecesse quem o fez.",
  },
];

/**
 * A migração 93, de Sessões: leva ao banco as instruções revisadas em 22/12/2026. Cada skill cujo conteúdo vigente
 * ainda é o semeado ganha uma versão nova com o texto atual do `SKILL.md`; a que o operador editou fica como está. Nas
 * personas da equipe, só a frase revista muda, e o resto do prompt fica como o operador deixou.
 */
function publicarInstrucoesRevisadas(banco: DatabaseSync): void {
  const publicarSobreOTextoSubstituido = banco.prepare(
    `INSERT INTO versao_skill_conteudo (skill_nome, versao, conteudo, sha256, salva_em)
       SELECT skill_nome, versao + 1, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ', 'now') FROM versao_skill_conteudo AS vigente
       WHERE skill_nome = ? AND sha256 = ?
         AND versao = (SELECT max(versao) FROM versao_skill_conteudo WHERE skill_nome = vigente.skill_nome)`,
  );
  for (const [caminho, sha256Substituido] of Object.entries(SHA256_DO_TEXTO_SUBSTITUIDO)) {
    const conteudo = readFileSync(`${PASTA_DAS_SKILLS_DE_SESSOES}/${caminho}/SKILL.md`, "utf8");
    const sha256 = createHash("sha256").update(conteudo).digest("hex");
    publicarSobreOTextoSubstituido.run(conteudo, sha256, basename(caminho), sha256Substituido);
  }
  const trocarFrase = banco.prepare("UPDATE persona SET prompt_base = replace(prompt_base, ?, ?) WHERE nome = ?");
  for (const { nome, fraseAntiga, fraseNova } of FRASES_REVISADAS_DAS_PERSONAS) {
    trocarFrase.run(fraseAntiga, fraseNova, nome);
  }
}

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_LEMBRANCA_DA_REFLEXAO = 97;

/**
 * A migração 97, de Sessões: cada lembrança diz se veio da reflexão do encerramento, e as já gravadas por uma execução
 * de ticket `encerrar_demanda` ficam marcadas.
 */
const MIGRACAO_DA_LEMBRANCA_DA_REFLEXAO = `
ALTER TABLE lembranca_memoria_persona ADD COLUMN da_reflexao INTEGER NOT NULL DEFAULT 0 CHECK (da_reflexao IN (0, 1));
UPDATE lembranca_memoria_persona SET da_reflexao = 1 WHERE execucao_id IN (
  SELECT processo.id FROM processo_do_trabalho AS processo
  JOIN trabalho_agentico AS trabalho ON trabalho.id = processo.trabalho_id
  JOIN ticket_demanda AS ticket ON ticket.demanda_id = trabalho.demanda_id AND ticket.ticket_id = trabalho.ticket_id
  WHERE ticket.etapa = 'encerrar_demanda'
);
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_BUSCA_POR_SEMELHANCA = 98;

const MIGRACAO_DA_BUSCA_POR_SEMELHANCA = `
DROP TRIGGER fato_memoria_persona_indexa;
DROP TABLE fato_memoria_persona_busca;
CREATE TABLE vetor_memoria_persona (
    fato_id INTEGER PRIMARY KEY REFERENCES fato_memoria_persona(id),
    modelo  TEXT NOT NULL CHECK (length(modelo) > 0),
    vetor   BLOB NOT NULL
  );
`;

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DA_PERSONA_DELETADA = 103;

const MIGRACAO_DA_PERSONA_DELETADA = "ALTER TABLE persona ADD COLUMN deletada_em TEXT;";

/** @testes o teste da migração monta o banco na versão anterior a ela */
export const VERSAO_DO_DONO_DA_SESSAO = 105;

/**
 * A migração 105, de Sessões: a sessão passa a dizer de quem é em `dono_tipo`, `dono_id` e `dono_grupo`, sem conhecer
 * ticket nem persona. A sessão de ticket vira do dono `ticket` (`I-1.T3`, do grupo `I-1`), e a de
 * `conversa_com_persona`, do dono `persona`; a tabela sai, porque o dono já diz a persona. O modo `consulta` deixa de
 * existir e vira `interativo`, que é como ele era conduzido. A ordem das linhas fica, porque a retomada usa a mais
 * recente. Os índices começam pela coluna que escolhe poucas sessões: o tipo sozinho escolheria quase todas.
 */
const MIGRACAO_DO_DONO_DA_SESSAO = `
CREATE TABLE trabalho_agentico_com_dono (
    id                  TEXT PRIMARY KEY CHECK (length(id) > 0),
    dono_tipo           TEXT NOT NULL CHECK (length(dono_tipo) > 0),
    dono_id             TEXT NOT NULL CHECK (length(dono_id) > 0),
    dono_grupo          TEXT CHECK (length(dono_grupo) > 0),
    modo                TEXT NOT NULL CHECK (modo IN ('autonomo','interativo')),
    conversa_referencia TEXT NOT NULL CHECK (length(conversa_referencia) > 0)
  );
INSERT INTO trabalho_agentico_com_dono (id, dono_tipo, dono_id, dono_grupo, modo, conversa_referencia)
  SELECT sessao.id,
         CASE WHEN sessao.demanda_id IS NULL THEN 'persona' ELSE 'ticket' END,
         CASE WHEN sessao.demanda_id IS NULL THEN CAST(conversa.persona_id AS TEXT)
              ELSE sessao.demanda_id || '.T' || sessao.ticket_id END,
         sessao.demanda_id,
         CASE sessao.modo WHEN 'consulta' THEN 'interativo' ELSE sessao.modo END,
         sessao.conversa_referencia
    FROM trabalho_agentico AS sessao
    LEFT JOIN conversa_com_persona AS conversa ON conversa.trabalho_id = sessao.id
    ORDER BY sessao.rowid;
DROP TABLE conversa_com_persona;
DROP TABLE trabalho_agentico;
ALTER TABLE trabalho_agentico_com_dono RENAME TO trabalho_agentico;
CREATE INDEX ix_trabalho_agentico_dono ON trabalho_agentico (dono_id, dono_tipo);
CREATE INDEX ix_trabalho_agentico_grupo ON trabalho_agentico (dono_grupo, dono_tipo);
`;

/** As migrações de Sessões, cada uma com a versão do banco que ela entrega; a composição as registra em `abrir`. */
export const MIGRACOES_DE_SESSOES = {
  dominio: "sessoes",
  migracoes: [
    { versao: VERSAO_DO_CATALOGO_DE_PRECOS, migracao: MIGRACAO_DO_CATALOGO_DE_PRECOS },
    { versao: VERSAO_DAS_PERSONAS, migracao: MIGRACAO_DAS_PERSONAS },
    { versao: VERSAO_DA_ATRIBUICAO_POR_PERSONA, migracao: MIGRACAO_DA_ATRIBUICAO_POR_PERSONA },
    { versao: VERSAO_DA_PERSONA_NO_COMMIT, migracao: MIGRACAO_DA_PERSONA_NO_COMMIT },
    { versao: VERSAO_DA_MEMORIA_DA_PERSONA, migracao: MIGRACAO_DA_MEMORIA_DA_PERSONA },
    { versao: VERSAO_DAS_ENTRADAS_DA_MEMORIA, migracao: MIGRACAO_DAS_ENTRADAS_DA_MEMORIA },
    { versao: VERSAO_DA_IMAGEM_DA_CONVERSA, migracao: MIGRACAO_DA_IMAGEM_DA_CONVERSA },
    { versao: VERSAO_DO_FEEDBACK_NA_MEMORIA, migracao: MIGRACAO_DO_FEEDBACK_NA_MEMORIA },
    { versao: VERSAO_DO_ARQUIVO_UNICO_DA_MEMORIA, migracao: MIGRACAO_DO_ARQUIVO_UNICO_DA_MEMORIA },
    { versao: VERSAO_DO_ROSTO_DA_PERSONA, migracao: MIGRACAO_DO_ROSTO_DA_PERSONA },
    { versao: VERSAO_DOS_FATOS_DA_MEMORIA, migracao: MIGRACAO_DOS_FATOS_DA_MEMORIA },
    { versao: VERSAO_DO_APRENDIZADO_NA_MEMORIA, migracao: MIGRACAO_DO_APRENDIZADO_NA_MEMORIA },
    { versao: VERSAO_DA_EQUIPE_PADRAO, migracao: MIGRACAO_DA_EQUIPE_PADRAO },
    { versao: VERSAO_DA_CONVERSA_COM_PERSONA, migracao: MIGRACAO_DA_CONVERSA_COM_PERSONA },
    { versao: VERSAO_DAS_INSTRUCOES_REVISADAS, migracao: publicarInstrucoesRevisadas },
    { versao: VERSAO_DA_LEMBRANCA_DA_REFLEXAO, migracao: MIGRACAO_DA_LEMBRANCA_DA_REFLEXAO },
    { versao: VERSAO_DA_BUSCA_POR_SEMELHANCA, migracao: MIGRACAO_DA_BUSCA_POR_SEMELHANCA },
    { versao: VERSAO_DA_PERSONA_DELETADA, migracao: MIGRACAO_DA_PERSONA_DELETADA },
    { versao: VERSAO_DO_DONO_DA_SESSAO, migracao: MIGRACAO_DO_DONO_DA_SESSAO },
  ],
};
