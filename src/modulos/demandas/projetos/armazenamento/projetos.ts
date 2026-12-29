/**
 * Leitura e gravação do projeto (F2 §4 e §6): a única que toca as linhas de `projeto` e das tabelas da sua configuração,
 * com a alocação das personas por Etapa. As recusas de negócio e o disco são do cadastro (aplicacao/cadastro.ts); as
 * conferências externas (F5 §2) rodam antes.
 */
import type { DatabaseSync, SQLInputValue } from "node:sqlite";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { lerEmSnapshot } from "../../../../shared/armazenamento/snapshot.ts";
import { encontrado, ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { Projeto } from "../nucleo/projeto.ts";

type Linha = Record<string, unknown>;

const listar = (banco: DatabaseSync, sql: string, nome: string): Linha[] => banco.prepare(sql).all(nome);

/** Remove os `null` das linhas: opcional ausente no schema é chave ausente, não `null`. */
const semNulos = (l: Linha): Linha => Object.fromEntries(Object.entries(l).filter(([, v]) => v !== null));

const COLUNAS_DO_PROJETO =
  "nome, raiz_git, branch_base, hospedagem, chave_sonarqube, harness, arquivos_de_dependencias, persona_auditor_automatico, effort_auditor_automatico, modelo_provedor_auditor_automatico, modelo_nome_auditor_automatico";

const modeloDasColunas = (provedor: unknown, nome: unknown) =>
  provedor === undefined ? undefined : { provedor, nome };

/** Monta o projeto da `linha` com as tabelas da sua configuração; quem chama garante o snapshot. */
function montarProjeto(banco: DatabaseSync, linha: Linha): Projeto {
  const nome = String(linha.nome);
  const { arquivos_de_dependencias, modelo_provedor_auditor_automatico, modelo_nome_auditor_automatico, ...colunas } =
    semNulos(linha);
  const modeloDoAuditor = modeloDasColunas(modelo_provedor_auditor_automatico, modelo_nome_auditor_automatico);
  return Projeto.parse({
    ...colunas,
    ...(modeloDoAuditor && { modelo_auditor_automatico: modeloDoAuditor }),
    ...(typeof arquivos_de_dependencias === "string" && {
      arquivos_de_dependencias: JSON.parse(arquivos_de_dependencias) as unknown,
    }),
    etapas: listar(
      banco,
      "SELECT etapa, persona_id, effort, modelo_provedor, modelo_nome FROM configuracao_etapa_projeto WHERE projeto = ? ORDER BY etapa",
      nome,
    )
      .map(semNulos)
      .map(({ modelo_provedor, modelo_nome, ...etapa }) => {
        const modelo = modeloDasColunas(modelo_provedor, modelo_nome);
        return { ...etapa, ...(modelo && { modelo }) };
      }),
    verificacoes: {
      preparacao: listar(
        banco,
        "SELECT comando FROM comando_preparacao_projeto WHERE projeto = ? ORDER BY ordem",
        nome,
      ).map((l) => l.comando),
      instalacao: listar(
        banco,
        "SELECT comando FROM comando_instalacao_projeto WHERE projeto = ? ORDER BY ordem",
        nome,
      ).map((l) => l.comando),
      fitness: listar(
        banco,
        "SELECT nome, comando, descricao FROM fitness_function_projeto WHERE projeto = ? ORDER BY nome",
        nome,
      ),
      linguagens: listar(
        banco,
        "SELECT caminho, linguagem, comando_teste FROM linguagem_projeto WHERE projeto = ? ORDER BY caminho",
        nome,
      ),
      e2e: listar(
        banco,
        "SELECT caminho_linguagem, comando_build, comando_execucao, codigo_falha FROM configuracao_e2e WHERE projeto = ? ORDER BY caminho_linguagem",
        nome,
      ),
      globs: listar(
        banco,
        "SELECT caminho_linguagem, glob FROM glob_e2e WHERE projeto = ? ORDER BY caminho_linguagem, glob",
        nome,
      ),
    },
  });
}

/** O projeto, ou `undefined` se não existe; lido num snapshot só. */
export function buscarProjeto(banco: DatabaseSync, nome: string): Projeto | undefined {
  return lerEmSnapshot(banco, () => {
    const linha = banco.prepare(`SELECT ${COLUNAS_DO_PROJETO} FROM projeto WHERE nome = ?`).get(nome);
    return linha && montarProjeto(banco, linha);
  });
}

/** O projeto, ou ErroDeInexistente com a `orientacao`: a única checagem de "o projeto existe". */
export const projetoExistente = (
  banco: DatabaseSync,
  nome: string,
  orientacao = "confira o nome do projeto",
): Projeto => encontrado(buscarProjeto(banco, nome), `o projeto ${nome} não existe`, orientacao);

/** Todos os projetos, em ordem de nome. */
export function listarProjetos(banco: DatabaseSync): Projeto[] {
  return lerEmSnapshot(banco, () =>
    banco
      .prepare(`SELECT ${COLUNAS_DO_PROJETO} FROM projeto ORDER BY nome`)
      .all()
      .map((linha) => montarProjeto(banco, linha)),
  );
}

const nomeDaEtapa = (etapa: string): string => etapa.charAt(0).toUpperCase() + etapa.slice(1).replaceAll("_", " ");

const lugaresDaPersona = (projeto: Projeto, personaId: number): string[] => [
  ...projeto.etapas.filter((alocada) => alocada.persona_id === personaId).map(({ etapa }) => nomeDaEtapa(etapa)),
  ...(projeto.persona_auditor_automatico === personaId ? ["Auditor automático"] : []),
];

export interface AlocacaoNoProjeto {
  projeto: string;
  lugares: string[];
}

/** Os projetos em que a persona atua, contando a padrão das etapas sem linha gravada e a do Auditor automático. */
export const alocacoesDaPersona = (banco: DatabaseSync, personaId: number): AlocacaoNoProjeto[] =>
  listarProjetos(banco)
    .map((projeto) => ({ projeto: projeto.nome, lugares: lugaresDaPersona(projeto, personaId) }))
    .filter(({ lugares }) => lugares.length > 0);

/** Troca só o id da persona em todos os projetos em que ela atua; sem substituta, recusa se houver alocação. */
export function substituirPersona(banco: DatabaseSync, personaId: number, substitutaId: number | undefined): void {
  escrever(banco, () => {
    const alocacoes = alocacoesDaPersona(banco, personaId);
    if (alocacoes.length === 0) return;
    if (substitutaId === undefined) {
      const onde = alocacoes.map(({ projeto, lugares }) => `projeto ${projeto} (${lugares.join(", ")})`).join("; ");
      throw new ErroDeRegra(`a persona está alocada em: ${onde}`, "informe a substituta_id de outra persona ativa");
    }
    const trocada = (id: number): number => (id === personaId ? substitutaId : id);
    for (const { projeto: nome } of alocacoes) {
      const projeto = projetoExistente(banco, nome);
      gravarProjeto(banco, {
        ...projeto,
        etapas: projeto.etapas.map((alocada) => ({ ...alocada, persona_id: trocada(alocada.persona_id) })),
        persona_auditor_automatico: trocada(projeto.persona_auditor_automatico),
      });
    }
  });
}

/** O nome do outro projeto que já usa a `raiz_git`, se houver. */
export function donoDoRepositorio(banco: DatabaseSync, raiz_git: string, nomeDoProjeto: string): string | undefined {
  const dono = banco.prepare("SELECT nome FROM projeto WHERE raiz_git = ? AND nome <> ?").get(raiz_git, nomeDoProjeto);
  return dono && String(dono.nome);
}

/** Insere cada item de `itens` na `tabela`, com as colunas de `colunas` (nomes iguais às chaves do item). */
function inserir(banco: DatabaseSync, tabela: string, nome: string, colunas: string[], itens: Linha[]): void {
  const insert = banco.prepare(
    `INSERT INTO ${tabela} (projeto, ${colunas.join(", ")}) VALUES (${["?", ...colunas.map(() => "?")].join(", ")})`,
  );
  for (const item of itens) insert.run(nome, ...colunas.map((c) => (item[c] ?? null) as SQLInputValue));
}

/**
 * Grava o projeto inteiro numa transação só: a linha e, no lugar das que havia, cada lista da configuração. Qualquer
 * falha reverte tudo. Sem coluna de posição: a ordem das listas vem das chaves (e a da preparação e da instalação, do índice).
 */
export function gravarProjeto(banco: DatabaseSync, projeto: Projeto): void {
  const { nome, verificacoes } = projeto;
  escrever(banco, () => {
    banco
      .prepare(
        `INSERT INTO projeto (${COLUNAS_DO_PROJETO}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (nome) DO UPDATE SET raiz_git = excluded.raiz_git, branch_base = excluded.branch_base,
           hospedagem = excluded.hospedagem, chave_sonarqube = excluded.chave_sonarqube, harness = excluded.harness,
           arquivos_de_dependencias = excluded.arquivos_de_dependencias,
           persona_auditor_automatico = excluded.persona_auditor_automatico,
           effort_auditor_automatico = excluded.effort_auditor_automatico,
           modelo_provedor_auditor_automatico = excluded.modelo_provedor_auditor_automatico,
           modelo_nome_auditor_automatico = excluded.modelo_nome_auditor_automatico`,
      )
      .run(
        nome,
        projeto.raiz_git,
        projeto.branch_base,
        projeto.hospedagem,
        projeto.chave_sonarqube,
        projeto.harness,
        projeto.arquivos_de_dependencias ? JSON.stringify(projeto.arquivos_de_dependencias) : null,
        projeto.persona_auditor_automatico,
        projeto.effort_auditor_automatico ?? null,
        projeto.modelo_auditor_automatico?.provedor ?? null,
        projeto.modelo_auditor_automatico?.nome ?? null,
      );
    for (const tabela of [
      "glob_e2e",
      "configuracao_e2e",
      "linguagem_projeto",
      "fitness_function_projeto",
      "comando_preparacao_projeto",
      "comando_instalacao_projeto",
      "configuracao_etapa_projeto",
    ])
      banco.prepare(`DELETE FROM ${tabela} WHERE projeto = ?`).run(nome);
    inserir(
      banco,
      "configuracao_etapa_projeto",
      nome,
      ["etapa", "persona_id", "effort", "modelo_provedor", "modelo_nome"],
      projeto.etapas.map(({ modelo, ...etapa }) => ({
        ...etapa,
        modelo_provedor: modelo?.provedor,
        modelo_nome: modelo?.nome,
      })),
    );
    inserir(
      banco,
      "comando_preparacao_projeto",
      nome,
      ["ordem", "comando"],
      verificacoes.preparacao.map((comando, indice) => ({ ordem: indice + 1, comando })),
    );
    inserir(
      banco,
      "comando_instalacao_projeto",
      nome,
      ["ordem", "comando"],
      verificacoes.instalacao.map((comando, indice) => ({ ordem: indice + 1, comando })),
    );
    inserir(banco, "fitness_function_projeto", nome, ["nome", "comando", "descricao"], verificacoes.fitness);
    inserir(banco, "linguagem_projeto", nome, ["caminho", "linguagem", "comando_teste"], verificacoes.linguagens);
    inserir(
      banco,
      "configuracao_e2e",
      nome,
      ["caminho_linguagem", "comando_build", "comando_execucao", "codigo_falha"],
      verificacoes.e2e,
    );
    inserir(banco, "glob_e2e", nome, ["caminho_linguagem", "glob"], verificacoes.globs);
  });
}

/**
 * Na remoção do projeto: as linhas do cadastro dele e as históricas da Simulação, na ordem das chaves estrangeiras; os
 * pedidos e o que depende deles já saíram. Devolve as execuções simuladas, para o cadastro apagar as pastas delas.
 */
export function apagarCadastroDoProjeto(banco: DatabaseSync, nome: string): { simuladas: number[] } {
  const p = { p: nome };
  const dasTarefas = "SELECT id FROM tarefa WHERE projeto = $p";
  const simuladas = (
    banco.prepare(`SELECT id FROM execucao_simulada WHERE tarefa IN (${dasTarefas})`).all(p) as { id: number }[]
  ).map((e) => e.id);
  const apagar = (tabela: string, onde: string) => banco.prepare(`DELETE FROM ${tabela} WHERE ${onde}`).run(p);
  apagar("execucao_simulada", `tarefa IN (${dasTarefas})`);
  apagar("tarefa_usuario", `tarefa IN (${dasTarefas})`);
  apagar("tarefa", "projeto = $p");
  apagar("usuario_simulado_anexo", "usuario IN (SELECT id FROM usuario_simulado WHERE projeto = $p)");
  apagar("usuario_simulado", "projeto = $p");
  apagar("projeto", "nome = $p");
  return { simuladas };
}

/** Dos anexos `sha256s`, os que um usuário simulado de outro projeto ainda cita. */
export const anexosDeUsuariosSimulados = (banco: DatabaseSync, sha256s: readonly string[]): Set<string> =>
  new Set(
    banco
      .prepare("SELECT sha256 FROM usuario_simulado_anexo WHERE sha256 IN (SELECT value FROM json_each(?))")
      .all(JSON.stringify(sha256s))
      .map((linha) => String(linha.sha256)),
  );
