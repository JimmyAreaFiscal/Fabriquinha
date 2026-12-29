import { INSTALACAO_DO_PI_FALSO } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { instalarDockerFalso, PULAR_DOCKER_FALSO_NO_WINDOWS } from "../../../../../apoio-testes/falsos/docker_falso.ts";
import {
  commitarArquivo,
  criarRepositorioDeTeste,
  ocuparAFilaDoProjeto,
  rodarGit,
} from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { montarGestaoDeAmbientes } from "../../../ambiente/publico.ts";
import {
  listarAmbientes,
  AmbienteHostLocal,
  AmbienteContainer,
  gestaoQueSoUsa,
} from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { ConfiguracaoDoAmbiente } from "../../../../shared/nucleo/configuracao_do_ambiente.ts";
import { noLog } from "../../../../shared/infra/registro.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import { espacoDaDemanda, espacoDaRodada } from "../../worktree/publico.ts";
import { naFilaDoProjeto } from "../../git/publico.ts";
import { CicloDoEspacoDaDemanda, CicloDoEspacoDaRodada, cicloDoEspaco } from "./ciclo_do_espaco.ts";
import { dirDoPiDoAuditor, PACOTE } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import { comandoQueAcrescentaAoArquivo, comandoQueLeArquivo } from "../../../comandos_de_shell_para_teste.ts";

const temporario = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-ciclo-")));
const hospedagem = hospedagemFalsa(temporario);
beforeEach(() => {
  hospedagem.zerar();
});
after(() => {
  rmSync(temporario, { recursive: true, force: true });
});

const DEMANDA = "I-1";
const ambiente = new AmbienteHostLocal();

function cenario(comandosDePreparacao: string[] = []) {
  const c = criarRepositorioDeTeste(comandosDePreparacao);
  const registro = { raiz: c.raiz, log: c.log };
  const espacoDemanda = espacoDaDemanda(c.projeto, DEMANDA, c.raiz);
  const espacoRodada = espacoDaRodada(c.projeto, DEMANDA, 1, c.raiz);
  const prAberto = { numero: 1, url: "https://github.com/org/loja/pull/1", head: "a", estado: "aberto" } as const;
  return {
    c,
    espacoDemanda,
    espacoRodada,
    daDemanda: () => new CicloDoEspacoDaDemanda(espacoDemanda, c.projeto, registro, ambiente, gestaoQueSoUsa(ambiente)),
    daRodada: () => new CicloDoEspacoDaRodada(espacoRodada, c.projeto, registro, ambiente, gestaoQueSoUsa(ambiente)),
    daRodadaComPr: () =>
      new CicloDoEspacoDaRodada(
        { ...espacoRodada, pr: prAberto },
        c.projeto,
        registro,
        ambiente,
        gestaoQueSoUsa(ambiente),
      ),
  };
}

test("criar da demanda: cria da base com a posse, prepara uma vez e só diz que buscou a base na primeira", async () => {
  const { c, espacoDemanda, daDemanda } = cenario([comandoQueAcrescentaAoArquivo("preparado", "x")]);
  const primeira = await daDemanda().criar();
  assert.deepEqual(primeira, {
    pasta: espacoDemanda.pasta,
    buscouBase: true,
    commitDePartida: rodarGit(c.repo, "rev-parse", `refs/remotes/origin/${c.projeto.branch_base}`),
  });
  assert.equal(
    rodarGit(c.repo, "config", "--get", `branch.${espacoDemanda.branch}.fabriquinha`),
    `demanda:${primeira.pasta}`,
  );
  const segunda = await daDemanda().criar();
  assert.deepEqual(segunda, { pasta: espacoDemanda.pasta, buscouBase: false });
  assert.equal(readFileSync(join(primeira.pasta, "preparado"), "utf8"), "x");
});

test("criar da demanda com a base do Espaço na branch da predecessora parte da ponta dela (CA-3)", async () => {
  const { c, daDemanda } = cenario();
  const { pasta: predecessora } = await new CicloDoEspacoDaDemanda(
    espacoDaDemanda(c.projeto, "I-2", c.raiz),
    c.projeto,
    { raiz: c.raiz, log: c.log },
    ambiente,
    gestaoQueSoUsa(ambiente),
  ).criar();
  const ponta = commitarArquivo(predecessora, "predecessora.txt", "p");
  const dependente = new CicloDoEspacoDaDemanda(
    espacoDaDemanda(c.projeto, DEMANDA, c.raiz, "fabriquinha/I-2"),
    c.projeto,
    { raiz: c.raiz, log: c.log },
    ambiente,
    gestaoQueSoUsa(ambiente),
  );
  const criada = await dependente.criar();
  assert.equal(criada.commitDePartida, ponta);
  assert.equal(rodarGit(c.repo, "merge-base", "fabriquinha/I-2", "fabriquinha/I-1"), ponta);
  assert.equal((await daDemanda().criar()).commitDePartida, undefined);
});

test("a fila git do projeto fica livre depois do criar(), e a falha da varredura só vai ao log", async () => {
  const { c, daDemanda } = cenario();
  const ciclo = daDemanda();
  assert.equal((await ciclo.criar()).buscouBase, true);
  let entrouNaFila = false;
  await naFilaDoProjeto(c.raiz, c.projeto.nome, () => {
    entrouNaFila = true;
    return Promise.resolve();
  });
  assert.equal(entrouNaFila, true);
  await Promise.reject(new Error("varredura indisponível")).catch(ciclo.anotarFalhaDaVarredura);
  assert.match(readFileSync(c.log, "utf8"), /varrerCommitsHumanos falhou: varredura indisponível\n/);
});

test("criar da rodada nasce da ponta da demanda e nunca busca a base; atualizar traz o que a demanda avançou", async () => {
  const { c, espacoRodada, daDemanda, daRodada } = cenario();
  const { pasta: demanda } = await daDemanda().criar();
  const { pasta, buscouBase } = await daRodada().criar();
  assert.equal(pasta, espacoRodada.pasta);
  assert.equal(buscouBase, false);
  assert.equal(rodarGit(c.repo, "config", "--get", `branch.${espacoRodada.branch}.fabriquinha`), `rodada:${pasta}`);
  assert.deepEqual(await daRodada().atualizarComBase(), { status: "sem_alteracao" });
  commitarArquivo(demanda, "novo.txt", "novo\n");
  assert.deepEqual(await daRodada().atualizarComBase(), { status: "atualizada" });
  assert.equal(readFileSync(join(pasta, "novo.txt"), "utf8"), "novo\n");
});

test("integrar da rodada integra o PR pela hospedagem e avança a demanda local em fast-forward", async () => {
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada, daRodadaComPr } = cenario();
  await daDemanda().criar();
  const { pasta } = await daRodada().criar();
  const commitDaRodada = commitarArquivo(pasta, "a.txt", "a\n");
  rodarGit(c.repo, "push", "-q", "origin", espacoDemanda.branch, espacoRodada.branch);
  hospedagem.abrirPr({
    head: espacoRodada.branch,
    base: espacoDemanda.branch,
    titulo: "t",
    corpo: "c",
    estado: "aberto",
  });
  await daRodadaComPr().integrar();
  assert.equal(hospedagem.prs()[0]?.estado, "mergeado");
  rodarGit(c.repo, "merge-base", "--is-ancestor", commitDaRodada, espacoDemanda.branch);
  assert.equal(
    rodarGit(c.repo, "rev-parse", espacoDemanda.branch),
    rodarGit(c.bare, "rev-parse", espacoDemanda.branch),
  );
});

test("integrar da rodada espera a fila git do projeto: sem chamada da hospedagem antes da liberação, e a fila segue livre", async () => {
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada, daRodadaComPr } = cenario();
  await daDemanda().criar();
  const { pasta } = await daRodada().criar();
  commitarArquivo(pasta, "a.txt", "a\n");
  rodarGit(c.repo, "push", "-q", "origin", espacoDemanda.branch, espacoRodada.branch);
  hospedagem.abrirPr({
    head: espacoRodada.branch,
    base: espacoDemanda.branch,
    titulo: "t",
    corpo: "c",
    estado: "aberto",
  });
  const liberar = await ocuparAFilaDoProjeto(c.raiz, c.projeto.nome);
  const integracao = daRodadaComPr().integrar();
  await new Promise((resolver) => setTimeout(resolver, 100));
  assert.deepEqual(hospedagem.chamadas(), []);
  assert.equal(hospedagem.prs()[0]?.estado, "aberto");

  await liberar();
  await integracao;
  assert.equal(hospedagem.prs()[0]?.estado, "mergeado");
  assert.equal(await naFilaDoProjeto(c.raiz, c.projeto.nome, () => Promise.resolve("livre")), "livre");
});

test("integrar avança a demanda mesmo quando o Ambiente ainda vê a ref remota de antes do fetch", async () => {
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada } = cenario();
  await daDemanda().criar();
  const { pasta } = await daRodada().criar();
  commitarArquivo(pasta, "a.txt", "a\n");
  rodarGit(c.repo, "push", "-q", "origin", espacoDemanda.branch, espacoRodada.branch);
  hospedagem.abrirPr({
    head: espacoRodada.branch,
    base: espacoDemanda.branch,
    titulo: "t",
    corpo: "c",
    estado: "aberto",
  });
  const refRemota = join(c.repo, ".git", "refs", "remotes", "origin", ...espacoDemanda.branch.split("/"));
  const pontaAntesDoMerge = rodarGit(c.repo, "rev-parse", espacoDemanda.branch);
  class AmbienteComARefRemotaEmCache extends AmbienteHostLocal {
    override executar(comando: Parameters<AmbienteHostLocal["executar"]>[0]) {
      writeFileSync(refRemota, `${pontaAntesDoMerge}\n`);
      return super.executar(comando);
    }
  }
  const ambienteComCache = new AmbienteComARefRemotaEmCache();
  const espacoComPr = {
    ...espacoRodada,
    pr: { numero: 1, url: "https://github.com/org/loja/pull/1", head: "a", estado: "aberto" } as const,
  };
  await new CicloDoEspacoDaRodada(
    espacoComPr,
    c.projeto,
    { raiz: c.raiz, log: c.log },
    ambienteComCache,
    gestaoQueSoUsa(ambienteComCache),
  ).integrar();
  assert.equal(
    rodarGit(c.repo, "rev-parse", espacoDemanda.branch),
    rodarGit(c.bare, "rev-parse", espacoDemanda.branch),
  );
});

async function cenarioComPrDaRodada(
  comandosDePreparacao: string[],
  alterarNaRodada = (pasta: string) => void commitarArquivo(pasta, "a.txt", "a\n"),
  prepararBase?: (montado: ReturnType<typeof cenario>) => void,
) {
  const montado = cenario(comandosDePreparacao);
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada } = montado;
  prepararBase?.(montado);
  const { pasta: demanda } = await daDemanda().criar();
  const { pasta: rodada } = await daRodada().criar();
  alterarNaRodada(rodada);
  rodarGit(c.repo, "push", "-q", "origin", espacoDemanda.branch, espacoRodada.branch);
  hospedagem.abrirPr({
    head: espacoRodada.branch,
    base: espacoDemanda.branch,
    titulo: "t",
    corpo: "c",
    estado: "aberto",
  });
  const contarPreparacoes = () => readFileSync(c.log, "utf8").split("preparação: ").length - 1;
  return { ...montado, demanda, contarPreparacoes };
}

function escreverDependencias(pasta: string, dependencias: Record<string, string>, pacotes: object = {}): void {
  const manifesto = { name: "loja", version: "1.0.0", dependencies: dependencias };
  writeFileSync(join(pasta, "package.json"), JSON.stringify(manifesto));
  writeFileSync(
    join(pasta, "package-lock.json"),
    JSON.stringify({ name: "loja", lockfileVersion: 3, requires: true, packages: { "": manifesto, ...pacotes } }),
  );
}

test("integrar da rodada que acrescenta um pacote faz o próximo criar da demanda instalá-lo (CA-1, CA-2)", async () => {
  const { daDemanda, daRodadaComPr, demanda } = await cenarioComPrDaRodada(
    [],
    (rodada) => {
      mkdirSync(join(rodada, "pacote-novo"));
      writeFileSync(join(rodada, "pacote-novo", "package.json"), '{"name":"pacote-novo","version":"1.0.0"}');
      writeFileSync(join(rodada, "pacote-novo", "index.js"), "module.exports = 1;\n");
      escreverDependencias(
        rodada,
        { "pacote-novo": "file:pacote-novo" },
        { "node_modules/pacote-novo": { resolved: "pacote-novo", link: true }, "pacote-novo": { version: "1.0.0" } },
      );
      rodarGit(rodada, "add", ".");
      rodarGit(rodada, "commit", "-q", "-m", "pacote novo");
    },
    ({ c }) => {
      Object.assign(c.projeto.verificacoes, { instalacao: ["npm ci"] });
      escreverDependencias(c.repo, {});
      writeFileSync(join(c.repo, ".npmrc"), "offline=true\naudit=false\nfund=false\n");
      writeFileSync(join(c.repo, ".gitignore"), "node_modules\n");
      rodarGit(c.repo, "add", ".");
      rodarGit(c.repo, "commit", "-q", "-m", "dependências");
      rodarGit(c.repo, "push", "-q", "origin", c.projeto.branch_base);
    },
  );
  await daRodadaComPr().integrar();
  await daDemanda().criar();
  execFileSync(process.execPath, ["-e", "require('pacote-novo')"], { cwd: demanda });
});

test("só o merge que avança a demanda faz a preparação rodar de novo (CA-3, CA-4)", async () => {
  const { daDemanda, daRodadaComPr, contarPreparacoes } = await cenarioComPrDaRodada([
    comandoQueAcrescentaAoArquivo("preparado", "x"),
  ]);
  await daRodadaComPr().integrar();
  const antes = contarPreparacoes();
  await daDemanda().criar();
  assert.equal(contarPreparacoes(), antes + 1);
  await daDemanda().criar();
  await daRodadaComPr().integrar();
  await daDemanda().criar();
  assert.equal(contarPreparacoes(), antes + 1);
});

test("PR já integrado com a demanda atrasada: integrar de novo faz a preparação rodar de novo (CA-5)", async () => {
  const { daDemanda, daRodadaComPr, demanda, contarPreparacoes } = await cenarioComPrDaRodada([
    comandoQueAcrescentaAoArquivo("preparado", "x"),
  ]);
  const antesDoMerge = rodarGit(demanda, "rev-parse", "HEAD");
  await daRodadaComPr().integrar();
  rodarGit(demanda, "reset", "-q", "--hard", antesDoMerge);
  await daDemanda().criar();
  const antes = contarPreparacoes();
  await daRodadaComPr().integrar();
  await daDemanda().criar();
  assert.equal(contarPreparacoes(), antes + 1);
});

test("preparação que falha depois do merge falha o criar da demanda e roda de novo no seguinte (CA-6, CA-7)", async () => {
  const liberacao = join(temporario, "liberacao");
  writeFileSync(liberacao, "");
  const { daDemanda, daRodadaComPr, contarPreparacoes } = await cenarioComPrDaRodada([comandoQueLeArquivo(liberacao)]);
  await daRodadaComPr().integrar();
  rmSync(liberacao);
  await assert.rejects(daDemanda().criar(), /a preparação da worktree falhou em/);
  writeFileSync(liberacao, "");
  const antes = contarPreparacoes();
  await daDemanda().criar();
  assert.equal(contarPreparacoes(), antes + 1);
});

test("o ciclo da rodada recusa o Espaço sem PR e o que não é de rodada", async () => {
  const { c, espacoDemanda, daRodada } = cenario();
  await assert.rejects(daRodada().integrar(), /não tem PR publicado/);
  const semRodada = new CicloDoEspacoDaRodada(
    espacoDemanda,
    c.projeto,
    { raiz: c.raiz, log: c.log },
    ambiente,
    gestaoQueSoUsa(ambiente),
  );
  await assert.rejects(semRodada.criar(), ErroDeRegra);
  await assert.rejects(semRodada.atualizarComBase(), ErroDeRegra);
});

test("o ciclo da demanda atualiza com a base e não integra: o PR final é do humano", async () => {
  const { c, daDemanda } = cenario();
  const { pasta } = await daDemanda().criar();
  assert.deepEqual(await daDemanda().atualizarComBase(), { status: "sem_alteracao" });
  const outro = join(c.dir, "outro");
  rodarGit(c.dir, "clone", "-q", "-b", c.projeto.branch_base, c.bare, outro);
  commitarArquivo(outro, "base2.txt", "b2\n");
  rodarGit(outro, "push", "-q", "origin", c.projeto.branch_base);
  commitarArquivo(pasta, "demanda.txt", "d\n");
  const atualizada = await daDemanda().atualizarComBase();
  assert.deepEqual(atualizada, { status: "atualizada", commitDoMerge: rodarGit(pasta, "rev-parse", "HEAD") });
  assert.equal(readFileSync(join(pasta, "base2.txt"), "utf8"), "b2\n");
  await assert.rejects(daDemanda().integrar(), /não integra o PR final/);
});

test("cicloDoEspaco escolhe o ciclo pelo dono do Espaço", () => {
  const { c, espacoDemanda, espacoRodada } = cenario();
  const registro = { raiz: c.raiz, log: c.log };
  assert.ok(
    cicloDoEspaco(espacoDemanda, c.projeto, registro, ambiente, gestaoQueSoUsa(ambiente)) instanceof
      CicloDoEspacoDaDemanda,
  );
  assert.ok(
    cicloDoEspaco(espacoRodada, c.projeto, registro, ambiente, gestaoQueSoUsa(ambiente)) instanceof
      CicloDoEspacoDaRodada,
  );
});

test("limpar remove a worktree e as branches do Espaço, local e remota, e nada além dele", async () => {
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada } = cenario();
  await daDemanda().criar();
  const { pasta } = await daRodada().criar();
  rodarGit(c.repo, "push", "-q", "origin", espacoRodada.branch);
  const resultado = await daRodada().limpar();
  assert.deepEqual(resultado.pendentes, []);
  assert.deepEqual(resultado.removidos.sort(), [
    `branch_local:${espacoRodada.branch}`,
    `branch_remota:${espacoRodada.branch}`,
    `worktree:${pasta}`,
  ]);
  assert.equal(existsSync(pasta), false);
  assert.equal(existsSync(espacoDemanda.pasta), true);
  assert.notEqual(rodarGit(c.repo, "for-each-ref", "--format=%(refname)", `refs/heads/${espacoDemanda.branch}`), "");
});

test("limpar com a lista de pendências de uma passada anterior repete só ela", async () => {
  const { c, espacoDemanda, espacoRodada, daDemanda, daRodada } = cenario();
  await daDemanda().criar();
  const { pasta } = await daRodada().criar();
  const resultado = await daRodada().limpar([`worktree:${pasta}`]);
  assert.deepEqual(resultado, { removidos: [`worktree:${pasta}`], pendentes: [], motivos: [] });
  assert.equal(existsSync(espacoDemanda.pasta), true);
  assert.notEqual(rodarGit(c.repo, "for-each-ref", "--format=%(refname)", `refs/heads/${espacoRodada.branch}`), "");
});

test("o ciclo expõe o Ambiente com que foi criado", () => {
  const { daDemanda, daRodada } = cenario();
  assert.equal(daDemanda().ambiente, ambiente);
  assert.equal(daRodada().ambiente, ambiente);
});

async function cenarioComContainer() {
  const { c, espacoDemanda, espacoRodada } = cenario();
  const docker = instalarDockerFalso(join(temporario, `docker-${String(Math.random())}`));
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  const montar = (tipo: string) =>
    montarGestaoDeAmbientes({
      banco,
      configuracao: () => ConfiguracaoDoAmbiente.parse({ tipo, memoria_maxima_mb: 512, cpus: 1 }),
      servico: {
        raiz: c.raiz,
        porta_da_api: 4999,
        home_do_usuario: c.raiz,
        pacote_do_harness: PACOTE,
        instalacao_do_harness: () => INSTALACAO_DO_PI_FALSO,
        dir_do_harness_do_auditor: dirDoPiDoAuditor(),
      },
      registrarErro: noLog,
    });
  const [emContainer, noHostLocal] = [await montar("container"), await montar("host_local")];
  after(async () => {
    await emContainer.parar();
    await noHostLocal.parar();
  });
  const registro = { raiz: c.raiz, log: c.log };
  commitarArquivo(c.projeto.raiz_git, "package.json", "{}");
  commitarArquivo(c.projeto.raiz_git, "package-lock.json", "{}");
  rodarGit(c.projeto.raiz_git, "push", "-q", "origin", c.projeto.branch_base);
  const projeto = { ...c.projeto, arquivos_de_dependencias: ["package.json"] };
  return {
    c,
    docker,
    banco,
    cicloDaDemanda: (projetoDoCiclo: typeof c.projeto & { arquivos_de_dependencias?: string[] } = projeto) =>
      new CicloDoEspacoDaDemanda(espacoDemanda, projetoDoCiclo, registro, ambiente, emContainer),
    cicloDaDemandaNoHostLocal: () =>
      new CicloDoEspacoDaDemanda(espacoDemanda, projeto, registro, ambiente, noHostLocal),
    cicloDaRodada: () => new CicloDoEspacoDaRodada(espacoRodada, projeto, registro, ambiente, emContainer),
  };
}

test(
  "com container e imagem, criar aloca o container ao Espaço e limpar o elimina",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { banco, docker, cicloDaDemanda } = await cenarioComContainer();
    await cicloDaDemanda().criar();
    const [alocado] = listarAmbientes(banco);
    assert.equal(alocado?.estado, "alocado");
    assert.equal(alocado.alocado_para, "I-1");
    await cicloDaDemanda().criar();
    assert.equal(listarAmbientes(banco).length, 1);
    const ciclo = cicloDaDemanda();
    assert.equal(ciclo.ambiente, ambiente);
    await ciclo.criar();
    assert.equal(ciclo.ambiente.id, alocado.id);
    assert.ok(ciclo.ambiente instanceof AmbienteContainer);
    await cicloDaDemanda().limpar();
    assert.deepEqual(listarAmbientes(banco), []);
    assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE id = ?").get(alocado.id)?.estado, "eliminado");
    assert.deepEqual(docker.containers(), []);
  },
);

test(
  "criar leva o .env do clone do Projeto para o container alocado",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { c, docker, cicloDaDemanda } = await cenarioComContainer();
    writeFileSync(join(c.projeto.raiz_git, ".env"), "DATABASE_URL=postgres://localhost/loja\n");
    const ciclo = cicloDaDemanda();
    await ciclo.criar();
    const { saida } = await ciclo.ambiente.executar({
      programa: process.execPath,
      argumentos: ["-e", "for (const [nome, valor] of Object.entries(process.env)) console.log(nome + '=' + valor)"],
      cwd: c.raiz,
      env: {},
    });
    assert.match(saida, /^DATABASE_URL=postgres:\/\/localhost\/loja$/m);
    assert.ok(docker.containers().length > 0);
  },
);

test("com container, criar da rodada também aloca", { skip: PULAR_DOCKER_FALSO_NO_WINDOWS }, async () => {
  const { banco, cicloDaDemanda, cicloDaRodada } = await cenarioComContainer();
  await cicloDaDemanda().criar();
  await cicloDaRodada().criar();
  assert.deepEqual(
    listarAmbientes(banco)
      .map((a) => a.alocado_para)
      .sort(),
    ["I-1", "I-1.R1"],
  );
});

test("limpar com pendência não devolve o container ao conjunto", { skip: PULAR_DOCKER_FALSO_NO_WINDOWS }, async () => {
  const { banco, cicloDaDemanda } = await cenarioComContainer();
  await cicloDaDemanda().criar();
  const resultado = await cicloDaDemanda().limpar(["desconhecido:x"]);
  assert.deepEqual(resultado.pendentes, ["desconhecido:x"]);
  assert.equal(listarAmbientes(banco)[0]?.estado, "alocado");
});

test(
  "sem conjunto (host local) ou sem imagem no Projeto o docker nunca é chamado",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { c, docker, banco, cicloDaDemanda, cicloDaDemandaNoHostLocal } = await cenarioComContainer();
    const chamadasDaSubida = docker.registro().length;
    await cicloDaDemanda(c.projeto).criar();
    await cicloDaDemanda(c.projeto).limpar();
    const hostLocal = cicloDaDemandaNoHostLocal();
    await hostLocal.criar();
    await hostLocal.limpar();
    assert.deepEqual(docker.registro().slice(chamadasDaSubida), []);
    assert.deepEqual(listarAmbientes(banco), []);
  },
);

test(
  "devolverAmbiente elimina o container, mantém a worktree intacta e a próxima alocação cria outro",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { c, banco, docker, cicloDaDemanda } = await cenarioComContainer();
    const { pasta } = await cicloDaDemanda().criar();
    const [original] = listarAmbientes(banco);
    assert.ok(original);
    for (const tipo of ["sessoes", "execucoes"]) {
      const pastaDoProcesso = join(c.raiz, "ambientes", original.id, tipo, "processo-1");
      mkdirSync(pastaDoProcesso, { recursive: true });
      writeFileSync(join(pastaDoProcesso, "registro"), tipo);
    }
    const ciclo = cicloDaDemanda();
    await ciclo.devolverAmbiente();
    assert.deepEqual(listarAmbientes(banco), []);
    const devolvido = banco.prepare("SELECT estado, alocado_para FROM ambiente WHERE id = ?").get(original.id);
    assert.equal(devolvido?.estado, "eliminado");
    assert.equal(devolvido.alocado_para, null);
    assert.deepEqual(docker.containers(), []);
    assert.ok(existsSync(pasta));
    for (const tipo of ["sessoes", "execucoes"]) {
      assert.equal(readFileSync(join(c.raiz, "espacos", "I-1", tipo, "processo-1", "registro"), "utf8"), tipo);
      assert.equal(existsSync(join(c.raiz, "ambientes", original.id, tipo, "processo-1")), false);
    }
    assert.equal(ciclo.ambiente.id, "host_local");
    await cicloDaDemanda().criar();
    const [novo] = listarAmbientes(banco);
    assert.ok(novo);
    assert.equal(novo.estado, "alocado");
    assert.notEqual(novo.container_id, original.container_id);
    assert.ok(novo.criado_em > original.criado_em);
    for (const tipo of ["sessoes", "execucoes"])
      assert.equal(existsSync(join(c.raiz, "ambientes", novo.id, tipo, "processo-1")), false);
    assert.deepEqual(
      docker.containers().map(({ id }) => id),
      [novo.container_id],
    );
  },
);

test(
  "devolver o Ambiente do Espaço da demanda não afeta o Ambiente da rodada em curso",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { banco, cicloDaDemanda, cicloDaRodada } = await cenarioComContainer();
    await cicloDaDemanda().criar();
    await cicloDaRodada().criar();
    await cicloDaDemanda().devolverAmbiente();
    const porOcupante = new Map(listarAmbientes(banco).map((a) => [a.alocado_para, a.estado]));
    assert.equal(porOcupante.get("I-1.R1"), "alocado");
    assert.equal(porOcupante.size, 1);
    assert.equal(banco.prepare("SELECT estado FROM ambiente WHERE estado = 'eliminado'").get()?.estado, "eliminado");
  },
);

test(
  "limpar cria outro Ambiente quando o Espaço devolveu o dele e o elimina ao fim",
  { skip: PULAR_DOCKER_FALSO_NO_WINDOWS },
  async () => {
    const { banco, docker, cicloDaDemanda } = await cenarioComContainer();
    await cicloDaDemanda().criar();
    await cicloDaDemanda().devolverAmbiente();
    await cicloDaDemanda().limpar();
    assert.deepEqual(listarAmbientes(banco), []);
    const eliminados = banco.prepare("SELECT container_id, estado FROM ambiente ORDER BY rowid").all();
    assert.equal(eliminados.length, 2);
    assert.notEqual(eliminados[0]?.container_id, eliminados[1]?.container_id);
    assert.deepEqual(
      eliminados.map(({ estado }) => estado),
      ["eliminado", "eliminado"],
    );
    assert.deepEqual(docker.containers(), []);
  },
);
