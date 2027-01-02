import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { syncBuiltinESMExports } from "node:module";
import { after, test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { ErroDeRegra, ErroExterno } from "../../../../shared/nucleo/erros.ts";
import { relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { naFilaDoProjeto } from "../../git/publico.ts";
import { integrarPR, lerLogDoCheckFalho, lerPR, PADROES_DA_ESPERA_DO_PR, publicarPRDe, verificarPR } from "./pr.ts";

type PlataformaDoPR = Parameters<typeof publicarPRDe>[0];
type PRDaPlataforma = Awaited<ReturnType<PlataformaDoPR["listar"]>>[number];
type LeituraDaPlataforma = Awaited<ReturnType<PlataformaDoPR["ler"]>>;
type SituacaoDaPlataforma = Awaited<ReturnType<PlataformaDoPR["situacao"]>>;

const comentarioAberto = {
  id: "9",
  autor: "Revisora",
  texto: "troque isto",
  arquivo: "src/app.py",
  linha: 12,
  url: "https://plataforma.exemplo/pr/7#9",
};

const pastaDosTestes = realpathSync.native(mkdtempSync(join(tmpdir(), "fabriquinha-pr-")));
after(() => {
  rmSync(pastaDosTestes, { recursive: true, force: true });
});
writeFileSync(join(pastaDosTestes, "gitconfig"), "[user]\n\tname = Auditor\n\temail = auditor@exemplo.com\n");
process.env.GIT_CONFIG_GLOBAL = join(pastaDosTestes, "gitconfig");
process.env.GIT_CONFIG_NOSYSTEM = "1";

const executarGit = (pasta: string, ...argumentos: string[]) =>
  execFileSync("git", argumentos, { cwd: pasta, stdio: "pipe" }).toString().trim();
const MARCA = "<!-- fabriquinha I-1/T-6 -->";
const BRANCH = "fabriquinha/I-1";
const TITULO = "feat: A [I-1]";
const URL_DO_PR = "https://plataforma.exemplo/pr/";

function prExistente(id: string, alteracoes: Partial<PRDaPlataforma> = {}): PRDaPlataforma {
  return { id, url: `${URL_DO_PR}${id}`, estado: "aberto", corpo: MARCA, base: "main", deFork: false, ...alteracoes };
}

function criarPlataformaEmMemoria() {
  const estado = {
    prs: [] as PRDaPlataforma[],
    leituras: [] as LeituraDaPlataforma[],
    situacoes: [] as SituacaoDaPlataforma[],
    comentarios: [] as Awaited<ReturnType<PlataformaDoPR["comentariosAbertos"]>>,
    logDoCheck: "passo dos testes: falhou\n",
    causas: [] as Awaited<ReturnType<PlataformaDoPR["causaDoCheckFalho"]>>[],
    repetiveis: undefined as string[] | undefined,
    falhas: {} as Partial<Record<keyof PlataformaDoPR, Error>>,
  };
  const chamadas: { metodo: keyof PlataformaDoPR; argumentos: unknown[] }[] = [];
  function registrar(metodo: keyof PlataformaDoPR, argumentos: unknown[]) {
    chamadas.push({ metodo, argumentos: structuredClone(argumentos) });
    const falha = estado.falhas[metodo];
    if (falha) throw falha;
  }
  const plataforma: PlataformaDoPR = {
    listar(...argumentos) {
      registrar("listar", argumentos);
      return Promise.resolve(estado.prs);
    },
    criar(...argumentos) {
      registrar("criar", argumentos);
      const [, base, , , corpo] = argumentos;
      const pr = prExistente(String(estado.prs.length + 1), { base, corpo });
      estado.prs.push(pr);
      return Promise.resolve({ id: pr.id, url: pr.url });
    },
    atualizar(...argumentos) {
      registrar("atualizar", argumentos);
      const [, pr, , corpo] = argumentos;
      pr.corpo = corpo;
      return Promise.resolve({ id: pr.id, url: pr.url });
    },
    reabrir(...argumentos) {
      registrar("reabrir", argumentos);
      const pr = estado.prs.find((pr) => pr.id === argumentos[1]);
      assert.ok(pr);
      pr.estado = "aberto";
      return Promise.resolve();
    },
    ler(...argumentos) {
      registrar("ler", argumentos);
      const leitura = estado.leituras.length > 1 ? estado.leituras.shift() : estado.leituras[0];
      assert.ok(leitura, "programe a leitura da plataforma");
      return Promise.resolve(leitura);
    },
    integrar(...argumentos) {
      registrar("integrar", argumentos);
      return Promise.resolve();
    },
    situacao(...argumentos) {
      registrar("situacao", argumentos);
      const situacao = estado.situacoes.length > 1 ? estado.situacoes.shift() : estado.situacoes[0];
      assert.ok(situacao, "programe a situação da plataforma");
      return Promise.resolve(situacao);
    },
    comentariosAbertos(...argumentos) {
      registrar("comentariosAbertos", argumentos);
      return Promise.resolve(estado.comentarios);
    },
    logDoCheckFalho(...argumentos) {
      registrar("logDoCheckFalho", argumentos);
      return Promise.resolve(estado.logDoCheck);
    },
    vincularItens(...argumentos) {
      registrar("vincularItens", argumentos);
      return Promise.resolve();
    },
    causaDoCheckFalho(...argumentos) {
      registrar("causaDoCheckFalho", argumentos);
      const causa = estado.causas.length > 1 ? estado.causas.shift() : estado.causas[0];
      return Promise.resolve(causa ?? { tipo: "defeito" });
    },
    repetirChecks(...argumentos) {
      registrar("repetirChecks", argumentos);
      const [, , checks] = argumentos;
      return Promise.resolve(checks.filter((c) => estado.repetiveis?.includes(c.nome) ?? true));
    },
  };
  return { plataforma, estado, chamadas };
}

let numeroDoCenario = 0;
function cenario() {
  const pasta = join(pastaDosTestes, `cenario-${String(++numeroDoCenario)}`);
  const origin = join(pasta, "origin.git");
  const repo = join(pasta, "repo");
  const raiz = join(pasta, "raiz");
  mkdirSync(pasta);
  executarGit(pastaDosTestes, "init", "-q", "--bare", origin);
  executarGit(pastaDosTestes, "clone", "-q", origin, repo);
  executarGit(repo, "checkout", "-q", "-b", "main");
  writeFileSync(join(repo, "a.ts"), "1\n");
  executarGit(repo, "add", ".");
  executarGit(repo, "commit", "-q", "-m", "início");
  executarGit(repo, "push", "-q", "origin", "main");
  executarGit(repo, "checkout", "-q", "-b", BRANCH);
  writeFileSync(join(repo, "a.ts"), "2\n");
  executarGit(repo, "commit", "-q", "-am", "feat: a [I-1/T-3]");
  const head = executarGit(repo, "rev-parse", "HEAD");
  const projeto = { nome: "loja", raiz_git: repo };
  const falsa = criarPlataformaEmMemoria();
  const conferirCommits = (sha: string) => {
    assert.equal(sha, head);
  };
  return {
    ...falsa,
    repo,
    raiz,
    projeto,
    head,
    origin,
    noRemoto: (branch = BRANCH) =>
      executarGit(origin, "for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`),
    publicar: (
      corpo: string,
      conhecidos: string[] = [],
      conferir = conferirCommits,
      anteriores?: string[],
      itens?: number[],
    ) =>
      publicarPRDe(
        falsa.plataforma,
        raiz,
        projeto,
        { branch: BRANCH, base: "main", publicarBase: false },
        { titulo: TITULO, corpo: `${MARCA}\n${corpo}`, conhecidos, marca: MARCA, anteriores, itens },
        conferir,
      ),
  };
}

test("CA-1: publica a branch e passa à plataforma o mesmo título e corpo, incluindo a marca", async () => {
  const contexto = cenario();
  const corpo = '## Por quê\n\n`$(comando)`\nacentuação e "aspas"';
  const resultado = await contexto.publicar(corpo);

  assert.deepEqual(resultado, { id: "1", url: `${URL_DO_PR}1`, branch: BRANCH, head: contexto.head });
  assert.equal(contexto.noRemoto(), contexto.head);
  assert.equal(executarGit(contexto.repo, "rev-parse", "--abbrev-ref", `${BRANCH}@{upstream}`), `origin/${BRANCH}`);
  assert.deepEqual(contexto.chamadas, [
    { metodo: "listar", argumentos: [contexto.repo, BRANCH] },
    { metodo: "criar", argumentos: [contexto.repo, "main", BRANCH, TITULO, `${MARCA}\n${corpo}`] },
  ]);
});

test("PR conhecido fechado é reaberto antes de atualizar integralmente título e corpo", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(prExistente("1", { estado: "fechado", corpo: "velho" }));

  assert.equal((await contexto.publicar("novo", ["1"])).id, "1");
  assert.deepEqual(contexto.chamadas, [
    { metodo: "listar", argumentos: [contexto.repo, BRANCH] },
    { metodo: "reabrir", argumentos: [contexto.repo, "1"] },
    {
      metodo: "atualizar",
      argumentos: [contexto.repo, prExistente("1", { corpo: "velho" }), TITULO, `${MARCA}\nnovo`],
    },
  ]);
  assert.deepEqual(contexto.estado.prs, [prExistente("1", { corpo: `${MARCA}\nnovo` })]);
});

test("PR conhecido já mergeado é devolvido sem editar título e corpo, que o Azure DevOps recusa num PR encerrado", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(prExistente("1", { estado: "mergeado", corpo: "velho" }));
  contexto.estado.falhas.atualizar = new ErroExterno(
    "TF401181: The pull request cannot be edited due to its state.",
    "confira o acesso",
  );

  assert.deepEqual(await contexto.publicar("novo", ["1"]), {
    id: "1",
    url: `${URL_DO_PR}1`,
    branch: BRANCH,
    head: contexto.head,
  });
  assert.deepEqual(contexto.chamadas, [{ metodo: "listar", argumentos: [contexto.repo, BRANCH] }]);
});

test("conferência de PR externo aberto ou mergeado recusa antes do push; fechado não barra nem é atualizado", async () => {
  const contexto = cenario();
  const externo = prExistente("1", { corpo: "criado fora" });
  contexto.estado.prs.push(externo);
  await assert.rejects(
    contexto.publicar("novo"),
    new ErroDeRegra(`PR criado fora da Fabriquinha: ${externo.url}`, "feche-o e reabra o ticket"),
  );
  assert.equal(contexto.noRemoto(), "");
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar"],
  );

  externo.estado = "mergeado";
  await assert.rejects(
    contexto.publicar("novo"),
    new ErroDeRegra(
      `PR criado fora da Fabriquinha e já mergeado: ${externo.url}`,
      "a Fabriquinha não publica sobre ele; o Auditor resolve na plataforma, revertendo o merge se o código não " +
        "devia ter entrado, e decide o destino da demanda",
    ),
  );
  assert.equal(contexto.noRemoto(), "");
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "listar"],
  );

  externo.estado = "fechado";
  assert.equal((await contexto.publicar("novo")).id, "2");
  assert.equal(contexto.noRemoto(), contexto.head);
  assert.deepEqual(externo, prExistente("1", { estado: "fechado", corpo: "criado fora" }));
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "listar", "listar", "criar"],
  );
});

test("marca não adota PR de outra base ou de outro repositório, mesmo fechado", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(
    prExistente("1", { base: "producao", estado: "fechado" }),
    prExistente("2", { deFork: true, estado: "fechado" }),
  );
  assert.equal((await contexto.publicar("nosso")).id, "3");
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "criar"],
  );
  assert.equal(contexto.estado.prs[0]?.estado, "fechado");
  assert.equal(contexto.estado.prs[1]?.estado, "fechado");
  const prDeOutroRepositorio = contexto.estado.prs[1];
  assert.ok(prDeOutroRepositorio);
  prDeOutroRepositorio.estado = "aberto";
  await assert.rejects(contexto.publicar("novo", ["3"]), /PR criado fora da Fabriquinha:.*\/2/);
});

test("PR marcado já mergeado não é adotado", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(prExistente("1", { estado: "mergeado" }));
  await assert.rejects(contexto.publicar("novo"), /PR criado fora da Fabriquinha e já mergeado/);
  assert.equal(contexto.noRemoto(), "");
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar"],
  );
});

test("o PR mergeado de um encerramento anterior não conta como PR de fora: cria um novo e não o atualiza", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(prExistente("1", { estado: "mergeado" }));
  const publicado = await contexto.publicar("novo", [], undefined, ["1"]);
  assert.notEqual(publicado.id, "1");
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "criar"],
  );
  await assert.rejects(contexto.publicar("novo", [], undefined, []), /PR criado fora da Fabriquinha e já mergeado/);
});

test("o último conhecido vence a ordem da listagem e um PR mais novo com a marca", async () => {
  const contexto = cenario();
  contexto.estado.prs.push(
    prExistente("3", { corpo: `${MARCA}\nmais novo` }),
    prExistente("1", { corpo: "primeiro conhecido" }),
    prExistente("2", { corpo: "último conhecido" }),
  );
  assert.equal((await contexto.publicar("atual", ["1", "2"])).id, "2");
  assert.deepEqual(
    contexto.estado.prs.map(({ corpo }) => corpo),
    [`${MARCA}\nmais novo`, "primeiro conhecido", `${MARCA}\natual`],
  );
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "atualizar"],
  );
});

test("retomada adota o PR criado sem evidência e o reabre se fechado", async () => {
  const contexto = cenario();
  assert.equal((await contexto.publicar("antes")).id, "1");
  assert.equal((await contexto.publicar("depois")).id, "1");
  const prCriado = contexto.estado.prs[0];
  assert.ok(prCriado);
  prCriado.estado = "fechado";
  assert.equal((await contexto.publicar("final", ["id-ausente"])).id, "1");
  assert.deepEqual(contexto.estado.prs, [prExistente("1", { corpo: `${MARCA}\nfinal` })]);
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "criar", "listar", "atualizar", "listar", "reabrir", "atualizar"],
  );
});

test("os itens do pedido são vinculados ao PR criado e ao atualizado", async () => {
  const contexto = cenario();
  await contexto.publicar("novo", [], undefined, undefined, [42, 43]);
  await contexto.publicar("de novo", ["1"], undefined, undefined, [42, 43]);

  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar", "criar", "vincularItens", "listar", "atualizar", "vincularItens"],
  );
  assert.deepEqual(
    contexto.chamadas.filter(({ metodo }) => metodo === "vincularItens").map(({ argumentos }) => argumentos),
    [
      [contexto.repo, "1", [42, 43]],
      [contexto.repo, "1", [42, 43]],
    ],
  );
});

test("vínculo recusado falha a publicação, e a nova execução vincula o mesmo PR sem criar outro", async () => {
  const contexto = cenario();
  const recusa = new ErroExterno("TF401232");
  contexto.estado.falhas.vincularItens = recusa;
  await assert.rejects(contexto.publicar("corpo", [], undefined, undefined, [42]), recusa);
  delete contexto.estado.falhas.vincularItens;

  assert.equal((await contexto.publicar("corpo", [], undefined, undefined, [42])).id, "1");
  assert.equal(contexto.chamadas.filter(({ metodo }) => metodo === "criar").length, 1);
  assert.deepEqual(contexto.chamadas.at(-1), { metodo: "vincularItens", argumentos: [contexto.repo, "1", [42]] });
});

const RODADA = "fabriquinha/I-206-2";
const DEMANDA = "fabriquinha/I-206";
const MARCA_RODADA = "<!-- fabriquinha I-206.T7 -->";

function cenarioRodada() {
  const contexto = cenario();
  executarGit(contexto.repo, "branch", DEMANDA, "main");
  executarGit(contexto.repo, "branch", "-m", BRANCH, RODADA);
  return {
    ...contexto,
    publicarRodada: (conferir: (head: string) => void | Promise<void>, publicarBase = true) =>
      publicarPRDe(
        contexto.plataforma,
        contexto.raiz,
        contexto.projeto,
        { branch: RODADA, base: DEMANDA, publicarBase },
        { titulo: "feat: R [I-206.R2]", corpo: `${MARCA_RODADA}\ncorpo`, conhecidos: [], marca: MARCA_RODADA },
        conferir,
      ),
  };
}

test("alvo da rodada publica a base da demanda antes da rodada e cria para ela, não para main", async () => {
  const contexto = cenarioRodada();
  const conferidos: string[] = [];
  const resultado = await contexto.publicarRodada((head) => {
    conferidos.push(head);
    assert.equal(contexto.noRemoto(RODADA), "");
    assert.equal(contexto.noRemoto(DEMANDA), "");
  });
  assert.deepEqual(resultado, { id: "1", url: `${URL_DO_PR}1`, branch: RODADA, head: contexto.head });
  assert.deepEqual(conferidos, [contexto.head]);
  assert.equal(contexto.noRemoto(RODADA), contexto.head);
  assert.equal(contexto.noRemoto(DEMANDA), executarGit(contexto.repo, "rev-parse", "main"));
  assert.deepEqual(contexto.chamadas, [
    { metodo: "listar", argumentos: [contexto.repo, RODADA] },
    { metodo: "criar", argumentos: [contexto.repo, DEMANDA, RODADA, "feat: R [I-206.R2]", `${MARCA_RODADA}\ncorpo`] },
  ]);
});

test("sem publicarBase não publica a demanda e adota o PR marcado para a base da rodada", async () => {
  const contexto = cenarioRodada();
  contexto.estado.prs.push(prExistente("1", { base: DEMANDA, corpo: `${MARCA_RODADA}\nantes` }));
  assert.equal((await contexto.publicarRodada(() => undefined, false)).id, "1");
  assert.equal(contexto.noRemoto(DEMANDA), "");
  assert.equal(contexto.noRemoto(RODADA), contexto.head);
  assert.deepEqual(contexto.chamadas.at(-1), {
    metodo: "atualizar",
    argumentos: [
      contexto.repo,
      prExistente("1", { base: DEMANDA, corpo: `${MARCA_RODADA}\nantes` }),
      "feat: R [I-206.R2]",
      `${MARCA_RODADA}\ncorpo`,
    ],
  });
});

test("conferirCommits recusa antes de ambos os pushes e de criar ou alterar PR", async () => {
  const contexto = cenarioRodada();
  await assert.rejects(
    contexto.publicarRodada(async (head) => {
      assert.equal(head, contexto.head);
      await Promise.resolve();
      throw new ErroDeRegra("commit solto", "desfaça");
    }),
    new ErroDeRegra("commit solto", "desfaça"),
  );
  assert.equal(contexto.noRemoto(RODADA), "");
  assert.equal(contexto.noRemoto(DEMANDA), "");
  assert.deepEqual(contexto.estado.prs, []);
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar"],
  );
});

test("publicação aguarda a fila Git do projeto antes da conferência e do push", async () => {
  const contexto = cenario();
  const bloqueio = Promise.withResolvers<undefined>();
  const entrouNaFila = Promise.withResolvers<undefined>();
  const ocupacao = naFilaDoProjeto(contexto.raiz, contexto.projeto.nome, async () => {
    entrouNaFila.resolve(undefined);
    await bloqueio.promise;
  });
  await entrouNaFila.promise;
  let conferiu = false;
  const publicacao = contexto.publicar("corpo", [], () => {
    conferiu = true;
  });
  try {
    await Promise.resolve();
    assert.equal(conferiu, false);
    assert.equal(contexto.noRemoto(), "");
    assert.deepEqual(
      contexto.chamadas.map(({ metodo }) => metodo),
      ["listar"],
    );
  } finally {
    bloqueio.resolve(undefined);
    await ocupacao;
    await publicacao;
  }
  assert.equal(conferiu, true);
  assert.equal(contexto.noRemoto(), contexto.head);
});

test("falha do push impede criar o PR e preserva o erro do Git", async () => {
  const contexto = cenario();
  executarGit(contexto.repo, "remote", "set-url", "origin", join(pastaDosTestes, "inexistente.git"));
  await assert.rejects(contexto.publicar("corpo"), (erro: unknown) => {
    assert.ok(erro instanceof ErroDeRegra);
    assert.match(erro.message, /git push -u origin .* falhou/);
    return true;
  });
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["listar"],
  );
});

test("falha da plataforma ao listar impede push; falha ao criar vem depois do push", async () => {
  const contexto = cenario();
  const falha = new ErroExterno("plataforma indisponível", "tente de novo");
  contexto.estado.falhas.listar = falha;
  await assert.rejects(contexto.publicar("corpo"), (erro: unknown) => erro === falha);
  assert.equal(contexto.noRemoto(), "");
  delete contexto.estado.falhas.listar;
  contexto.estado.falhas.criar = falha;
  await assert.rejects(contexto.publicar("corpo"), (erro: unknown) => erro === falha);
  assert.equal(contexto.noRemoto(), contexto.head);
  assert.deepEqual(contexto.estado.prs, []);
});

const projetoDeLeitura = { raiz_git: pastaDosTestes };
const leituraAberta: LeituraDaPlataforma = { estado: "aberto", url: `${URL_DO_PR}7` };
const leituraMergeada: LeituraDaPlataforma = {
  estado: "mergeado",
  url: `${URL_DO_PR}7`,
  mergeadoEm: "2026-01-02T03:04:05.000Z",
  mergeSha: "sha-da-releitura",
};
const leituraMergeadaSemSha: LeituraDaPlataforma = { estado: "mergeado", url: `${URL_DO_PR}7` };

test("lerPR repassa os estados e metadados da plataforma com lidoEm do relógio fixo", async () => {
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta, leituraMergeada, { estado: "fechado", url: `${URL_DO_PR}7` });
  for (const leitura of [...estado.leituras]) {
    assert.deepEqual(await lerPR(plataforma, projetoDeLeitura, "7", relogioFixo("2026-02-03T04:05:06.000Z")), {
      ...leitura,
      lidoEm: "2026-02-03T04:05:06.000Z",
    });
  }
  assert.deepEqual(
    chamadas,
    Array.from({ length: 3 }, () => ({ metodo: "ler", argumentos: [pastaDosTestes, "7"] })),
  );
});

test("lerPR usa o relógio do sistema por padrão e propaga falha da plataforma", async (teste) => {
  teste.mock.timers.enable({ apis: ["Date"], now: new Date("2026-02-03T04:05:06.000Z") });
  const { plataforma, estado } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta);
  assert.deepEqual(await lerPR(plataforma, projetoDeLeitura, "7"), {
    ...leituraAberta,
    lidoEm: "2026-02-03T04:05:06.000Z",
  });
  const falha = new ErroExterno("não leu", "tente de novo");
  estado.falhas.ler = falha;
  await assert.rejects(lerPR(plataforma, projetoDeLeitura, "7"), (erro: unknown) => erro === falha);
});

test("integrarPR pede integração à plataforma e devolve o SHA confirmado pela releitura", async () => {
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta, leituraMergeada);
  assert.equal(await integrarPR(plataforma, projetoDeLeitura, "7"), "sha-da-releitura");
  assert.deepEqual(chamadas, [
    { metodo: "ler", argumentos: [pastaDosTestes, "7"] },
    { metodo: "integrar", argumentos: [pastaDosTestes, "7"] },
    { metodo: "ler", argumentos: [pastaDosTestes, "7"] },
  ]);
  assert.equal(await integrarPR(plataforma, projetoDeLeitura, "7"), "sha-da-releitura");
  assert.deepEqual(chamadas.at(-1), { metodo: "ler", argumentos: [pastaDosTestes, "7"] });
  assert.equal(chamadas.filter(({ metodo }) => metodo === "integrar").length, 1);
});

test("integrarPR propaga recusa da plataforma como ErroExterno, sem releitura", async () => {
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta);
  const falha = new ErroExterno("merge recusado", "confira o PR");
  estado.falhas.integrar = falha;
  await assert.rejects(integrarPR(plataforma, projetoDeLeitura, "7"), (erro: unknown) => erro === falha);
  assert.deepEqual(
    chamadas.map(({ metodo }) => metodo),
    ["ler", "integrar"],
  );
});

test("integrarPR exige estado mergeado e SHA na confirmação", async () => {
  for (const leitura of [leituraAberta, leituraMergeadaSemSha]) {
    const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
    estado.leituras.push(leituraAberta, leitura);
    await assert.rejects(
      integrarPR(plataforma, projetoDeLeitura, "7", { limiteMs: 20, intervaloMs: 1 }),
      new ErroExterno("a hospedagem não confirmou o merge do PR 7", "confira o PR na plataforma e tente de novo"),
    );
    assert.equal(chamadas.filter(({ metodo }) => metodo === "integrar").length, 1);
  }
});

test("integrarPR relê até a plataforma confirmar o merge, com um único pedido de integração", async () => {
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta, leituraAberta, leituraMergeadaSemSha, leituraMergeada);
  assert.equal(await integrarPR(plataforma, projetoDeLeitura, "7", { intervaloMs: 1 }), "sha-da-releitura");
  assert.deepEqual(
    chamadas.map(({ metodo }) => metodo),
    ["ler", "integrar", "ler", "ler", "ler"],
  );
});

test("integrarPR relê a cada 2 segundos e desiste passado 1 minuto", async (teste) => {
  teste.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  syncBuiltinESMExports();
  teste.after(() => {
    teste.mock.timers.reset();
    syncBuiltinESMExports();
  });
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.leituras.push(leituraAberta);
  let falha: unknown;
  const integracao = integrarPR(plataforma, projetoDeLeitura, "7").catch((erro: unknown) => {
    falha = erro;
  });
  const leituras = () => chamadas.filter(({ metodo }) => metodo === "ler").length;
  for (let intervalos = 0; intervalos < 30; intervalos++) {
    await setImmediate();
    assert.equal(leituras(), 2 + intervalos);
    assert.equal(falha, undefined);
    teste.mock.timers.tick(2_000);
  }
  await integracao;
  assert.ok(falha instanceof ErroExterno);
  assert.equal(leituras(), 32);
});

test("lerLogDoCheckFalho repassa o check completo e devolve o log sem transformá-lo", async () => {
  const { plataforma, estado, chamadas } = criarPlataformaEmMemoria();
  estado.logDoCheck = "\n  testes: falhou\n";
  const check = { nome: "testes", url: "https://plataforma.exemplo/check/8" };
  assert.equal(await lerLogDoCheckFalho(plataforma, projetoDeLeitura, "7", check), estado.logDoCheck);
  assert.deepEqual(chamadas, [{ metodo: "logDoCheckFalho", argumentos: [pastaDosTestes, "7", check] }]);
});

test("lerLogDoCheckFalho recusa log vazio ou só espaços e propaga falha da plataforma", async () => {
  const { plataforma, estado } = criarPlataformaEmMemoria();
  for (const log of ["", " \n\t"]) {
    estado.logDoCheck = log;
    await assert.rejects(
      lerLogDoCheckFalho(plataforma, projetoDeLeitura, "7", { nome: "testes" }),
      new ErroExterno(
        "a hospedagem não devolveu o log dos passos que falharam do check testes",
        "baixe o log do check pela plataforma",
      ),
    );
  }
  const falha = new ErroExterno("não baixou", "tente de novo");
  estado.falhas.logDoCheckFalho = falha;
  await assert.rejects(
    lerLogDoCheckFalho(plataforma, projetoDeLeitura, "7", { nome: "testes" }),
    (erro: unknown) => erro === falha,
  );
});

function cenarioDeVerificacao(...situacoes: SituacaoDaPlataforma[]) {
  const falsa = criarPlataformaEmMemoria();
  falsa.estado.situacoes.push(...situacoes);
  return { ...falsa, log: join(pastaDosTestes, `verificacao-${String(++numeroDoCenario)}.log`) };
}

test("verificarPR mantém padrões de 60 min, intervalo de 10 s e carência de 1 min", () => {
  assert.deepEqual(PADROES_DA_ESPERA_DO_PR, { limiteMs: 60 * 60_000, intervaloMs: 10_000, carenciaMs: 60_000 });
});

test("verificarPR devolve conflito imediatamente, mesmo com checks falhos ou em andamento", async () => {
  const contexto = cenarioDeVerificacao({
    conflito: "sim",
    checks: [
      { nome: "testes", estado: "falho" },
      { nome: "lint", estado: "andamento" },
    ],
  });
  assert.deepEqual(await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log), {
    conflito: true,
    checksFalhos: [],
    comentariosAbertos: [],
  });
  assert.deepEqual(contexto.chamadas, [{ metodo: "situacao", argumentos: [pastaDosTestes, "7"] }]);
  assert.equal(existsSync(contexto.log), false);
});

test("verificarPR sem conflito e com CI aprovada não espera nem registra log", async () => {
  const contexto = cenarioDeVerificacao({ conflito: "nao", checks: [{ nome: "testes", estado: "aprovado" }] });
  assert.deepEqual(await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, {}), {
    conflito: false,
    checksFalhos: [],
    comentariosAbertos: [],
  });
  assert.equal(contexto.chamadas.length, 1);
  assert.equal(existsSync(contexto.log), false);
});

test("verificarPR devolve só checks falhos, com nome e URL quando disponível", async () => {
  const contexto = cenarioDeVerificacao({
    conflito: "nao",
    checks: [
      { nome: "testes", estado: "falho", url: "https://plataforma.exemplo/check/8" },
      { nome: "lint", estado: "falho" },
      { nome: "tipos", estado: "aprovado" },
    ],
  });
  assert.deepEqual(await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log), {
    conflito: false,
    checksFalhos: [{ nome: "testes", url: "https://plataforma.exemplo/check/8" }, { nome: "lint" }],
    comentariosAbertos: [],
  });
});

test("verificarPR lê os comentários abertos uma vez, só depois de decidir o conflito e os checks", async () => {
  const contexto = cenarioDeVerificacao(
    { conflito: "calculando", checks: [] },
    { conflito: "nao", checks: [{ nome: "testes", estado: "andamento" }] },
    { conflito: "nao", checks: [{ nome: "testes", estado: "falho" }] },
  );
  contexto.estado.comentarios = [comentarioAberto];
  assert.deepEqual(
    await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, {
      intervaloMs: 0,
      lerComentariosAbertos: true,
    }),
    { conflito: false, checksFalhos: [{ nome: "testes" }], comentariosAbertos: [comentarioAberto] },
  );
  assert.deepEqual(
    contexto.chamadas.map(({ metodo }) => metodo),
    ["situacao", "situacao", "situacao", "causaDoCheckFalho", "comentariosAbertos"],
  );
  assert.deepEqual(contexto.chamadas.at(-1)?.argumentos, [pastaDosTestes, "7"]);
});

test("verificarPR com conflito não lê os comentários abertos", async () => {
  const contexto = cenarioDeVerificacao({ conflito: "sim", checks: [] });
  contexto.estado.falhas.comentariosAbertos = new ErroExterno("leitura recusada", "tente de novo");
  assert.deepEqual(
    await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, { lerComentariosAbertos: true }),
    { conflito: true, checksFalhos: [], comentariosAbertos: [] },
  );
  assert.equal(contexto.chamadas.length, 1);
});

test("verificarPR propaga a leitura recusada dos comentários no PR já decidido", async () => {
  const contexto = cenarioDeVerificacao({ conflito: "nao", checks: [{ nome: "testes", estado: "aprovado" }] });
  const falha = new ErroExterno("leitura recusada", "tente de novo");
  contexto.estado.falhas.comentariosAbertos = falha;
  await assert.rejects(
    verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, { lerComentariosAbertos: true }),
    (erro: unknown) => erro === falha,
  );
});

test("verificarPR espera cálculo e checks em andamento, registra cada espera e depois decide", async () => {
  const contexto = cenarioDeVerificacao(
    { conflito: "calculando", checks: [{ nome: "testes", estado: "andamento" }] },
    {
      conflito: "nao",
      checks: [
        { nome: "testes", estado: "andamento" },
        { nome: "lint", estado: "andamento" },
      ],
    },
    { conflito: "nao", checks: [{ nome: "testes", estado: "falho" }] },
  );
  assert.deepEqual(await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, { intervaloMs: 0 }), {
    conflito: false,
    checksFalhos: [{ nome: "testes" }],
    comentariosAbertos: [],
  });
  assert.equal(contexto.chamadas.filter((c) => c.metodo === "situacao").length, 3);
  const anotacoes = readFileSync(contexto.log, "utf8");
  assert.match(anotacoes, /PR 7: espera a plataforma ainda calcula o PR/);
  assert.match(anotacoes, /PR 7: espera os checks em andamento: testes, lint/);
  assert.equal(anotacoes.trim().split("\n").length, 2);
});

test("verificarPR aceita lista vazia apenas ao alcançar a carência", async (teste) => {
  const contexto = cenarioDeVerificacao({ conflito: "nao", checks: [] });
  const instantes = [0, 0, 0, 299, 299, 300];
  teste.mock.method(Date, "now", () => {
    const instante = instantes.shift();
    assert.notEqual(instante, undefined);
    return instante;
  });
  assert.deepEqual(
    await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, {
      intervaloMs: 0,
      carenciaMs: 300,
      limiteMs: 1000,
    }),
    { conflito: false, checksFalhos: [], comentariosAbertos: [] },
  );
  assert.equal(contexto.chamadas.length, 3);
  assert.equal(instantes.length, 0);
  assert.equal(readFileSync(contexto.log, "utf8").trim().split("\n").length, 2);
});

test("verificarPR passado o limite recusa com ErroExterno e informa o que ainda espera", async () => {
  for (const [situacao, espera] of [
    [
      {
        conflito: "nao",
        checks: [
          { nome: "testes", estado: "andamento" },
          { nome: "lint", estado: "andamento" },
        ],
      },
      "os checks em andamento: testes, lint",
    ],
    [{ conflito: "calculando", checks: [] }, "a plataforma ainda calcula o PR"],
  ] satisfies [SituacaoDaPlataforma, string][]) {
    const contexto = cenarioDeVerificacao(situacao);
    await assert.rejects(
      verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, { limiteMs: 0 }),
      new ErroExterno(
        `o PR 7 não ficou decidido em 0 min, ainda espera ${espera}`,
        "acompanhe o PR na plataforma e execute o ticket de novo",
      ),
    );
    assert.equal(contexto.chamadas.length, 1);
    assert.equal(existsSync(contexto.log), false);
  }
});

const falhouNaBuild = (numero: number, nome = "ci") => ({
  nome,
  estado: "falho" as const,
  url: `https://plataforma.exemplo/build/${String(numero)}`,
});
const comChecks = (...checks: SituacaoDaPlataforma["checks"]): SituacaoDaPlataforma => ({ conflito: "nao", checks });
const CANCELADO = { tipo: "cancelado" } as const;
const SONAR_FORA = { tipo: "servico_externo", servico: "SonarCloud", mensagem: "PR não encontrado" } as const;
const repeticoes = (contexto: ReturnType<typeof cenarioDeVerificacao>) =>
  contexto.chamadas.filter((c) => c.metodo === "repetirChecks").map((c) => c.argumentos[2]);
const checksFalhosDe = async (contexto: ReturnType<typeof cenarioDeVerificacao>, urlsJaRegistradas?: string[]) => {
  const opcoes = { intervaloMs: 0, urlsJaRegistradas };
  return (await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, opcoes)).checksFalhos;
};

test("verificarPR repete o check cancelado uma vez, sem parar no resultado antigo ainda visível", async () => {
  const contexto = cenarioDeVerificacao(
    comChecks(falhouNaBuild(1)),
    comChecks(falhouNaBuild(1)),
    comChecks({ nome: "ci", estado: "andamento" }),
    comChecks({ nome: "ci", estado: "aprovado" }),
  );
  contexto.estado.causas.push(CANCELADO);

  assert.deepEqual(await checksFalhosDe(contexto), []);
  assert.deepEqual(repeticoes(contexto), [[{ nome: "ci", url: falhouNaBuild(1).url }]]);
  assert.match(readFileSync(contexto.log, "utf8"), /PR 7: repete a build dos checks ci/);
});

test("verificarPR renova o prazo da espera depois de repetir", async (teste) => {
  const contexto = cenarioDeVerificacao(
    comChecks(falhouNaBuild(1)),
    comChecks({ nome: "ci", estado: "andamento" }),
    comChecks({ nome: "ci", estado: "aprovado" }),
  );
  contexto.estado.causas.push(CANCELADO);
  let instante = 0;
  teste.mock.method(Date, "now", () => (instante += 60));

  await verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log, { intervaloMs: 0, limiteMs: 100 });
});

test("verificarPR recusa com ErroDeRegra a segunda falha por cancelamento ou serviço externo", async () => {
  for (const [causa, motivo] of [
    [CANCELADO, `a build do check ci foi cancelada duas vezes: ${falhouNaBuild(2).url}`],
    [SONAR_FORA, `SonarCloud falhou duas vezes no check ci: PR não encontrado (${falhouNaBuild(2).url})`],
  ] as const) {
    const contexto = cenarioDeVerificacao(comChecks(falhouNaBuild(1)), comChecks(falhouNaBuild(2)));
    contexto.estado.causas.push(causa);

    await assert.rejects(checksFalhosDe(contexto), (erro: unknown) => {
      assert.ok(erro instanceof ErroDeRegra);
      assert.equal(erro.message, `${motivo} (corrija a causa e reabra o ticket)`);
      return true;
    });
    assert.equal(repeticoes(contexto).length, 1);
  }
});

test("verificarPR repete a build já registrada sem classificar e devolve o defeito da build nova", async () => {
  const contexto = cenarioDeVerificacao(comChecks(falhouNaBuild(1)), comChecks(falhouNaBuild(2)));

  assert.deepEqual(await checksFalhosDe(contexto, [falhouNaBuild(1).url]), [{ nome: "ci", url: falhouNaBuild(2).url }]);
  assert.equal(repeticoes(contexto).length, 1);
  assert.deepEqual(
    contexto.chamadas.filter((c) => c.metodo === "causaDoCheckFalho").map((c) => c.argumentos[2]),
    [{ nome: "ci", url: falhouNaBuild(2).url }],
  );
});

test("verificarPR não repete quando há um defeito novo entre os checks falhos", async () => {
  const contexto = cenarioDeVerificacao(comChecks(falhouNaBuild(1), falhouNaBuild(2, "lint")));
  contexto.estado.causas.push(CANCELADO, { tipo: "defeito" });

  assert.equal((await checksFalhosDe(contexto)).length, 2);
  assert.deepEqual(repeticoes(contexto), []);
});

test("verificarPR devolve os checks quando a plataforma não consegue repetir algum deles", async () => {
  for (const repetiveis of [[], ["ci"]]) {
    const contexto = cenarioDeVerificacao(
      comChecks(falhouNaBuild(1), falhouNaBuild(2, "lint")),
      comChecks(falhouNaBuild(3), falhouNaBuild(2, "lint")),
    );
    contexto.estado.causas.push(CANCELADO);
    contexto.estado.repetiveis = repetiveis;

    assert.equal((await checksFalhosDe(contexto)).length, 2);
    assert.equal(repeticoes(contexto).length, 1);
  }
});

test("verificarPR propaga falha da plataforma sem decidir nem registrar espera", async () => {
  const contexto = cenarioDeVerificacao();
  const falha = new ErroExterno("consulta recusada", "tente de novo");
  contexto.estado.falhas.situacao = falha;
  await assert.rejects(
    verificarPR(contexto.plataforma, projetoDeLeitura, "7", contexto.log),
    (erro: unknown) => erro === falha,
  );
  assert.equal(contexto.chamadas.length, 1);
  assert.equal(existsSync(contexto.log), false);
});
