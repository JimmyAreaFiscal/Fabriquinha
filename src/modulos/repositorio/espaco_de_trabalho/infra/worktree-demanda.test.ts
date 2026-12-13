import assert from "node:assert/strict";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { test } from "node:test";
import { branchDemanda, branchRodada } from "../nucleo/nome_do_espaco.ts";
import { ErroDeRegra } from "../../../../shared/nucleo/erros.ts";
import {
  criarRepositorioDeTeste,
  commitarArquivo,
  rodarGit as git,
} from "../../../../../apoio-testes/repositorio_de_teste.ts";
import {
  atualizarWorktreeDemandaComBase,
  caminhoDaWorktreeDemanda,
  caminhoDaWorktreeRodada,
  garantirWorktreeDemanda,
  garantirWorktreeDemandaDizendoSeBuscouBase,
} from "./worktree-demanda.ts";
import { podarWorktreesNoCore } from "./worktree.ts";
import { PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA } from "../../../../shared/infra/isolamento_do_ambiente.ts";
import { AmbienteHostLocal } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  comandoQueAcrescentaAoArquivo,
  comandoQueEscreveArquivo,
  comandoQueEscreveTextoNaSaida,
  comandoQueSaiComCodigo,
} from "../../../comandos_de_shell_para_teste.ts";

const ambiente = new AmbienteHostLocal();

const branch = branchDemanda("D-1");
const chave = `branch.${branch}.fabriquinha`;
type Cenario = ReturnType<typeof criarRepositorioDeTeste>;
const caminho = (c: Cenario) => caminhoDaWorktreeDemanda(c.raiz, c.projeto.nome, "D-1");
const garantir = (c: Cenario) => garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "D-1", c.log);
const marca = (pasta: string) =>
  git(pasta, "rev-parse", "--path-format=absolute", "--git-path", "fabriquinha-preparada");

test("nomes, caminhos absolutos irmãos e identidades inválidas antes de I/O", async () => {
  assert.equal(branch, "fabriquinha/D-1");
  assert.equal(branchRodada("D-1", 2), "fabriquinha/D-1-2");
  assert.equal(caminhoDaWorktreeDemanda("/r", "loja", "D-1"), resolve("/r", "worktrees", "loja", "D-1", "demanda"));
  assert.equal(
    caminhoDaWorktreeRodada("/r", "loja", { demanda_id: "D-1", rodada_id: 2 }),
    resolve("/r", "worktrees", "loja", "D-1", "rodadas", "2"),
  );
  for (const id of ["../D-1", "D-0", "D-1/../../x", "D-1-2", ""]) {
    assert.throws(() => caminhoDaWorktreeDemanda("/inexistente", "loja", id), ErroDeRegra);
    assert.throws(() => caminhoDaWorktreeRodada("/r", "loja", { demanda_id: id, rodada_id: 1 }), ErroDeRegra);
    const c = criarRepositorioDeTeste();
    await assert.rejects(garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, id, c.log), ErroDeRegra);
    assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
    assert.equal(existsSync(join(c.raiz, "worktrees")), false);
  }
  for (const nome of ["../loja", ".", "loja/x"]) {
    const c = criarRepositorioDeTeste();
    await assert.rejects(garantirWorktreeDemanda(ambiente, c.raiz, { ...c.projeto, nome }, "D-1", c.log), ErroDeRegra);
  }
  for (const rodada_id of [0, -1, 1.5, NaN]) {
    assert.throws(() => caminhoDaWorktreeRodada("/r", "loja", { demanda_id: "D-1", rodada_id }), ErroDeRegra);
  }
});

test("base configurada atualizada no origin, preparação em ordem e idempotência", async () => {
  const primeiraPreparacao = `${comandoQueEscreveArquivo("ordem", "um")}; ${comandoQueEscreveTextoNaSaida("primeira")}`;
  const segundaPreparacao = comandoQueAcrescentaAoArquivo("ordem", "dois");
  const c = criarRepositorioDeTeste([primeiraPreparacao, segundaPreparacao]);
  const outro = join(c.dir, "outro");
  git(c.dir, "clone", "-q", "-b", "integracao", c.bare, outro);
  const sha = commitarArquivo(outro, "remoto.txt", "remoto");
  git(outro, "push", "-q", "origin", "integracao");
  const p = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "D-1", c.log);
  assert.equal(git(p, "rev-parse", "HEAD"), sha);
  assert.equal(git(c.repo, "config", "--get", chave), `demanda:${p}`);
  assert.equal(readFileSync(join(p, "ordem"), "utf8"), "umdois");
  const log = readFileSync(c.log, "utf8").replaceAll("\r\n", "\n");
  const posicoesNoLog = [`preparação: ${primeiraPreparacao}`, "primeira\n", `preparação: ${segundaPreparacao}`].map(
    (trecho) => log.indexOf(trecho),
  );
  assert.ok(posicoesNoLog.every((posicao) => posicao >= 0));
  assert.deepEqual(
    posicoesNoLog,
    posicoesNoLog.toSorted((a, b) => a - b),
  );
  assert.equal(existsSync(marca(p)), true);
  assert.equal(existsSync(join(p, "fabriquinha-preparada")), false);
  git(c.repo, "remote", "remove", "origin");
  assert.equal(await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "D-1", c.log), p);
  assert.equal(readFileSync(join(p, "ordem"), "utf8"), "umdois");
});

test("sem partida, a branch nasce de origin/<base> e devolve esse commit (CA-10)", async () => {
  const c = criarRepositorioDeTeste();
  const criada = await garantirWorktreeDemandaDizendoSeBuscouBase(ambiente, c.raiz, c.projeto, "D-1", c.log);
  assert.equal(criada.commitDePartida, git(c.repo, "rev-parse", "refs/remotes/origin/integracao"));
  assert.equal(git(criada.caminho, "rev-parse", "HEAD"), criada.commitDePartida);
  const repetida = await garantirWorktreeDemandaDizendoSeBuscouBase(ambiente, c.raiz, c.projeto, "D-1", c.log);
  assert.equal(repetida.commitDePartida, undefined);
});

test("com partida, a branch nasce da ponta da branch da predecessora naquele momento (CA-3, CA-5)", async () => {
  const c = criarRepositorioDeTeste();
  const predecessora = await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, "D-1", c.log);
  const pontaDaPredecessora = commitarArquivo(predecessora, "predecessora.txt", "p");
  const criada = await garantirWorktreeDemandaDizendoSeBuscouBase(
    ambiente,
    c.raiz,
    c.projeto,
    "D-2",
    c.log,
    branchDemanda("D-1"),
  );
  assert.equal(criada.commitDePartida, pontaDaPredecessora);
  commitarArquivo(predecessora, "depois.txt", "d");
  commitarArquivo(criada.caminho, "dependente.txt", "x");
  assert.equal(git(c.repo, "merge-base", branchDemanda("D-1"), branchDemanda("D-2")), pontaDaPredecessora);
  assert.equal(existsSync(join(criada.caminho, "predecessora.txt")), true);
  assert.equal(existsSync(join(criada.caminho, "depois.txt")), false);
});

test("partida que não existe é recusada sem criar a branch", async () => {
  const c = criarRepositorioDeTeste();
  await assert.rejects(
    garantirWorktreeDemandaDizendoSeBuscouBase(ambiente, c.raiz, c.projeto, "D-2", c.log, "fabriquinha/D-9"),
  );
  assert.equal(git(c.repo, "for-each-ref", "refs/heads/fabriquinha/D-2"), "");
});

test("base configurável com namespace é preservada na refspec", async () => {
  const c = criarRepositorioDeTeste([], "release/entrega");
  const p = await garantir(c);
  assert.equal(git(p, "rev-parse", "HEAD"), git(c.repo, "rev-parse", "origin/release/entrega"));
  assert.equal(git(c.repo, "branch", "--list", "main"), "");
});

test("pasta removida fisicamente: prune, commits conservados e preparação refeita", async () => {
  const c = criarRepositorioDeTeste([comandoQueAcrescentaAoArquivo("preparado", "x")]);
  const p = await garantir(c);
  const sha = commitarArquivo(p, "trabalho.txt", "não perder");
  const antiga = marca(p);
  rmSync(p, { recursive: true });
  git(c.repo, "remote", "remove", "origin");
  assert.equal(await garantir(c), p);
  assert.equal(git(p, "rev-parse", "HEAD"), sha);
  assert.equal(readFileSync(join(p, "trabalho.txt"), "utf8"), "não perder");
  assert.equal(readFileSync(join(p, "preparado"), "utf8"), "x");
  assert.equal(existsSync(antiga), true);
  assert.equal(readFileSync(c.log, "utf8").match(/preparação:/g)?.length, 2);
});

test("falha de preparação não marca, interrompe comandos e permite retry sem fetch", async () => {
  const falhaComCodigo7 = `${comandoQueEscreveTextoNaSaida("falha")}; ${comandoQueSaiComCodigo(7)}`;
  const c = criarRepositorioDeTeste([falhaComCodigo7, comandoQueEscreveArquivo("nao-executar", "")]);
  await assert.rejects(garantir(c), /preparação.*código 7/);
  assert.equal(existsSync(marca(caminho(c))), false);
  assert.equal(existsSync(join(caminho(c), "nao-executar")), false);
  c.projeto.verificacoes.preparacao = [comandoQueEscreveArquivo("pronto", "recuperado")];
  git(c.repo, "remote", "remove", "origin");
  await garantir(c);
  assert.equal(existsSync(marca(caminho(c))), true);
  assert.equal(readFileSync(join(caminho(c), "pronto"), "utf8"), "recuperado");
});

test("branches alheias, marcas legadas/de outra raiz e config órfã são intocadas", async () => {
  for (const posse of ["", "legada 2026-01-01", "demanda:/outra/raiz", "rodada:/outra/raiz"]) {
    const c = criarRepositorioDeTeste();
    git(c.repo, "branch", branch);
    if (posse !== "") git(c.repo, "config", chave, posse);
    const antes = git(c.repo, "rev-parse", branch);
    await assert.rejects(garantir(c), /não pertence/);
    assert.equal(git(c.repo, "rev-parse", branch), antes);
    assert.equal(git(c.repo, "config", "--default", "", "--get", chave), posse);
    assert.equal(existsSync(caminho(c)), false);
  }
  const c = criarRepositorioDeTeste();
  git(c.repo, "config", chave, "outro dono sem branch");
  await assert.rejects(garantir(c), /não pertence/);
  assert.equal(git(c.repo, "config", "--get", chave), "outro dono sem branch");
  assert.equal(git(c.repo, "for-each-ref", "--format=%(refname)", `refs/heads/${branch}`), "");
});

test("colisão de prefixo de ref não faz uma branch inexistente parecer existente", async () => {
  const c = criarRepositorioDeTeste();
  git(c.repo, "branch", `${branch}-2`);
  const antes = git(c.repo, "rev-parse", `${branch}-2`);
  await garantir(c);
  assert.equal(git(c.repo, "rev-parse", `${branch}-2`), antes);
});

test("ref descendente ocupa o namespace, mas não é adotada como a ref exata", async () => {
  const c = criarRepositorioDeTeste();
  const descendente = `${branch}/humana`;
  git(c.repo, "branch", descendente);
  const sha = git(c.repo, "rev-parse", descendente);
  git(c.repo, "remote", "remove", "origin");
  await assert.rejects(garantir(c), /outra branch ocupa o prefixo/);
  assert.equal(git(c.repo, "rev-parse", descendente), sha);
  assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
  assert.equal(existsSync(caminho(c)), false);
});

test("recusa symlinks (inclusive quebrados), arquivo e pasta ocupada antes do fetch", async () => {
  for (const tipo of ["link", "quebrado", "arquivo", "pasta", "ancestral"]) {
    const c = criarRepositorioDeTeste();
    const p = caminho(c);
    mkdirSync(dirname(p), { recursive: true });
    const destino = join(c.dir, "dados");
    mkdirSync(destino);
    writeFileSync(join(destino, "preservar"), "dados");
    if (tipo === "link") symlinkSync(destino, p, "junction");
    if (tipo === "quebrado") symlinkSync(join(c.dir, "ausente"), p, "junction");
    if (tipo === "arquivo") writeFileSync(p, "não remover");
    if (tipo === "pasta") mkdirSync(p);
    if (tipo === "ancestral") {
      rmSync(join(c.raiz, "worktrees"), { recursive: true });
      symlinkSync(destino, join(c.raiz, "worktrees"), "junction");
    }
    git(c.repo, "remote", "remove", "origin");
    await assert.rejects(garantir(c), /indevido|ocupado/);
    assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
    assert.equal(readFileSync(join(destino, "preservar"), "utf8"), "dados");
  }
});

test("checkout de outra branch ou outro repositório não é adotado", async () => {
  for (const estrangeiro of [false, true]) {
    const c = criarRepositorioDeTeste();
    const p = await garantir(c);
    if (estrangeiro) {
      git(c.repo, "worktree", "remove", p);
      const outro = criarRepositorioDeTeste();
      git(outro.repo, "worktree", "add", "-b", branch, p);
    } else {
      git(p, "checkout", "-b", "humana");
    }
    writeFileSync(join(p, "dados"), "intacto");
    await assert.rejects(garantir(c), /checkout indevido/);
    assert.equal(readFileSync(join(p, "dados"), "utf8"), "intacto");
  }
});

test("branch própria em outro caminho é rejeitada, mesmo se a pasta registrada sumiu", async () => {
  for (const ausente of [false, true]) {
    const c = criarRepositorioDeTeste();
    const p = await garantir(c);
    const outro = join(c.dir, "movida");
    git(c.repo, "worktree", "move", p, outro);
    if (ausente) rmSync(outro, { recursive: true });
    await assert.rejects(garantir(c), /branch já usada/);
    assert.equal(existsSync(p), false);
  }
});

test("recusa worktrees ancestrais/descendentes registradas ou estrangeiras no disco", async () => {
  for (const estrangeiro of [false, true]) {
    for (const ancestral of [false, true]) {
      const c = criarRepositorioDeTeste();
      const repo = estrangeiro ? criarRepositorioDeTeste().repo : c.repo;
      const p = caminho(c);
      const ocupada = ancestral ? dirname(p) : join(p, "filho", "checkout");
      git(repo, "worktree", "add", "-b", "humana", ocupada);
      writeFileSync(join(ocupada, "dados"), "intacto");
      git(c.repo, "remote", "remove", "origin");
      await assert.rejects(garantir(c), /ancestral|descendente|aninhada/);
      assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
      assert.equal(readFileSync(join(ocupada, "dados"), "utf8"), "intacto");
    }
  }
  const c = criarRepositorioDeTeste();
  const p = join(caminho(c), "ausente");
  git(c.repo, "worktree", "add", "-b", "humana", p);
  rmSync(caminho(c), { recursive: true });
  await assert.rejects(garantir(c), /aninhada/);
});

test("links internos da preparação são conservados e não seguidos na inspeção", async () => {
  const c = criarRepositorioDeTeste();
  const p = await garantir(c);
  mkdirSync(join(p, "pasta"));
  symlinkSync(c.repo, join(p, "pasta", "link"), "junction");
  assert.equal(await garantir(c), p);
  assert.equal(existsSync(join(p, "pasta", "link", "base.txt")), true);
});

test("registro de outra branch no destino ausente é rejeitado antes de fetch/config", async () => {
  const c = criarRepositorioDeTeste();
  const p = caminho(c);
  git(c.repo, "worktree", "add", "-b", "humana", p);
  rmSync(p, { recursive: true });
  git(c.repo, "remote", "remove", "origin");
  await assert.rejects(garantir(c), /checkout indevido registrado/);
  assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
  assert.equal(git(c.repo, "for-each-ref", "--format=%(refname)", `refs/heads/${branch}`), "");
});

test("erro Git operacional vira ErroDeRegra sem posse nem ref", async () => {
  const c = criarRepositorioDeTeste();
  git(c.repo, "remote", "set-url", "origin", join(c.dir, "inexistente"));
  await assert.rejects(
    garantir(c),
    (erro: unknown) => erro instanceof ErroDeRegra && /git fetch.*falhou/.test(erro.message),
  );
  assert.equal(git(c.repo, "config", "--default", "", "--get", chave), "");
  assert.equal(existsSync(caminho(c)), false);
});

test("o git local da worktree roda no Ambiente e o fetch, que precisa de credenciais, roda no core", async () => {
  const c = criarRepositorioDeTeste();
  const argumentosNoAmbiente: string[][] = [];
  const ambienteQueRegistra = Object.create(ambiente) as AmbienteHostLocal;
  ambienteQueRegistra.executar = (comando) => {
    if (comando.programa === "git") argumentosNoAmbiente.push(comando.argumentos);
    return ambiente.executar(comando);
  };
  const pasta = await garantirWorktreeDemanda(ambienteQueRegistra, c.raiz, c.projeto, "D-1", c.log);
  const subcomandosNoAmbiente = argumentosNoAmbiente.map((argumentos) => argumentos[4]);
  assert.ok(subcomandosNoAmbiente.includes("worktree"));
  assert.ok(argumentosNoAmbiente.some((argumentos) => argumentos.includes("add") && argumentos.includes(pasta)));
  assert.ok(subcomandosNoAmbiente.includes("rev-parse"));
  for (const subcomandoDeRede of ["fetch", "push", "ls-remote"]) {
    assert.ok(!argumentosNoAmbiente.some((argumentos) => argumentos.includes(subcomandoDeRede)));
  }
  assert.equal(git(pasta, "rev-parse", "HEAD"), git(c.repo, "rev-parse", "origin/integracao"));
});

test("no Ambiente que não escreve em todo o .git o core cria a worktree e deixa a pasta administrativa dela na pasta que o Ambiente escreve, com um link em worktrees", async () => {
  const c = criarRepositorioDeTeste();
  const ambienteContainer = Object.create(ambiente, {
    escreveEmTodoOGitDoClone: { value: false },
  }) as AmbienteHostLocal;
  const comandosGitNoAmbiente: string[][] = [];
  ambienteContainer.executar = (comando) => {
    if (comando.programa === "git") comandosGitNoAmbiente.push(comando.argumentos);
    return ambiente.executar(comando);
  };
  const pasta = await garantirWorktreeDemanda(ambienteContainer, c.raiz, c.projeto, "D-1", c.log);

  assert.ok(!comandosGitNoAmbiente.some((argumentos) => argumentos.includes("add")), "o `worktree add` é do core");
  const entrada = join(c.repo, ".git", "worktrees", "demanda");
  assert.ok(lstatSync(entrada).isSymbolicLink());
  assert.ok(existsSync(join(c.repo, ".git", PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA, "demanda", "HEAD")));
  assert.equal(git(pasta, "status", "--porcelain"), "");
  assert.match(git(c.repo, "worktree", "list"), /demanda/);

  rmSync(dirname(pasta), { recursive: true });
  await podarWorktreesNoCore(c.repo);
  assert.ok(!existsSync(entrada));
  assert.deepEqual(readdirSync(join(c.repo, ".git", PASTA_DAS_ENTRADAS_DE_WORKTREE_DA_FABRIQUINHA)), []);
});

const atualizarComBase = (c: Cenario) => atualizarWorktreeDemandaComBase(ambiente, c.raiz, c.projeto, "D-1", c.log);
function avancarBaseNoOrigin(c: Cenario, arquivo: string, conteudo: string): string {
  const outro = join(c.dir, `outro-${arquivo}`);
  git(c.dir, "clone", "-q", "-b", c.projeto.branch_base, c.bare, outro);
  const sha = commitarArquivo(outro, arquivo, conteudo);
  git(outro, "push", "-q", "origin", c.projeto.branch_base);
  return sha;
}

test("atualizar a demanda com a base já contida não muda a branch nem empurra", async () => {
  const c = criarRepositorioDeTeste();
  const pasta = await garantir(c);
  const ponta = commitarArquivo(pasta, "demanda.txt", "d\n");
  assert.deepEqual(await atualizarComBase(c), { status: "sem_alteracao" });
  assert.equal(git(pasta, "rev-parse", "HEAD"), ponta);
  assert.equal(git(c.bare, "branch", "--list", branch), "");
});

test("atualizar a demanda sem conflito faz o merge da base, empurra e devolve o SHA do commit", async () => {
  const c = criarRepositorioDeTeste([comandoQueAcrescentaAoArquivo("preparacoes", "x")]);
  writeFileSync(join(c.repo, ".git", "info", "exclude"), "preparacoes\n");
  const pasta = await garantir(c);
  git(pasta, "push", "-q", "origin", `${branch}:${branch}`);
  commitarArquivo(pasta, "demanda.txt", "d\n");
  git(pasta, "push", "-q", "origin", branch);
  avancarBaseNoOrigin(c, "base2.txt", "b2\n");
  const resultado = await atualizarComBase(c);
  const merge = git(pasta, "rev-parse", "HEAD");
  assert.deepEqual(resultado, { status: "atualizada", commitDoMerge: merge });
  assert.equal(git(pasta, "rev-list", "--parents", "-n", "1", "HEAD").split(" ").length, 3);
  assert.equal(readFileSync(join(pasta, "base2.txt"), "utf8"), "b2\n");
  assert.equal(git(c.bare, "rev-parse", `refs/heads/${branch}`), merge);
  assert.equal(git(pasta, "status", "--porcelain"), "");
  assert.equal(readFileSync(join(pasta, "preparacoes"), "utf8"), "xx");
  assert.deepEqual(await atualizarComBase(c), { status: "sem_alteracao" });
});

test("atualizar a demanda com conflito aborta o merge, deixa a worktree limpa e devolve os arquivos", async () => {
  const c = criarRepositorioDeTeste();
  const pasta = await garantir(c);
  const ponta = commitarArquivo(pasta, "base.txt", "demanda\n");
  avancarBaseNoOrigin(c, "base.txt", "outro\n");
  assert.deepEqual(await atualizarComBase(c), { status: "conflito", arquivos: ["base.txt"] });
  assert.equal(git(pasta, "rev-parse", "HEAD"), ponta);
  assert.equal(git(pasta, "status", "--porcelain"), "");
  assert.equal(existsSync(git(pasta, "rev-parse", "--path-format=absolute", "--git-path", "MERGE_HEAD")), false);
});

test("atualizar a demanda com a hospedagem fora do ar falha sem mexer na branch", async () => {
  const c = criarRepositorioDeTeste();
  const pasta = await garantir(c);
  const ponta = git(pasta, "rev-parse", "HEAD");
  git(c.repo, "remote", "set-url", "origin", join(c.dir, "inexistente.git"));
  await assert.rejects(atualizarComBase(c), ErroDeRegra);
  assert.equal(git(pasta, "rev-parse", "HEAD"), ponta);
});

test("atualizar a demanda desfaz o merge local quando o push falha, para a próxima tentativa refazê-lo", async () => {
  const c = criarRepositorioDeTeste();
  const pasta = await garantir(c);
  const ponta = commitarArquivo(pasta, "demanda.txt", "d\n");
  avancarBaseNoOrigin(c, "base2.txt", "b2\n");
  git(c.repo, "remote", "set-url", "--push", "origin", join(c.dir, "inexistente.git"));
  await assert.rejects(atualizarComBase(c), ErroDeRegra);
  assert.equal(git(pasta, "rev-parse", "HEAD"), ponta);
  assert.equal(git(pasta, "status", "--porcelain"), "");
  git(c.repo, "remote", "set-url", "--push", "origin", c.bare);
  assert.equal((await atualizarComBase(c)).status, "atualizada");
});

test("atualizar a demanda sem worktree ou com alterações pendentes recusa", async () => {
  const c = criarRepositorioDeTeste();
  await assert.rejects(atualizarComBase(c), ErroDeRegra);
  const pasta = await garantir(c);
  writeFileSync(join(pasta, "sujo.txt"), "x");
  await assert.rejects(atualizarComBase(c), ErroDeRegra);
});
