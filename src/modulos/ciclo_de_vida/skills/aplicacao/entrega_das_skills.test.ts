import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  fabricaDeBancosTemporarios,
  removerSkillsDeMetodoSemeadas,
} from "../../../../../apoio-testes/banco/banco_temporario.ts";
import type { EtapaTicket } from "../../etapas/publico.ts";
import {
  acrescentarAoPadraoGlobalDaEtapa,
  ajustarSkillDaEtapaNoProjeto,
  criarSkillDeConteudo,
  instalarSkillDaPasta,
  instalarSkillDoGit,
  lerSkillsEmbutidas,
  listarSkillsDaExecucao,
  salvarConteudoDaSkill,
} from "../armazenamento/catalogo_de_skills.ts";
import { skillsEmbutidasDaEtapa } from "../nucleo/atribuicao_por_etapa.ts";
import { ErroDeSkillInacessivel } from "../nucleo/skill.ts";
import { entregarSkillsDaExecucao } from "./entrega_das_skills.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-entrega-skills-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const globalDoGit = join(base, "gitconfig");
writeFileSync(globalDoGit, "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n[init]\n\tdefaultBranch = main\n");
process.env.GIT_CONFIG_GLOBAL = globalDoGit;
process.env.GIT_CONFIG_NOSYSTEM = "1";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const sha256 = (texto: string) => createHash("sha256").update(texto).digest("hex");
const skillMd = (nome: string, corpo = "corpo") =>
  `---\nname: ${nome}\ndescription: Use para ${nome}.\n---\n\n${corpo}\n`;
const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();

let contador = 0;
const novaPasta = (prefixo: string) => {
  const pasta = join(base, `${prefixo}-${String(++contador)}`);
  mkdirSync(pasta, { recursive: true });
  return pasta;
};

function criarRepositorio(): string {
  const repo = novaPasta("repo");
  git(repo, "init", "-q");
  return repo;
}
function commitar(repo: string, arquivos: Record<string, string>): string {
  for (const [caminho, conteudo] of Object.entries(arquivos)) {
    mkdirSync(join(repo, caminho, ".."), { recursive: true });
    writeFileSync(join(repo, caminho), conteudo);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "c");
  return git(repo, "rev-parse", "HEAD");
}

function novoCenario() {
  const { banco } = abrirBancoTemporario();
  removerSkillsDeMetodoSemeadas(banco);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('a', '/nao/existe/a', 'main', 'github', 'ka'), ('b', '/nao/existe/b', 'main', 'github', 'kb');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('I-1', 'a', 't', 'funcionalidade', 'd', 'em_execucao', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda;
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'implementar', 'em_execucao', '2026-10-11T12:00:00.000Z');
    INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES ('s1', 'I-1', 1, 'autonomo', 's1')`);
  for (let numero = 1; numero <= 6; numero++) {
    banco.exec(
      `INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, falha) VALUES ('E-${String(numero)}', 's1', '2026-10-11T12:00:00.000Z', 0)`,
    );
  }
  const raizDoCacheDoGit = novaPasta("cache");
  const entregar = async (execucaoId: string, projeto: string, etapa: EtapaTicket, pastaDasEmbutidas?: string) => {
    const pastaDaExecucao = novaPasta("execucao");
    const entregues = await entregarSkillsDaExecucao({
      banco,
      raizDoCacheDoGit,
      execucaoId,
      pastaDaExecucao,
      projeto,
      etapa,
      pastaDasEmbutidas,
    });
    return { entregues, pastaDaExecucao };
  };
  return { banco, entregar };
}

const versaoRegistrada = (banco: ReturnType<typeof novoCenario>["banco"], execucaoId: string, nome: string) =>
  listarSkillsDaExecucao(banco, execucaoId).find((skill) => skill.nome === nome);

const INSTANTE_DA_VERSAO = "2026-01-01T10:00:00.000Z";
const escaparParaRegExp = (texto: string) => texto.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

test("embutida: copia a pasta da skill declarada na etapa e registra o SHA-256 da pasta; etapa sem skills não entrega nada", async () => {
  const { banco, entregar } = novoCenario();
  const doPacote = await lerSkillsEmbutidas();

  const { entregues, pastaDaExecucao } = await entregar("E-1", "a", "planejar");

  assert.deepEqual(
    entregues.map(({ nome, caminho }) => ({ nome, caminho })),
    skillsEmbutidasDaEtapa("planejar").map((nome) => ({ nome, caminho: join(pastaDaExecucao, "skills", nome) })),
  );
  const plano = doPacote.find(({ nome }) => nome === "artefato-plano");
  assert.ok(plano);
  assert.equal(entregues[0]?.descricao, plano.descricao);
  assert.ok(existsSync(join(pastaDaExecucao, "skills", "artefato-plano", "SKILL.md")));
  assert.deepEqual(versaoRegistrada(banco, "E-1", "artefato-plano"), {
    nome: "artefato-plano",
    origem: "embutida",
    versao: plano.sha256,
  });
  assert.deepEqual((await entregar("E-2", "a", "implementar")).entregues, []);
  assert.deepEqual(listarSkillsDaExecucao(banco, "E-2"), []);
});

test("git de branch: cada execução pega a ponta atual, e a execução anterior continua com o commit antigo", async () => {
  const { banco, entregar } = novoCenario();
  const repo = criarRepositorio();
  const primeiro = commitar(repo, {
    "skills/revisao-sql/SKILL.md": skillMd("revisao-sql", "v1"),
    "skills/revisao-sql/guia.md": "g",
  });
  instalarSkillDoGit(
    banco,
    {
      nome: "revisao-sql",
      origem: { tipo: "git", url: repo, ref: "main", caminho: "skills/revisao-sql" },
      commitCongelado: null,
    },
    [],
  );
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");

  const primeira = await entregar("E-1", "a", "implementar");
  const segundo = commitar(repo, { "skills/revisao-sql/SKILL.md": skillMd("revisao-sql", "v2") });
  const segunda = await entregar("E-2", "a", "implementar");

  assert.deepEqual(versaoRegistrada(banco, "E-1", "revisao-sql"), {
    nome: "revisao-sql",
    origem: "git",
    versao: primeiro,
  });
  assert.deepEqual(versaoRegistrada(banco, "E-2", "revisao-sql"), {
    nome: "revisao-sql",
    origem: "git",
    versao: segundo,
  });
  assert.equal(readFileSync(join(primeira.pastaDaExecucao, "skills", "revisao-sql", "guia.md"), "utf8"), "g");
  assert.match(readFileSync(join(segunda.entregues[0]?.caminho ?? "", "SKILL.md"), "utf8"), /v2/);
  assert.match(readFileSync(join(primeira.entregues[0]?.caminho ?? "", "SKILL.md"), "utf8"), /v1/);
});

test("git de tag: o commit congelado na instalação continua mesmo que a tag e a branch andem", async () => {
  const { banco, entregar } = novoCenario();
  const repo = criarRepositorio();
  const congelado = commitar(repo, { "s/SKILL.md": skillMd("revisao-sql", "v1") });
  git(repo, "tag", "v1");
  instalarSkillDoGit(
    banco,
    { nome: "revisao-sql", origem: { tipo: "git", url: repo, ref: "v1", caminho: "s" }, commitCongelado: congelado },
    [],
  );
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  commitar(repo, { "s/SKILL.md": skillMd("revisao-sql", "v2") });
  git(repo, "tag", "-f", "v1");

  const { entregues } = await entregar("E-1", "a", "implementar");

  assert.equal(versaoRegistrada(banco, "E-1", "revisao-sql")?.versao, congelado);
  assert.match(readFileSync(join(entregues[0]?.caminho ?? "", "SKILL.md"), "utf8"), /v1/);
});

test("pasta: cada execução registra o SHA-256 atual da pasta, e a edição chega ao pi", async () => {
  const { banco, entregar } = novoCenario();
  const pasta = novaPasta("estilo");
  writeFileSync(join(pasta, "SKILL.md"), skillMd("estilo-da-casa", "antes"));
  instalarSkillDaPasta(banco, { nome: "estilo-da-casa", origem: { tipo: "pasta", caminho: pasta } }, []);
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "estilo-da-casa");

  await entregar("E-1", "a", "implementar");
  writeFileSync(join(pasta, "SKILL.md"), skillMd("estilo-da-casa", "depois"));
  const { entregues } = await entregar("E-2", "a", "implementar");

  const antes = versaoRegistrada(banco, "E-1", "estilo-da-casa");
  const depois = versaoRegistrada(banco, "E-2", "estilo-da-casa");
  assert.equal(antes?.origem, "pasta");
  assert.match(antes.versao, /^[0-9a-f]{64}$/);
  assert.match(String(depois?.versao), /^[0-9a-f]{64}$/);
  assert.notEqual(depois?.versao, antes.versao);
  assert.match(readFileSync(join(entregues[0]?.caminho ?? "", "SKILL.md"), "utf8"), /depois/);
});

test("conteúdo: entrega a última versão salva e registra o SHA-256 dela", async () => {
  const { banco, entregar } = novoCenario();
  criarSkillDeConteudo(banco, skillMd("checklist-pr", "um"), [], INSTANTE_DA_VERSAO);
  const dois = salvarConteudoDaSkill(banco, "checklist-pr", skillMd("checklist-pr", "dois"), INSTANTE_DA_VERSAO);
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "checklist-pr");

  const { entregues } = await entregar("E-1", "a", "implementar");

  assert.deepEqual(versaoRegistrada(banco, "E-1", "checklist-pr"), {
    nome: "checklist-pr",
    origem: "conteudo",
    versao: dois.sha256,
  });
  assert.equal(dois.sha256, sha256(skillMd("checklist-pr", "dois")));
  assert.equal(readFileSync(join(entregues[0]?.caminho ?? "", "SKILL.md"), "utf8"), skillMd("checklist-pr", "dois"));
});

test("atribuição: o projeto que retira e acrescenta recebe o seu conjunto, e o outro segue o padrão global", async () => {
  const { banco, entregar } = novoCenario();
  criarSkillDeConteudo(banco, skillMd("revisao-sql"), [], INSTANTE_DA_VERSAO);
  criarSkillDeConteudo(banco, skillMd("estilo-da-casa"), [], INSTANTE_DA_VERSAO);
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");
  ajustarSkillDaEtapaNoProjeto(banco, { projeto: "a", etapa: "implementar", nome: "revisao-sql", acao: "retira" });
  ajustarSkillDaEtapaNoProjeto(banco, {
    projeto: "a",
    etapa: "implementar",
    nome: "estilo-da-casa",
    acao: "acrescenta",
  });

  const deA = await entregar("E-1", "a", "implementar");
  const deB = await entregar("E-2", "b", "implementar");

  assert.deepEqual(
    deA.entregues.map(({ nome }) => nome),
    ["estilo-da-casa"],
  );
  assert.deepEqual(
    deB.entregues.map(({ nome }) => nome),
    ["revisao-sql"],
  );
  assert.deepEqual(
    listarSkillsDaExecucao(banco, "E-1").map(({ nome }) => nome),
    ["estilo-da-casa"],
  );
  assert.deepEqual(
    listarSkillsDaExecucao(banco, "E-2").map(({ nome }) => nome),
    ["revisao-sql"],
  );
  assert.ok(!existsSync(join(deA.pastaDaExecucao, "skills", "revisao-sql")));
});

test("git inacessível: lança ErroDeSkillInacessivel com o nome e a URL, e não registra nenhuma skill da execução", async () => {
  const { banco, entregar } = novoCenario();
  criarSkillDeConteudo(banco, skillMd("checklist-pr"), [], INSTANTE_DA_VERSAO);
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "checklist-pr");
  const url = join(base, "repositorio-que-nao-existe");
  instalarSkillDoGit(
    banco,
    { nome: "revisao-sql", origem: { tipo: "git", url, ref: "main", caminho: "s" }, commitCongelado: null },
    [],
  );
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "revisao-sql");

  await assert.rejects(entregar("E-1", "a", "implementar"), (erro: unknown) => {
    assert.ok(erro instanceof ErroDeSkillInacessivel);
    assert.match(erro.message, new RegExp(`^skill revisao-sql inacessível \\(${escaparParaRegExp(url)}\\): .+`));
    return true;
  });
  assert.deepEqual(listarSkillsDaExecucao(banco, "E-1"), []);
});

test("pasta removida ou com SKILL.md de outro name: lança ErroDeSkillInacessivel com o motivo", async () => {
  const { banco, entregar } = novoCenario();
  const pasta = novaPasta("estilo");
  writeFileSync(join(pasta, "SKILL.md"), skillMd("estilo-da-casa"));
  instalarSkillDaPasta(banco, { nome: "estilo-da-casa", origem: { tipo: "pasta", caminho: pasta } }, []);
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "estilo-da-casa");

  writeFileSync(join(pasta, "SKILL.md"), skillMd("outro-nome"));
  await assert.rejects(entregar("E-1", "a", "implementar"), {
    name: "ErroDeSkillInacessivel",
    message: `skill estilo-da-casa inacessível (${pasta}): SKILL.md com name outro-nome, mas a skill é estilo-da-casa`,
  });

  rmSync(pasta, { recursive: true });
  await assert.rejects(entregar("E-2", "a", "implementar"), {
    name: "ErroDeSkillInacessivel",
    message: `skill estilo-da-casa inacessível (${pasta}): pasta não encontrada: ${pasta}`,
  });
  assert.deepEqual(listarSkillsDaExecucao(banco, "E-2"), []);
});

test("embutida ausente da pasta das embutidas e conteúdo sem versão salva: lançam ErroDeSkillInacessivel", async () => {
  const { banco, entregar } = novoCenario();
  const pastaDasEmbutidas = novaPasta("embutidas");
  mkdirSync(join(pastaDasEmbutidas, "artefato-plano"));
  writeFileSync(join(pastaDasEmbutidas, "artefato-plano", "SKILL.md"), skillMd("artefato-plano"));

  const { entregues } = await entregar("E-1", "a", "planejar", pastaDasEmbutidas);
  assert.deepEqual(
    entregues.map(({ nome }) => nome),
    ["artefato-plano"],
  );
  await assert.rejects(entregar("E-2", "a", "planejar", novaPasta("embutidas-vazia")), {
    name: "ErroDeSkillInacessivel",
    message: /^skill artefato-plano inacessível \(embutida\): pasta não encontrada/,
  });

  banco.exec("INSERT INTO skill (nome, origem) VALUES ('sem-versao', 'conteudo')");
  acrescentarAoPadraoGlobalDaEtapa(banco, "implementar", "sem-versao");
  await assert.rejects(entregar("E-3", "a", "implementar"), {
    message: "skill sem-versao inacessível (conteúdo salvo): nenhuma versão do conteúdo foi salva",
  });
});

test("nome de skill com travessia de caminho: não apaga nem grava nada fora da pasta da execução", async () => {
  const { banco, entregar } = novoCenario();
  const alvo = novaPasta("alvo-fora");
  mkdirSync(join(alvo, "sub"));
  writeFileSync(join(alvo, "sub", "dado.txt"), "intacto");
  const pastaDeFora = novaPasta("origem-fora");
  writeFileSync(join(pastaDeFora, "SKILL.md"), skillMd("estilo-da-casa"));
  const nomeMalicioso = `../../../../${alvo.slice(1)}`;
  banco.prepare("INSERT INTO skill (nome, origem, caminho) VALUES (?, 'pasta', ?)").run(nomeMalicioso, pastaDeFora);
  banco.prepare("INSERT INTO skill_padrao_etapa (etapa, skill_nome) VALUES ('implementar', ?)").run(nomeMalicioso);

  await assert.rejects(entregar("E-1", "a", "implementar"), {
    name: "ErroDeSkillInacessivel",
    message: new RegExp(`nome de skill inválido: ${escaparParaRegExp(nomeMalicioso)}`),
  });
  assert.equal(readFileSync(join(alvo, "sub", "dado.txt"), "utf8"), "intacto");
  assert.equal(existsSync(join(alvo, "SKILL.md")), false);
  assert.deepEqual(listarSkillsDaExecucao(banco, "E-1"), []);
});
