import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, beforeEach, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { instalarSbxFalso } from "../../../../../apoio-testes/falsos/sbx_falso.ts";
import { lerNomeDaInstancia } from "../../../../modulos/ambiente/sandboxes/publico.ts";
import { instalarPiFalso, type PassoPi } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { Projeto } from "../../../../modulos/demandas/publico.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { inserirAmbienteAlocado, liberarAmbiente } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { cursorDaBase } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { casar } from "../../../web/compartilhado/caminhos.ts";
import { traduzir } from "../erros.ts";
import type { AmbientesDoServico } from "../rotas.ts";
import { ROTAS } from "../servidor.ts";
import { montarAmbientesDoServico } from "../../ambientes_do_servico.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import { buscarProjeto, gravarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import {
  migrarBancoDaFabriquinha,
  montarCicloDeVidaDoBanco,
  montarDemandasDoBanco,
} from "../../banco_da_fabriquinha.ts";
import { montarRepositorio } from "../../../../modulos/repositorio/publico.ts";
import type { ProjetoCadastrado } from "../contrato/configuracao.ts";

const base = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-config-")));
after(() => {
  rmSync(base, { recursive: true, force: true });
});

const gitconfig = join(base, "gitconfig");
writeFileSync(gitconfig, "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n");
process.env.GIT_CONFIG_GLOBAL = gitconfig;
process.env.GIT_CONFIG_NOSYSTEM = "1";

const bin = join(base, "bin");
mkdirSync(bin);
writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 0\n");
chmodSync(join(bin, "gh"), 0o755);
process.env.PATH = `${bin}:${process.env.PATH ?? ""}`;
const piFalso = instalarPiFalso(base);
const modelos: PassoPi = {
  listaDeModelos: {
    tabela:
      "provider   model              context  max-out  thinking  images\n" +
      "anthropic  claude-opus-5-5    200K     64K      yes       yes\n" +
      "llamacpp   qwen3-coder-30b    32.8K    8.2K     yes       no\n",
  },
};

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();

/** Clone com `origin` de cara GitHub e a branch `main` publicada num bare no disco. */
function clone(): string {
  const bare = mkdtempSync(join(base, "origin-"));
  git(bare, "init", "--bare", "-q");
  const repo = mkdtempSync(join(base, "repo-"));
  git(repo, "init", "-q", "-b", "main");
  git(repo, "commit", "-q", "--allow-empty", "-m", "início");
  git(repo, "push", "-q", bare, "HEAD:refs/heads/main");
  const url = "https://github.com/dono/repo.git";
  git(repo, "remote", "add", "origin", url);
  git(repo, "config", `url.${bare}.insteadOf`, url);
  return repo;
}

const abrirBancoTemporario = fabricaDeBancosTemporarios();
let banco: DatabaseSync;
let ambientes: AmbientesDoServico;
beforeEach(async () => {
  const aberto = abrirBancoTemporario();
  banco = aberto.banco;
  ambientes = await montarAmbientesDoServico({ banco, raiz: aberto.raiz, porta: 0, registrarErro: noLog });
  piFalso.roteirizar([modelos]);
});

const PROXIMA = new Date("2026-10-12T14:35:00.000Z");

/** Chama a rota como o servidor: o valor devolvido, ou `[status, mensagem]` do erro traduzido. */
async function chamar(metodo: string, caminho: string, corpo?: unknown): Promise<unknown> {
  for (const rota of ROTAS) {
    const params = rota.metodo === metodo ? casar(rota.caminho, caminho) : undefined;
    if (!params) continue;
    let valor: unknown;
    try {
      valor = await rota.tratar({
        banco,
        cicloDeVida: { ...montarCicloDeVidaDoBanco(banco), proximaBusca: () => PROXIMA.toISOString() },
        ambientes,
        demandas: montarDemandasDoBanco(banco),
        repositorio: montarRepositorio({ banco: banco, ambientes: ambientes.gestao }),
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
    if (valor !== undefined) {
      assert.ok(rota.resposta, `${rota.metodo} ${rota.caminho} sem schema de resposta em contrato/`);
      rota.resposta.parse(valor);
    }
    return valor;
  }
  throw new Error(`${metodo} ${caminho} não existe`);
}

/** O cadastro como o formulário manda, sem os campos do fluxo legado (CA-13) e com as etapas no padrão do pi. */
const formulario = (repo: string) => ({
  nome: "loja",
  raiz_git: repo,
  branch_base: "main",
  preparacao: [],
  instalacao: [],
  configuracoes: {},
});

/** O projeto gravado do `formulario`, como a rota o devolve: a hospedagem deduzida e a chave do SonarQube com o nome. */
const gravado = (repo: string) => ({
  nome: "loja",
  raiz_git: repo,
  branch_base: "main",
  hospedagem: "github",
  harness: "pi",
  chave_sonarqube: "loja",
  etapas: [
    { etapa: "ajustar_resultado", persona_id: 4 },
    { etapa: "encerrar_rodada", persona_id: 8 },
    { etapa: "implementar", persona_id: 4 },
    { etapa: "planejar", persona_id: 5 },
    { etapa: "resolver_conflito", persona_id: 4 },
    { etapa: "revisar_demanda", persona_id: 7 },
    { etapa: "revisar_rodada", persona_id: 6 },
  ],
  persona_auditor_automatico: 1,
  verificacoes: { preparacao: [], instalacao: [], fitness: [], linguagens: [], e2e: [], globs: [] },
  configuracoes: {
    ajustar_resultado: { persona_id: 4 },
    encerrar_rodada: { persona_id: 8 },
    implementar: { persona_id: 4 },
    planejar: { persona_id: 5 },
    resolver_conflito: { persona_id: 4 },
    revisar_demanda: { persona_id: 7 },
    revisar_rodada: { persona_id: 6 },
  },
});

/** O `gravado` como `buscarProjeto()` o lê do banco, sem a projeção do formulário. */
function noBanco(repo: string) {
  const { configuracoes: _configuracoes, ...cadastro } = gravado(repo);
  return cadastro;
}

const etapasGravadas = () =>
  banco
    .prepare("SELECT projeto, etapa, persona_id, effort FROM configuracao_etapa_projeto ORDER BY etapa")
    .all()
    .map((l) => ({ ...l }));

test("configuração: o F4 §3 com a próxima busca só ligado, sem as execuções autônomas (CA-13)", async () => {
  assert.deepEqual(await chamar("GET", "/api/configuracao"), {
    agendadorAtivo: false,
    intervaloMin: 5,
    timeoutMin: 120,
    ociosidadeMin: 30,
    proximaBusca: null,
  });
  const salvo = { agendadorAtivo: true, intervaloMin: 10, timeoutMin: 60, ociosidadeMin: 15 };
  assert.deepEqual(await chamar("POST", "/api/configuracao", salvo), { ...salvo, proximaBusca: PROXIMA.toISOString() });
  assert.deepEqual(await chamar("GET", "/api/configuracao"), { ...salvo, proximaBusca: PROXIMA.toISOString() });
});

test("o modelo das avaliações saiu com a Avaliação (ticket 02): mandá-lo dá 422 e nada muda", async () => {
  const antes = await chamar("GET", "/api/configuracao");
  const [status, erro] = (await chamar("POST", "/api/configuracao", {
    modeloAuditoria: { provedor: "anthropic", nome: "claude-opus-5-5" },
  })) as [number, string];
  assert.equal(status, 422);
  assert.match(erro, /modeloAuditoria/);
  assert.deepEqual(await chamar("GET", "/api/configuracao"), antes);
});

test("configuração inválida dá 422 com o caminho de cada campo, em português, e nada muda", async () => {
  const [status, erro] = (await chamar("POST", "/api/configuracao", {
    agendadorAtivo: true,
    intervaloMin: 0,
    timeoutMin: 9,
  })) as [number, string];
  assert.equal(status, 422);
  assert.equal(
    erro,
    "✖ Pequeno demais: esperava que o número fosse >= 1\n  → at intervaloMin\n" +
      "✖ Pequeno demais: esperava que o número fosse >= 10\n  → at timeoutMin",
  );
  assert.equal(((await chamar("GET", "/api/configuracao")) as { agendadorAtivo: boolean }).agendadorAtivo, false);
});

test("modelos: os pares de pi --list-models, para o seletor", async () => {
  assert.deepEqual(await chamar("GET", "/api/modelos"), [
    { provedor: "anthropic", nome: "claude-opus-5-5" },
    { provedor: "llamacpp", nome: "qwen3-coder-30b" },
  ]);
});

test("cadastrar: confere, grava com a hospedagem deduzida do remoto e fixa o cursor inicial da base", async () => {
  const repo = clone();
  const lido = gravado(repo);
  assert.deepEqual(
    await chamar("POST", "/api/projetos", { ...formulario(repo), hospedagem: "azure-devops" }),
    gravado(repo),
  );
  assert.deepEqual(buscarProjeto(banco, "loja"), noBanco(repo));
  assert.equal(cursorDaBase(banco, "loja"), git(repo, "rev-parse", "HEAD"));
  assert.deepEqual(await chamar("GET", "/api/projetos"), [lido]);
  assert.deepEqual(await chamar("GET", "/api/projetos/loja"), lido);
  assert.deepEqual(await chamar("GET", "/api/projetos/nao-existe"), [
    404,
    "o projeto nao-existe não existe (confira o nome do projeto)",
  ]);
  assert.deepEqual(await chamar("POST", "/api/projetos", formulario(repo)), [
    409,
    "já existe o projeto loja (edite-o na Configuração)",
  ]);
});

test("CA-13: o cadastro não aceita testes, SonarQube, fitness nem as etapas do fluxo legado; nada é gravado", async () => {
  const repo = clone();
  for (const legado of [
    { testes: ["npm test"] },
    { sonar: {} },
    { fitness: [{ nome: "f", comando: "true", descricao: "d" }] },
    { configuracoes: { desenho: { modelo: { provedor: "anthropic", nome: "claude-opus-5-5" } } } },
    { configuracoes: { desenho: { effort: "high" } } },
  ]) {
    const [status, erro] = (await chamar("POST", "/api/projetos", { ...formulario(repo), ...legado })) as [
      number,
      string,
    ];
    assert.equal(status, 422);
    assert.match(erro, new RegExp(Object.keys(legado)[0] ?? ""));
  }
  assert.deepEqual(await chamar("GET", "/api/projetos"), []);
});

test("alocação por etapa: grava persona e sobreposição de effort", async () => {
  const repo = clone();
  const configuracoes = {
    planejar: { persona_id: 2, effort: "high" },
    implementar: { persona_id: 3 },
    revisar_rodada: { persona_id: 1, effort: "low" },
  };
  const resposta = (await chamar("POST", "/api/projetos", { ...formulario(repo), configuracoes })) as {
    configuracoes: Record<string, { persona_id: number; effort?: string }>;
  };
  assert.deepEqual(resposta.configuracoes.planejar, configuracoes.planejar);
  assert.deepEqual(resposta.configuracoes.implementar, configuracoes.implementar);
  assert.deepEqual(resposta.configuracoes.revisar_rodada, configuracoes.revisar_rodada);
  assert.deepEqual(etapasGravadas(), [
    { projeto: "loja", etapa: "ajustar_resultado", persona_id: 4, effort: null },
    { projeto: "loja", etapa: "encerrar_rodada", persona_id: 8, effort: null },
    { projeto: "loja", etapa: "implementar", persona_id: 3, effort: null },
    { projeto: "loja", etapa: "planejar", persona_id: 2, effort: "high" },
    { projeto: "loja", etapa: "resolver_conflito", persona_id: 4, effort: null },
    { projeto: "loja", etapa: "revisar_demanda", persona_id: 7, effort: null },
    { projeto: "loja", etapa: "revisar_rodada", persona_id: 1, effort: "low" },
  ]);
  const [statusEtapa, erroEtapa] = (await chamar("POST", "/api/projetos/loja", {
    ...formulario(repo),
    configuracoes: { encerrar_demanda: { persona_id: 1 } },
  })) as [number, string];
  assert.equal(statusEtapa, 409);
  assert.match(erroEtapa, /encerrar_demanda/);
  const [statusPersona, erroPersona] = (await chamar("POST", "/api/projetos/loja", {
    ...formulario(repo),
    configuracoes: { implementar: { persona_id: 999 } },
  })) as [number, string];
  assert.equal(statusPersona, 409);
  assert.match(erroPersona, /999/);
  assert.equal(buscarProjeto(banco, "loja")?.etapas.find(({ etapa }) => etapa === "implementar")?.persona_id, 3);
});

test("I-437 CA-9: o modelo da etapa e o do Auditor automático são gravados, e o GET os devolve", async () => {
  const repo = clone();
  const modelo = { provedor: "anthropic", nome: "claude-opus-5-5" };
  const cadastrado = (await chamar("POST", "/api/projetos", {
    ...formulario(repo),
    configuracoes: { implementar: { modelo } },
    auditor_automatico: { modelo },
  })) as ProjetoCadastrado;
  assert.deepEqual(cadastrado.configuracoes.implementar, { persona_id: 4, modelo });
  assert.deepEqual(cadastrado.modelo_auditor_automatico, modelo);
  assert.deepEqual(await chamar("GET", "/api/projetos/loja"), cadastrado);
  assert.deepEqual(
    {
      ...banco
        .prepare("SELECT modelo_provedor, modelo_nome FROM configuracao_etapa_projeto WHERE etapa = 'implementar'")
        .get(),
    },
    { modelo_provedor: "anthropic", modelo_nome: "claude-opus-5-5" },
  );
  const semModelo = (await chamar("POST", "/api/projetos/loja", formulario(repo))) as ProjetoCadastrado;
  assert.equal(semModelo.configuracoes.implementar?.modelo, undefined);
  assert.equal(semModelo.modelo_auditor_automatico, undefined);
});

test("I-437: o modelo fora de pi --list-models dá 400 na etapa e no Auditor automático, e nada é gravado nem alterado", async () => {
  const repo = clone();
  const modelo = { provedor: "anthropic", nome: "claude-opus-5-5" };
  const inexistente = { provedor: "anthropic", nome: "nao-existe" };
  const recusas = [
    { configuracoes: { implementar: { modelo: inexistente } } },
    { auditor_automatico: { modelo: inexistente } },
  ];
  for (const recusa of recusas) {
    const [status, erro] = (await chamar("POST", "/api/projetos", { ...formulario(repo), ...recusa })) as [
      number,
      string,
    ];
    assert.equal(status, 400);
    assert.match(erro, /o modelo anthropic\/nao-existe não existe no pi/);
    assert.equal(buscarProjeto(banco, "loja"), undefined);
  }
  await chamar("POST", "/api/projetos", { ...formulario(repo), configuracoes: { implementar: { modelo } } });
  for (const recusa of recusas) {
    const [status] = (await chamar("POST", "/api/projetos/loja", { ...formulario(repo), ...recusa })) as [
      number,
      string,
    ];
    assert.equal(status, 400);
    assert.deepEqual(buscarProjeto(banco, "loja")?.etapas.find(({ etapa }) => etapa === "implementar")?.modelo, modelo);
  }
});

test("alocação do Auditor automático: grava persona e effort, o GET os traz, e a persona inexistente é recusada sem mudar nada", async () => {
  const repo = clone();
  const cadastrado = (await chamar("POST", "/api/projetos", {
    ...formulario(repo),
    auditor_automatico: { persona_id: 2, effort: "high" },
  })) as { persona_auditor_automatico: number; effort_auditor_automatico?: string };
  assert.equal(cadastrado.persona_auditor_automatico, 2);
  assert.equal(cadastrado.effort_auditor_automatico, "high");
  assert.deepEqual(await chamar("GET", "/api/projetos/loja"), cadastrado);
  const [status, erro] = (await chamar("POST", "/api/projetos/loja", {
    ...formulario(repo),
    auditor_automatico: { persona_id: 999 },
  })) as [number, string];
  assert.equal(status, 409);
  assert.match(erro, /999/);
  assert.deepEqual(await chamar("GET", "/api/projetos/loja"), cadastrado);
});

test("as etapas do cadastro e a configuração SDLC não se apagam: cada gravação substitui só o que é dela", async () => {
  const repo = clone();
  await chamar("POST", "/api/projetos", formulario(repo));
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "loja",
      branch_base: "main",
      chave_sonarqube: "loja",
      raiz_git: repo,
      hospedagem: "github",
      verificacoes: {
        fitness: [{ nome: "cobertura", comando: "npm run cobertura", descricao: "Cobertura mínima." }],
        linguagens: [{ caminho: ".", linguagem: "typescript", comando_teste: "npm test" }],
      },
    }),
  );
  await chamar("POST", "/api/projetos/loja", {
    ...formulario(repo),
    configuracoes: { implementar: { effort: "max" } },
  });
  const lida = montarDemandasDoBanco(banco).projeto("loja");
  assert.deepEqual(
    lida.etapas.find(({ etapa }) => etapa === "implementar"),
    { etapa: "implementar", persona_id: 4, effort: "max" },
  );
  assert.equal(lida.verificacoes.linguagens.length, 1);

  const { etapas: _etapas, ...semEtapas } = lida;
  const salva = (await chamar("POST", "/api/projetos/loja/configuracao-sdlc", {
    ...semEtapas,
    branch_base: "main",
  })) as {
    configuracao: { etapas: unknown };
  };
  assert.deepEqual(
    (salva.configuracao.etapas as { etapa: string; persona_id: number; effort?: string }[]).find(
      ({ etapa }) => etapa === "implementar",
    ),
    { etapa: "implementar", persona_id: 4, effort: "max" },
  );
  assert.deepEqual(
    etapasGravadas().find((linha) => linha.etapa === "implementar"),
    { projeto: "loja", etapa: "implementar", persona_id: 4, effort: "max" },
  );
});

test("editar: o nome do caminho vale, o do corpo é ignorado, o cursor da base fica; projeto que não existe dá 404", async () => {
  const repo = clone();
  await chamar("POST", "/api/projetos", formulario(repo));
  const inicial = cursorDaBase(banco, "loja");
  git(repo, "commit", "-q", "--allow-empty", "-m", "depois");
  git(repo, "push", "-q", "origin", "HEAD:refs/heads/main");
  const editado = { ...formulario(repo), nome: "outro", preparacao: ["npm ci"] };
  assert.deepEqual(await chamar("POST", "/api/projetos/loja", editado), {
    ...gravado(repo),
    verificacoes: { ...gravado(repo).verificacoes, preparacao: ["npm ci"] },
  });
  assert.deepEqual(buscarProjeto(banco, "loja")?.verificacoes.preparacao, ["npm ci"]);
  assert.equal(buscarProjeto(banco, "outro"), undefined);
  assert.equal(cursorDaBase(banco, "loja"), inicial);
  assert.deepEqual(await chamar("POST", "/api/projetos/nao-existe", formulario(clone())), [
    404,
    "o projeto nao-existe não existe (cadastre-o na Configuração)",
  ]);
});

test("campo inválido dá 422 com o caminho, antes de conferir o repositório; nada é gravado", async () => {
  const [status, erro] = (await chamar("POST", "/api/projetos", {
    ...formulario("relativo"),
    nome: "Loja X",
    preparacao: [" "],
    instalacao: [],
  })) as [number, string];
  assert.equal(status, 422);
  assert.match(
    erro,
    /✖ use letras minúsculas, números e hífen, começando por letra ou número \(até 64\)\n {2}→ at nome/,
  );
  assert.match(erro, /✖ caminho absoluto\n {2}→ at raiz_git/);
  assert.match(erro, /→ at preparacao\[0\]/);
  assert.deepEqual(await chamar("GET", "/api/projetos"), []);
});

test("o formulário do projeto não tem mais o link do produto da Simulação (ticket 02): mandá-lo dá 422", async () => {
  const [status, erro] = (await chamar("POST", "/api/projetos", {
    ...formulario(clone()),
    link_produto: "https://demo.exemplo.com",
  })) as [number, string];
  assert.equal(status, 422);
  assert.match(erro, /link_produto/);
  assert.equal(buscarProjeto(banco, "loja"), undefined);
});

test("harness: o formulário escolhe pi ou claude-code, e outro valor dá 422 sem mudar o projeto (CA-2, CA-4)", async () => {
  const repo = clone();
  await chamar("POST", "/api/projetos", formulario(repo));
  assert.equal(buscarProjeto(banco, "loja")?.harness, "pi");
  assert.deepEqual(await chamar("POST", "/api/projetos/loja", { ...formulario(repo), harness: "claude-code" }), {
    ...gravado(repo),
    harness: "claude-code",
  });
  const [status, erro] = (await chamar("POST", "/api/projetos/loja", { ...formulario(repo), harness: "codex" })) as [
    number,
    string,
  ];
  assert.equal(status, 422);
  assert.match(erro, /→ at harness/);
  assert.equal(buscarProjeto(banco, "loja")?.harness, "claude-code");
});

test("arquivos_de_dependencias: o formulário os grava e devolve, e a imagem do Ambiente não existe mais (CA-5)", async () => {
  const repo = clone();
  const arquivos_de_dependencias = ["package.json", "api/requirements.txt"];
  assert.deepEqual(await chamar("POST", "/api/projetos", { ...formulario(repo), arquivos_de_dependencias }), {
    ...gravado(repo),
    arquivos_de_dependencias,
  });
  assert.deepEqual(buscarProjeto(banco, "loja")?.arquivos_de_dependencias, arquivos_de_dependencias);
  const [status, erro] = (await chamar("POST", "/api/projetos/loja", {
    ...formulario(repo),
    imagem_do_ambiente: "Dockerfile",
  })) as [number, string];
  assert.equal(status, 422);
  assert.match(erro, /imagem_do_ambiente/);
});

test("falha do F5 dá 502 com a mensagem da conferência; nada é gravado", async () => {
  const pasta = mkdtempSync(join(base, "nao-git-"));
  assert.deepEqual(await chamar("POST", "/api/projetos", formulario(pasta)), [
    502,
    `${pasta} não é um repositório git (informe o caminho da raiz de um clone do projeto)`,
  ]);
  assert.deepEqual(await chamar("GET", "/api/projetos"), []);
});

/** A demanda I-1 do `loja` com o ticket e a execução da sessão dele, terminada ou ainda em andamento. */
const demandaComExecucao = (andamento: boolean) => `
  INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '2026-10-12T14:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
  INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
    VALUES ('I-1', 1, 'implementar', '${andamento ? "em_execucao" : "concluido"}', '2026-10-12T14:00:00.000Z');
  INSERT INTO trabalho_agentico VALUES ('s', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 's');
  INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha)
    VALUES ('e', 's', '2026-10-12T14:20:00.000Z', ${andamento ? "NULL" : "'2026-10-12T15:00:00.000Z'"}, 0);`;

test("remover: apaga o projeto e tudo dele, responde { avisos } e o projeto some do GET (404 no detalhe)", async () => {
  await chamar("POST", "/api/projetos", formulario(clone()));
  banco.exec(demandaComExecucao(false));
  assert.deepEqual(await chamar("DELETE", "/api/projetos/loja"), { avisos: [] });
  assert.deepEqual(await chamar("GET", "/api/projetos"), []);
  assert.deepEqual(await chamar("GET", "/api/projetos/loja"), [
    404,
    "o projeto loja não existe (confira o nome do projeto)",
  ]);
  assert.equal(banco.prepare("SELECT count(*) AS n FROM demanda").get()?.n, 0);
});

test("remover projeto que não existe dá 404 com a mensagem do projeto", async () => {
  const [status, erro] = (await chamar("DELETE", "/api/projetos/fantasma")) as [number, string];
  assert.equal(status, 404);
  assert.match(erro, /o projeto fantasma não existe/);
});

test("remover projeto com execução em andamento dá 409 e o projeto continua", async () => {
  await chamar("POST", "/api/projetos", formulario(clone()));
  banco.exec(demandaComExecucao(true));
  const [status, erro] = (await chamar("DELETE", "/api/projetos/loja")) as [number, string];
  assert.equal(status, 409);
  assert.match(erro, /execução em andamento/);
  assert.equal(((await chamar("GET", "/api/projetos")) as unknown[]).length, 1);
});

const AMBIENTE_PADRAO = {
  tipo: "host_local",
  memoria_maxima_mb: 2048,
  cpus: 2,
  capacidade_do_conjunto: null,
  destinos_de_rede: ["api.anthropic.com:443"],
};

test("ambiente: o padrão é host_local com o conjunto vazio; salvar grava e um valor inválido dá 422 sem mudar nada", async () => {
  assert.deepEqual(await chamar("GET", "/api/ambiente"), { configuracao: AMBIENTE_PADRAO, conjunto: [] });
  const salvo = {
    tipo: "microvm",
    memoria_maxima_mb: 1024,
    cpus: 2,
    capacidade_do_conjunto: 3,
    destinos_de_rede: ["api.anthropic.com:443", "pypi.org:443"],
  };
  assert.deepEqual(await chamar("POST", "/api/ambiente", salvo), { configuracao: salvo, conjunto: [] });

  for (const [errado, campo] of [
    [{ cpus: 1.5 }, /no tipo microvm o número de CPUs é inteiro\n {2}→ at cpus/],
    [{ destinos_de_rede: ["pypi.org"] }, /→ at destinos_de_rede\[0\]/],
  ] as const) {
    const [status, erro] = (await chamar("POST", "/api/ambiente", { ...salvo, ...errado })) as [number, string];
    assert.equal(status, 422);
    assert.match(erro, campo);
  }

  const [status, erro] = (await chamar("POST", "/api/ambiente", { ...salvo, memoria_maxima_mb: 100 })) as [
    number,
    string,
  ];
  assert.equal(status, 422);
  assert.match(erro, /→ at memoria_maxima_mb/);
  assert.deepEqual(await chamar("GET", "/api/ambiente"), { configuracao: salvo, conjunto: [] });
});

test("CA-4: POST do Ambiente recusa container e lista host_local e microvm sem gravar", async () => {
  const [status, erro] = (await chamar("POST", "/api/ambiente", { ...AMBIENTE_PADRAO, tipo: "container" })) as [
    number,
    string,
  ];
  assert.equal(status, 422);
  assert.match(erro, /host_local/);
  assert.match(erro, /microvm/);
  assert.match(erro, /→ at tipo/);
  assert.deepEqual(await chamar("GET", "/api/ambiente"), { configuracao: AMBIENTE_PADRAO, conjunto: [] });
});

test("ambiente: campo que saiu da configuração dá 422 citando o campo, sem gravar nada", async () => {
  for (const removido of ["conjunto", "minimo_do_conjunto", "ociosidade_para_eliminar_min"]) {
    const [status, erro] = (await chamar("POST", "/api/ambiente", {
      ...AMBIENTE_PADRAO,
      tipo: "microvm",
      [removido]: 1,
    })) as [number, string];
    assert.equal(status, 422, removido);
    assert.match(erro, new RegExp(removido), removido);
  }
  assert.deepEqual(await chamar("GET", "/api/ambiente"), { configuracao: AMBIENTE_PADRAO, conjunto: [] });
});

test("CA-7: GET do Ambiente mantém nome, slot e ocupante migrados da versão 100 com sbx indisponível na subida", async (t) => {
  banco = new DatabaseSync(":memory:");
  const bancoMigrado = banco;
  t.after(() => {
    bancoMigrado.close();
  });
  migrarBancoDaFabriquinha(banco, 100);
  const nomeDaVaga = `${lerNomeDaInstancia(banco)}-slot-2`;
  banco.exec("UPDATE configuracao_ambiente SET tipo = 'container'");
  banco
    .prepare(
      "INSERT INTO ambiente (id, container_id, imagem, slot, estado, alocado_para, criado_em) VALUES (?, ?, ?, ?, ?, ?, ?)",
    )
    .run("a-preservada", nomeDaVaga, "kit", 2, "alocado", "I-1.R1", "2026-11-09T10:00:00.000Z");
  migrarBancoDaFabriquinha(banco);
  const sbx = instalarSbxFalso(mkdtempSync(join(base, "sbx-indisponivel-")));
  sbx.falharComando("ls", "error: daemon is not running");
  sbx.falharComando("exec", "error: daemon is not running");
  ambientes = await montarAmbientesDoServico({ banco, raiz: base, porta: 0, registrarErro: noLog });
  assert.ok(sbx.registro().some(([comando]) => comando === "ls"));

  const resposta = (await chamar("GET", "/api/ambiente")) as {
    configuracao: { tipo: string };
    conjunto: { id: string; nome_da_vaga: string; slot: number; estado: string; alocado_para: string }[];
  };
  assert.equal(resposta.configuracao.tipo, "microvm");
  assert.deepEqual(
    resposta.conjunto.map(({ id, nome_da_vaga, slot, estado, alocado_para }) => ({
      id,
      nome_da_vaga,
      slot,
      estado,
      alocado_para,
    })),
    [{ id: "a-preservada", nome_da_vaga: nomeDaVaga, slot: 2, estado: "alocado", alocado_para: "I-1.R1" }],
  );
});

test("ambiente: a lista traz só o conjunto da Fabriquinha; eliminar remove o sujo e recusa o alocado, sem tocar nos outros containers", async () => {
  const sbx = instalarSbxFalso(join(base, "sbx"));
  const sonarqube = sbx.semearSandbox({ nome: "sonarqube" });
  const doUsuario = sbx.semearSandbox({ nome: "teste-microvm" });
  const sujo = sbx.semearSandbox({ nome: `${lerNomeDaInstancia(banco)}-slot-1` });
  const alocado = sbx.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-2`,
    uso: { cpus: 0.5, memoria_mb: 512 },
  });
  for (const [id, nome_da_vaga, alocado_para] of [
    ["a-sujo", sujo.nome, "I-2"],
    ["a-alocado", alocado.nome, "I-1"],
  ] as const)
    inserirAmbienteAlocado(banco, {
      id,
      nome_da_vaga,
      imagem: "alpine",
      alocado_para,
      criado_em: "2026-11-09T10:00:00.000Z",
    });
  liberarAmbiente(banco, "a-sujo", "sujo", "2026-11-09T11:00:00.000Z");

  const { conjunto } = (await chamar("GET", "/api/ambiente")) as { conjunto: { id: string; estado: string }[] };
  assert.deepEqual(
    conjunto.map(({ id, estado }) => ({ id, estado })),
    [
      { id: "a-sujo", estado: "sujo" },
      { id: "a-alocado", estado: "alocado" },
    ],
  );

  assert.equal(
    sbx.registro().some(([comando]) => comando === "exec"),
    false,
    "no host_local, o sbx não mede",
  );
  const comoMicrovm = { ...AMBIENTE_PADRAO, tipo: "microvm" };
  const medido = (await chamar("POST", "/api/ambiente", comoMicrovm)) as { conjunto: { medido?: unknown }[] };
  assert.deepEqual(
    medido.conjunto.map((ambiente) => ambiente.medido),
    [
      { cpus: 0, memoria_mb: 0 },
      { cpus: 0.5, memoria_mb: 512 },
    ],
    "a configuração gravada vale na pergunta seguinte da gestão, e a lista traz o medido",
  );

  const [status, erro] = (await chamar("DELETE", "/api/ambiente/a-alocado")) as [number, string];
  assert.equal(status, 409);
  assert.match(erro, /está alocado a I-1/);
  assert.equal(await chamar("DELETE", "/api/ambiente/a-sujo"), undefined);
  const restante = (await chamar("GET", "/api/ambiente")) as { conjunto: { id: string }[] };
  assert.deepEqual(
    restante.conjunto.map(({ id }) => id),
    ["a-alocado"],
  );

  assert.deepEqual(
    sbx.registro().filter(([comando]) => comando === "rm"),
    [["rm", "--force", sujo.nome]],
  );
  const nomesMexidos = sbx.registro().flat();
  assert.ok(!nomesMexidos.includes(sonarqube.nome) && !nomesMexidos.includes(doUsuario.nome));
});
