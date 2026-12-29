import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { after, before, test } from "node:test";
import { bancoDoPeriodo, em } from "../../apoio-testes/banco/banco_de_metricas.ts";
import { carregarDemanda } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { hospedagemFalsa } from "../../apoio-testes/falsos/hospedagem_falsa.ts";
import { instalarSbxFalso } from "../../apoio-testes/falsos/sbx_falso.ts";
import { criarRepositorioDeTeste, rodarGit } from "../../apoio-testes/repositorio_de_teste.ts";
import { cenarioDemandas, servir } from "../../apoio-testes/servidor_web_de_teste.ts";
import { pedirAoServico } from "../../src/server/system/cli/operacoes/cliente.ts";
import { raizDo } from "../../src/shared/armazenamento/banco.ts";

const FABRIQUINHA = join(import.meta.dirname, "../../src/server/system/fabriquinha.ts");
const pasta = mkdtempSync(join(tmpdir(), "fabriquinha-operacoes-pela-cli-"));
const raiz = join(pasta, "raiz");

const { projeto, repo, bare } = criarRepositorioDeTeste();
const remoto = "https://github.com/dono/repo.git";
rodarGit(repo, "remote", "set-url", "origin", remoto);
rodarGit(repo, "config", `url.${bare}.insteadOf`, remoto);

function rodarCli(args: string[], raizDoServico = raiz) {
  const env = {
    FABRIQUINHA_ROOT: raizDoServico,
    FABRIQUINHA_FERRAMENTA: "claude",
    FABRIQUINHA_SESSAO: "S1",
  };
  return new Promise<{ codigo: number; out: string; err: string }>((resolver) => {
    const filho = execFile(
      process.execPath,
      ["--disable-warning=ExperimentalWarning", FABRIQUINHA, ...args],
      { env, cwd: pasta },
      (erro, out, err) => {
        resolver({ codigo: erro === null ? 0 : Number(erro.code), out, err });
      },
    );
    filho.stdin?.end();
  });
}

async function cliComSucesso(args: string[], raizDoServico = raiz): Promise<unknown> {
  const { codigo, out, err } = await rodarCli(args, raizDoServico);
  assert.deepEqual([codigo, err], [0, ""]);
  return JSON.parse(out);
}

async function tela<T>(caminho: string): Promise<T> {
  const { bytes } = await pedirAoServico(raiz, caminho);
  return JSON.parse(bytes.toString("utf8")) as T;
}

const nomesDosProjetos = async () => (await tela<{ nome: string }[]>("/api/projetos")).map(({ nome }) => nome);

function dados(nome: string, conteudo: unknown): string {
  writeFileSync(join(pasta, nome), JSON.stringify(conteudo));
  return nome;
}

function subirServico() {
  hospedagemFalsa(pasta).zerar();
  hospedagemFalsa(pasta).responder("auth status", "");
  instalarSbxFalso(join(pasta, "sbx"));
  const gitconfig = join(pasta, "gitconfig");
  writeFileSync(gitconfig, "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n");
  return spawn(process.execPath, ["--disable-warning=ExperimentalWarning", FABRIQUINHA, "servidor"], {
    env: {
      ...process.env,
      FABRIQUINHA_EXECUCAO: "",
      FABRIQUINHA_TOKEN: "",
      FABRIQUINHA_ROOT: raiz,
      FABRIQUINHA_PORTA: "0",
      FABRIQUINHA_PI: join(import.meta.dirname, "../../apoio-testes/falsos/pi_falso.ts"),
      FABRIQUINHA_SEM_DOWNLOAD_DO_MODELO: "1",
      SONAR_HOST_URL: "",
      HOME: pasta,
      PI_CODING_AGENT_DIR: join(pasta, "pi-agent"),
      GIT_CONFIG_GLOBAL: gitconfig,
      GIT_CONFIG_NOSYSTEM: "1",
    },
    stdio: ["ignore", "pipe", "inherit"],
  });
}

let servico: ReturnType<typeof subirServico>;

async function pararServico(): Promise<void> {
  if (servico.exitCode !== null || servico.signalCode !== null) return;
  const saiu = once(servico, "exit");
  servico.kill("SIGTERM");
  await saiu;
}

before(
  async () => {
    servico = subirServico();
    await Promise.race([
      once(servico.stdout, "data"),
      once(servico, "exit").then(() => assert.fail("o serviço não subiu")),
    ]);
  },
  { timeout: 60_000 },
);

after(async () => {
  await pararServico();
  rmSync(pasta, { recursive: true, force: true });
});

test("CA-3 e CA-4: projeto criar aparece na Configuração; sem raiz_git sai 1 e nada é criado", async () => {
  const { verificacoes: _, raiz_git, ...campos } = projeto;
  const semRaiz = { ...campos, configuracoes: {} };

  const recusado = await rodarCli(["projeto", "criar", "--dados", dados("sem-raiz.json", semRaiz)]);
  assert.equal(recusado.codigo, 1);
  assert.match(recusado.err, /raiz_git/);
  assert.deepEqual(await nomesDosProjetos(), []);

  await cliComSucesso(["projeto", "criar", "--dados", dados("projeto.json", { ...semRaiz, raiz_git })]);
  assert.deepEqual(await nomesDosProjetos(), ["loja"]);
});

test("CA-5: persona alterar muda o effort na tela Personas", async () => {
  const effortNaTela = async () =>
    (await tela<{ id: number; effort: string }[]>("/api/personas")).find(({ id }) => id === 1)?.effort;
  assert.notEqual(await effortNaTela(), "max");
  await cliComSucesso(["persona", "alterar", "1", "--dados", dados("persona.json", { effort: "max" })]);
  assert.equal(await effortNaTela(), "max");
});

test("CA-6: skill salvar mostra a versão nova do conteúdo", async () => {
  const skillMd = (corpo: string) => `---\nname: checklist-pr\ndescription: Use no PR.\n---\n${corpo}`;
  const instalacao = { origem: { tipo: "conteudo", conteudo: skillMd("antes") } };
  await cliComSucesso(["skill", "instalar", "--dados", dados("instalar.json", instalacao)]);
  const skill = dados("skill.json", { conteudo: skillMd("depois") });
  await cliComSucesso(["skill", "salvar", "checklist-pr", "--dados", skill]);
  const versoes = await tela<{ versao: number; conteudo: string }[]>("/api/skills/checklist-pr/versoes");
  assert.deepEqual(
    versoes.map(({ versao, conteudo }) => [versao, conteudo]),
    [
      [1, skillMd("antes")],
      [2, skillMd("depois")],
    ],
  );
});

test("CA-8: campo inexistente sai 2 e lista os disponíveis", async () => {
  const { codigo, out, err } = await rodarCli(["metricas", "ver", "--campos", "inexistente"]);
  assert.deepEqual([codigo, out], [2, ""]);
  assert.match(err, /^não existe o campo inexistente; os disponíveis são: .*\btotal\b/);
});

test("CA-9: --saida grava a resposta inteira e mostra só o caminho e o tamanho", async () => {
  const impresso = await cliComSucesso(["metricas", "ver", "--saida", "metricas.json"]);
  const arquivo = join(pasta, "metricas.json");
  assert.deepEqual(impresso, { saida: "metricas.json", bytes: statSync(arquivo).size });
  assert.deepEqual(JSON.parse(readFileSync(arquivo, "utf8")), await tela("/api/metricas"));
});

test("CA-10: ambiente configurar muda o limite na Configuração", async () => {
  await cliComSucesso(["ambiente", "configurar", "--dados", dados("ambiente.json", { memoria_maxima_mb: 4096 })]);
  const { configuracao } = await tela<{ configuracao: { memoria_maxima_mb: number } }>("/api/ambiente");
  assert.equal(configuracao.memoria_maxima_mb, 4096);
});

test("CA-11 e CA-12: projeto remover só remove com --confirmar", async () => {
  const semAval = await rodarCli(["projeto", "remover", "loja"]);
  assert.equal(semAval.codigo, 1);
  assert.match(semAval.err, /o projeto loja será removido, com estas demandas: nenhuma.*--confirmar/);
  assert.deepEqual(await nomesDosProjetos(), ["loja"]);

  await cliComSucesso(["projeto", "remover", "loja", "--confirmar"]);
  assert.deepEqual(await nomesDosProjetos(), []);
});

function bancoComExecucoesEm(mes: string): DatabaseSync {
  const emMemoria = bancoDoPeriodo();
  emMemoria.prepare("UPDATE processo_do_trabalho SET inicio = ?, fim = ?").run(em(mes), em(mes));
  const arquivo = join(mkdtempSync(join(pasta, "metricas-")), "fabriquinha.db");
  emMemoria.prepare("VACUUM INTO ?").run(arquivo);
  emMemoria.close();
  return new DatabaseSync(arquivo);
}

test("CA-7: metricas ver --campos total traz só o total de cada mês", async () => {
  const banco = bancoComExecucoesEm("2026-12");
  await servir(banco);

  const dezembro = ["metricas", "ver", "--de", "2026-12", "--ate", "2026-12", "--campos", "total"];
  const meses = (await cliComSucesso(dezembro, raizDo(banco))) as { total: { execucoes: number } }[];
  assert.deepEqual(
    meses.map((mes) => Object.keys(mes)),
    [["total"]],
  );
  assert.equal(meses[0]?.total.execucoes, 4);
});

test("CA-13: a CLI não aprova o PR e a rodada continua em gate_pr", async () => {
  const { banco } = await cenarioDemandas();
  const estadoDaRodada = () => carregarDemanda(banco, "I-206").rodadas.find((r) => r.rodada_id === 2)?.estado;
  assert.equal(estadoDaRodada(), "gate_pr");

  const aprovado = dados("aprovado.json", { resultado: "aprovado", nota: 5 });
  const { codigo, err } = await rodarCli(["rodada", "decidir-pr", "I-206.R2", "--dados", aprovado], raizDo(banco));
  assert.deepEqual([codigo, err], [1, "aprovar o PR é só na tela\n"]);
  assert.equal(estadoDaRodada(), "gate_pr");
});

test("CA-14: com o serviço parado sai 1 e orienta a subir", async () => {
  await pararServico();
  const { codigo, out, err } = await rodarCli(["projeto", "listar"]);
  assert.deepEqual([codigo, out], [1, ""]);
  assert.match(err, /suba-o com fabriquinha servidor/);
});
