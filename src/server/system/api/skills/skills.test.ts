import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import {
  fabricaDeBancosTemporarios,
  removerSkillsDeMetodoSemeadas,
} from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { lerSkillDaPasta } from "../../../../modulos/sessoes/publico.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { casar } from "../../../web/compartilhado/caminhos.ts";
import { montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import { traduzir } from "../erros.ts";
import type { AmbientesDoServico, Pedido } from "../rotas.ts";
import { ROTAS } from "../servidor.ts";
import {
  AtribuicoesGlobais,
  CatalogoDeSkills,
  SkillDoCatalogo,
  SkillsDoProjeto,
  VersaoDoConteudo,
  VersoesDoConteudo,
} from "../contrato/skills.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const raiz = mkdtempSync(join(tmpdir(), "fabriquinha-api-skills-"));
after(() => {
  rmSync(raiz, { recursive: true, force: true });
});
let banco: DatabaseSync;
let numeroDaPasta = 0;
beforeEach(() => {
  banco = abrirBancoTemporario().banco;
  removerSkillsDeMetodoSemeadas(banco);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/repo/loja', 'main', 'github', 'chave'), ('outra', '/repo/outra', 'main', 'github', 'chave')`);
});

async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<unknown> {
  for (const rota of ROTAS) {
    const params = rota.metodo === metodo ? casar(rota.caminho, caminho) : undefined;
    if (!params) continue;
    let valor: unknown;
    try {
      valor = await rota.tratar({
        banco,
        cicloDeVida: undefined as unknown as Pedido["cicloDeVida"],
        ambientes: { raiz } as AmbientesDoServico,
        demandas: montarDemandasDoBanco(banco),
        repositorio: undefined as unknown as Pedido["repositorio"],
        relogio: relogioDoSistema,
        params,
        query: new URLSearchParams(),
        corpo,
        cabecalhos: {},
        resposta: undefined as unknown as ServerResponse,
      });
    } catch (erro) {
      return traduzir(erro);
    }
    assert.ok(rota.resposta);
    rota.resposta.parse(valor);
    return valor;
  }
  throw new Error(`${metodo} ${caminho} não existe`);
}

const skillMd = (nome: string, corpo = "") => `---\nname: ${nome}\ndescription: Use ${nome}.\n---\n${corpo}`;
async function instalarConteudo(nome: string) {
  return SkillDoCatalogo.parse(
    await chamar("POST", "/api/skills", { origem: { tipo: "conteudo", conteudo: skillMd(nome) } }),
  );
}
async function recusa(metodo: string, caminho: string, corpo: unknown, trecho?: string) {
  const resposta = (await chamar(metodo, caminho, corpo)) as [number, string];
  assert.ok(resposta[0] >= 400 && resposta[0] < 500, JSON.stringify(resposta));
  if (trecho) assert.ok(resposta[1].includes(trecho), resposta[1]);
}
function novaPasta() {
  const pasta = join(raiz, `origem-${String(++numeroDaPasta)}`);
  mkdirSync(pasta);
  return pasta;
}

test("GET /api/skills lista embutidas e POST instala conteúdo sem perder as embutidas", async () => {
  const antes = CatalogoDeSkills.parse(await chamar("GET", "/api/skills"));
  assert.ok(antes.some((skill) => skill.nome === "artefato-plano" && skill.origem.tipo === "embutida"));
  assert.ok(antes.every((skill) => skill.descricao));
  const instalada = await instalarConteudo("checklist-pr");
  assert.equal(instalada.descricao, "Use checklist-pr.");
  assert.equal(instalada.versao, 1);
  assert.equal(instalada.origem.tipo, "conteudo");
  const depois = CatalogoDeSkills.parse(await chamar("GET", "/api/skills"));
  assert.equal(depois.length, antes.length + 1);
  assert.equal(depois.find((skill) => skill.nome === "checklist-pr")?.descricao, "Use checklist-pr.");
});

test("POST valida cabeçalho e duplicatas antes de escrever", async () => {
  for (const conteudo of ["sem cabeçalho", "---\nname: incompleta\n---\n"]) {
    await recusa("POST", "/api/skills", { origem: { tipo: "conteudo", conteudo } }, "SKILL.md sem");
  }
  await instalarConteudo("revisao-sql");
  for (const nome of ["revisao-sql", "artefato-plano"]) {
    await recusa("POST", "/api/skills", { origem: { tipo: "conteudo", conteudo: skillMd(nome) } }, "já existe");
  }
  assert.equal((banco.prepare("SELECT COUNT(*) AS n FROM skill").get() as { n: number }).n, 1);
  assert.equal((banco.prepare("SELECT COUNT(*) AS n FROM versao_skill_conteudo").get() as { n: number }).n, 1);
});

test("PUT /api/skills/:nome cria versões apenas para conteúdo diferente e GET lista o histórico", async () => {
  await instalarConteudo("checklist-pr");
  const caminho = "/api/skills/checklist-pr";
  const primeira = VersaoDoConteudo.parse(await chamar("PUT", caminho, { conteudo: skillMd("checklist-pr") }));
  assert.equal(primeira.versao, 1);
  const segunda = VersaoDoConteudo.parse(
    await chamar("PUT", caminho, { conteudo: skillMd("checklist-pr", "alterada") }),
  );
  assert.equal(segunda.versao, 2);
  assert.notEqual(segunda.sha256, primeira.sha256);
  assert.ok(Date.parse(primeira.salva_em) <= Date.parse(segunda.salva_em));
  assert.deepEqual(VersoesDoConteudo.parse(await chamar("GET", `${caminho}/versoes`)), [primeira, segunda]);
  await recusa("PUT", caminho, { conteudo: skillMd("outro") }, "mas a skill é checklist-pr");
  await recusa("PUT", caminho, { conteudo: "inválido" }, "SKILL.md sem name");
  await recusa("PUT", "/api/skills/ausente", { conteudo: skillMd("ausente") });
  await recusa("GET", "/api/skills/ausente/versoes", undefined, "skill ausente não está no catálogo");
  await recusa("PUT", "/api/skills/artefato-plano", { conteudo: skillMd("artefato-plano") });
  assert.deepEqual(await chamar("GET", "/api/skills/artefato-plano/versoes"), []);
});

test("POST pasta valida a pasta e SKILL.md, preserva a origem e recusa duplicata", async () => {
  const caminho = novaPasta();
  await recusa(
    "POST",
    "/api/skills",
    { origem: { tipo: "pasta", caminho: join(caminho, "ausente") } },
    "pasta não encontrada",
  );
  await recusa("POST", "/api/skills", { origem: { tipo: "pasta", caminho } }, "SKILL.md não encontrado");
  writeFileSync(join(caminho, "SKILL.md"), "inválido");
  await recusa("POST", "/api/skills", { origem: { tipo: "pasta", caminho } }, "SKILL.md sem name");
  writeFileSync(join(caminho, "SKILL.md"), skillMd("estilo-da-casa"));
  const instalada = SkillDoCatalogo.parse(await chamar("POST", "/api/skills", { origem: { tipo: "pasta", caminho } }));
  assert.deepEqual(instalada.origem, { tipo: "pasta", caminho });
  assert.equal(instalada.descricao, "Use estilo-da-casa.");
  assert.equal(instalada.sha256, (await lerSkillDaPasta(caminho)).sha256);
  await recusa("POST", "/api/skills", { origem: { tipo: "pasta", caminho } }, "já existe");
  await recusa("PUT", "/api/skills/estilo-da-casa", { conteudo: skillMd("estilo-da-casa") });
});

test("GET /api/skills mostra o SHA-256 atual da pasta e ele muda quando o SKILL.md é editado", async () => {
  const caminho = novaPasta();
  writeFileSync(join(caminho, "SKILL.md"), skillMd("estilo-da-casa"));
  await chamar("POST", "/api/skills", { origem: { tipo: "pasta", caminho } });
  const ler = async () =>
    CatalogoDeSkills.parse(await chamar("GET", "/api/skills")).find((skill) => skill.nome === "estilo-da-casa");
  const antes = await ler();
  assert.deepEqual(antes?.origem, { tipo: "pasta", caminho });
  assert.equal(antes.sha256, (await lerSkillDaPasta(caminho)).sha256);
  assert.equal(antes.descricao, "Use estilo-da-casa.");
  writeFileSync(join(caminho, "SKILL.md"), skillMd("estilo-da-casa", "editado"));
  const depois = await ler();
  assert.equal(depois?.sha256, (await lerSkillDaPasta(caminho)).sha256);
  assert.notEqual(depois.sha256, antes.sha256);
  rmSync(caminho, { recursive: true, force: true });
  assert.equal((await ler())?.sha256, null);
  assert.equal((await ler())?.descricao, null);
});

test("GET /api/skills lista as embutidas e a skill Git de branch com commit null quando o repositório sumiu", async () => {
  const repositorio = novaPasta();
  const git = (...args: string[]) => execFileSync("git", ["-C", repositorio, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet", "--initial-branch=main");
  mkdirSync(join(repositorio, "git-fora"));
  writeFileSync(join(repositorio, "git-fora", "SKILL.md"), skillMd("git-fora"));
  git("add", ".");
  git("-c", "user.name=Teste", "-c", "user.email=teste@example.org", "commit", "--quiet", "-m", "skills");
  const origem = { tipo: "git", url: repositorio, ref: "main", caminho: "git-fora" };
  await chamar("POST", "/api/skills", { origem });
  rmSync(repositorio, { recursive: true, force: true });
  const catalogo = CatalogoDeSkills.parse(await chamar("GET", "/api/skills"));
  assert.equal(catalogo.find((skill) => skill.nome === "git-fora")?.commit, null);
  assert.equal(catalogo.find((skill) => skill.nome === "git-fora")?.descricao, null);
  assert.ok(catalogo.some((skill) => skill.nome === "artefato-plano" && skill.origem.tipo === "embutida"));
});

test("POST Git usa a raiz do serviço e congela tag e commit, mas não branch", async () => {
  const repositorio = novaPasta();
  const git = (...args: string[]) => execFileSync("git", ["-C", repositorio, ...args], { encoding: "utf8" }).trim();
  git("init", "--quiet", "--initial-branch=main");
  for (const nome of ["git-branch", "git-tag", "git-commit"]) {
    mkdirSync(join(repositorio, nome));
    writeFileSync(join(repositorio, nome, "SKILL.md"), skillMd(nome));
  }
  git("add", ".");
  git("-c", "user.name=Teste", "-c", "user.email=teste@example.org", "commit", "--quiet", "-m", "skills");
  git("tag", "v1");
  const commit = git("rev-parse", "HEAD");
  for (const [ref, nome, congelado] of [
    ["main", "git-branch", null],
    ["v1", "git-tag", commit],
    [commit, "git-commit", commit],
  ] as const) {
    const origem = { tipo: "git", url: repositorio, ref, caminho: nome };
    const instalada = SkillDoCatalogo.parse(await chamar("POST", "/api/skills", { origem }));
    assert.equal(instalada.nome, nome);
    assert.equal(instalada.commitCongelado, congelado);
    assert.deepEqual(instalada.origem, origem);
    assert.equal(instalada.commit, commit);
    assert.equal(instalada.descricao, `Use ${nome}.`);
  }
  const catalogo = CatalogoDeSkills.parse(await chamar("GET", "/api/skills"));
  assert.equal(catalogo.find((skill) => skill.nome === "git-branch")?.commit, commit);
  for (const nome of ["git-branch", "git-tag", "git-commit"]) {
    assert.equal(catalogo.find((skill) => skill.nome === nome)?.descricao, `Use ${nome}.`);
  }
  await recusa(
    "POST",
    "/api/skills",
    { origem: { tipo: "git", url: repositorio, ref: "main", caminho: "git-branch" } },
    "já existe",
  );
  await recusa(
    "POST",
    "/api/skills",
    { origem: { tipo: "git", url: repositorio, ref: "main", caminho: "ausente" } },
    "SKILL.md não encontrado",
  );
  await recusa("POST", "/api/skills", { origem: { tipo: "git", url: repositorio, ref: "main", caminho: "../fora" } });
  assert.ok(readdirSync(join(raiz, "skills", "git")).length > 0);
  assert.ok(!readdirSync(join(raiz, "skills")).some((nome) => nome.startsWith("instalacao-")));
});

test("PUT atribuições globais substitui só etapas incluídas e GET inclui embutidas obrigatórias", async () => {
  await instalarConteudo("revisao-sql");
  await instalarConteudo("checklist-pr");
  const caminho = "/api/skills/atribuicoes";
  const etapas = { implementar: ["revisao-sql"], planejar: ["artefato-plano", "checklist-pr"] };
  const inicial = AtribuicoesGlobais.parse(await chamar("PUT", caminho, { etapas }));
  assert.deepEqual(inicial.etapas.implementar, etapas.implementar);
  assert.deepEqual(inicial.etapas.planejar, etapas.planejar);
  const alterada = AtribuicoesGlobais.parse(
    await chamar("PUT", caminho, { etapas: { implementar: ["checklist-pr"] } }),
  );
  assert.deepEqual(alterada.etapas.implementar, ["checklist-pr"]);
  assert.deepEqual(alterada.etapas.planejar, etapas.planejar);
  assert.deepEqual(await chamar("GET", caminho), alterada);
  assert.deepEqual(await chamar("PUT", caminho, { etapas: {} }), alterada);
  const vazia = AtribuicoesGlobais.parse(await chamar("PUT", caminho, { etapas: { implementar: [] } }));
  assert.deepEqual(vazia.etapas.implementar, []);
  assert.deepEqual(vazia.etapas.planejar, etapas.planejar);
});

test("CA-2: skill ausente dá 4xx e atribuições inválidas não mudam nenhuma etapa", async () => {
  await instalarConteudo("revisao-sql");
  const caminho = "/api/skills/atribuicoes";
  const antes = await chamar("GET", caminho);
  await recusa(
    "PUT",
    caminho,
    { etapas: { implementar: ["revisao-sql"], planejar: ["artefato-plano", "ausente"] } },
    "skill ausente não está no catálogo",
  );
  assert.deepEqual(await chamar("GET", caminho), antes);
  await recusa("PUT", caminho, { etapas: { implementar: ["revisao-sql"], planejar: [] } }, "embutida e obrigatória");
  assert.deepEqual(await chamar("GET", caminho), antes);
});

test("PUT projeto substitui ajustes por etapa, mantém demais etapas e não altera global nem outro projeto", async () => {
  for (const nome of ["revisao-sql", "estilo-da-casa", "checklist-pr"]) await instalarConteudo(nome);
  await chamar("PUT", "/api/skills/atribuicoes", { etapas: { implementar: ["revisao-sql"] } });
  const global = await chamar("GET", "/api/skills/atribuicoes");
  const caminho = "/api/projects/loja/skills";
  const inicial = SkillsDoProjeto.parse(
    await chamar("PUT", caminho, {
      etapas: {
        implementar: { acrescentar: ["estilo-da-casa"], retirar: ["revisao-sql"] },
        planejar: { acrescentar: ["checklist-pr"], retirar: [] },
      },
    }),
  );
  assert.deepEqual(inicial.etapas.implementar, {
    herdadas: ["revisao-sql"],
    acrescentar: ["estilo-da-casa"],
    retirar: ["revisao-sql"],
    efetivas: ["estilo-da-casa"],
  });
  assert.deepEqual(inicial.etapas.planejar.efetivas, ["artefato-plano", "checklist-pr"]);
  const limpa = SkillsDoProjeto.parse(
    await chamar("PUT", caminho, { etapas: { implementar: { acrescentar: [], retirar: [] } } }),
  );
  assert.deepEqual(limpa.etapas.implementar, {
    herdadas: ["revisao-sql"],
    acrescentar: [],
    retirar: [],
    efetivas: ["revisao-sql"],
  });
  assert.deepEqual(limpa.etapas.planejar, inicial.etapas.planejar);
  assert.deepEqual(await chamar("GET", caminho), limpa);
  assert.deepEqual(await chamar("PUT", caminho, { etapas: {} }), limpa);
  assert.deepEqual(await chamar("GET", "/api/skills/atribuicoes"), global);
  const outro = SkillsDoProjeto.parse(await chamar("GET", "/api/projects/outra/skills"));
  assert.deepEqual(outro.etapas.planejar.efetivas, ["artefato-plano"]);
});

test("projeto recusa skills ausentes, remoção embutida e ajustes conflitantes sem gravação parcial", async () => {
  await instalarConteudo("revisao-sql");
  const caminho = "/api/projects/loja/skills";
  const antes = await chamar("GET", caminho);
  for (const ajuste of [
    { acrescentar: ["ausente"], retirar: [] },
    { acrescentar: [], retirar: ["ausente"] },
  ]) {
    await recusa("PUT", caminho, { etapas: { planejar: ajuste } }, "skill ausente não está no catálogo");
  }
  await recusa(
    "PUT",
    caminho,
    {
      etapas: {
        implementar: { acrescentar: ["revisao-sql"], retirar: [] },
        planejar: { acrescentar: [], retirar: ["artefato-plano"] },
      },
    },
    "embutida e obrigatória",
  );
  assert.deepEqual(await chamar("GET", caminho), antes);
  await recusa("PUT", caminho, { etapas: { implementar: { acrescentar: ["revisao-sql"], retirar: ["revisao-sql"] } } });
  assert.deepEqual(await chamar("GET", caminho), antes);
  await recusa("GET", "/api/projects/inexistente/skills", undefined);
  await recusa("PUT", "/api/projects/inexistente/skills", { etapas: {} });
});

test("corpos inválidos nas mutações devolvem 4xx", async () => {
  for (const corpo of [undefined, {}, { origem: { tipo: "embutida" } }, { origem: { tipo: "pasta" } }]) {
    await recusa("POST", "/api/skills", corpo);
  }
  for (const corpo of [undefined, {}, { conteudo: 2 }]) await recusa("PUT", "/api/skills/x", corpo);
  for (const corpo of [undefined, {}, { etapas: { inexistente: [] } }, { etapas: { implementar: "skill" } }]) {
    await recusa("PUT", "/api/skills/atribuicoes", corpo);
  }
  for (const corpo of [
    undefined,
    {},
    { etapas: { inexistente: { acrescentar: [], retirar: [] } } },
    { etapas: { implementar: { acrescentar: [] } } },
  ]) {
    await recusa("PUT", "/api/projects/loja/skills", corpo);
  }
});

test("GET /api/execucoes/:id/skills mantém o id como string e lê as versões entregues", async () => {
  banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
    VALUES ('I-1', 'loja', 't', 'funcionalidade', 'd', 'em_execucao', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda;
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
    VALUES ('I-1', 1, 'implementar', 'em_execucao', '2026-10-11T12:00:00.000Z');
    INSERT INTO trabalho_agentico (id, dono_tipo, dono_id, dono_grupo, modo, conversa_referencia) VALUES ('s1', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 's1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES ('7a66a5d8', 's1', '2026-10-11T12:00:00.000Z', 0);
    INSERT INTO skill (nome, origem) VALUES ('artefato-plano', 'embutida');
    INSERT INTO skill_execucao (execucao_id, skill_nome, origem, versao) VALUES ('7a66a5d8', 'artefato-plano', 'embutida', 'sha256-entregue')`);
  const entregues = [{ nome: "artefato-plano", origem: "embutida", versao: "sha256-entregue" }];
  assert.deepEqual(await chamar("GET", "/api/execucoes/E-7a66a5d8/skills"), entregues);
  assert.deepEqual(await chamar("GET", "/api/execucoes/7a66a5d8/skills"), entregues);
  const [status] = (await chamar("GET", "/api/execucoes/E-ausente/skills")) as [number, ...unknown[]];
  assert.equal(status, 404);
});

const PADRAO_GLOBAL_DAS_SKILLS_DE_CONTEUDO: Record<string, string[]> = {
  planejar: ["metodo-planejar"],
  implementar: ["diagnosticar-bug", "metodo-implementar", "simplificar-o-diff", "tdd", "verificar-antes-de-concluir"],
  revisar_rodada: ["revisar-rodada"],
  encerrar_rodada: ["metodo-encerrar-rodada"],
  ajustar_resultado: [
    "diagnosticar-bug",
    "metodo-ajustar-resultado",
    "simplificar-o-diff",
    "tdd",
    "verificar-antes-de-concluir",
  ],
  revisar_demanda: ["revisar-demanda"],
  resolver_conflito: ["metodo-resolver-conflito", "resolver-conflito", "verificar-antes-de-concluir"],
};

test("I-391 CA-1, CA-2, CA-3: o banco novo lista as sete skills da equipe e as duas metodo-revisar fora do padrão global", async () => {
  banco = abrirBancoTemporario().banco;
  const catalogo = CatalogoDeSkills.parse(await chamar("GET", "/api/skills"));
  for (const nome of [
    "tdd",
    "diagnosticar-bug",
    "simplificar-o-diff",
    "verificar-antes-de-concluir",
    "resolver-conflito",
    "revisar-rodada",
    "revisar-demanda",
  ]) {
    const skill = catalogo.find((candidata) => candidata.nome === nome);
    assert.equal(skill?.origem.tipo, "conteudo", nome);
    assert.equal(skill.versao, 1, nome);
  }
  for (const nome of ["metodo-revisar-rodada", "metodo-revisar-demanda"])
    assert.equal(catalogo.find((candidata) => candidata.nome === nome)?.origem.tipo, "conteudo", nome);
  const { etapas } = AtribuicoesGlobais.parse(await chamar("GET", "/api/skills/atribuicoes"));
  for (const [etapa, esperadas] of Object.entries(PADRAO_GLOBAL_DAS_SKILLS_DE_CONTEUDO))
    assert.deepEqual(
      (etapas[etapa as keyof typeof etapas] ?? []).filter((nome) => !nome.startsWith("artefato-")).sort(),
      esperadas,
      etapa,
    );
});
