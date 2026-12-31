import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import type { Ambiente, GestaoDeAmbientes } from "../../../ambiente/publico.ts";
import { AmbienteHostLocal, gestaoQueSoUsa } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import { criarRepositorioDeTeste, ocuparAFilaDoProjeto } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { espacoDaDemanda } from "../../worktree/publico.ts";
import { montarRepositorio } from "./repositorio_do_projeto.ts";
import { migrarBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";

const RAIZ_QUE_NAO_EXISTE = join(tmpdir(), "fabriquinha-repositorio-que-nao-existe");

test("sem a varredura, o Repositório não lê o banco em segundo plano e parar resolve na hora", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:") });
  t.mock.timers.tick(60_000);
  await assert.doesNotReject(repositorio.parar());
});

test("a varredura diária segue a cadência do agendador: varre a cada intervaloMin batidas e só com ele ligado", async (t) => {
  t.mock.timers.enable({ apis: ["setInterval"] });
  const banco = new DatabaseSync(":memory:");
  migrarBancoDaFabriquinha(banco);
  let varreduras = 0;
  let lerCadencia = () => ({ intervaloMin: 3, agendadorAtivo: true });
  const erros: unknown[] = [];
  const repositorio = montarRepositorio({
    banco,
    varredura: {
      projetos: () => {
        varreduras++;
        return [];
      },
      cadencia: () => lerCadencia(),
      registrarErro: (erro) => erros.push(erro),
    },
  });
  const bater = async (minutos: number) => {
    for (let minuto = 0; minuto < minutos; minuto++) {
      t.mock.timers.tick(60_000);
      await new Promise(setImmediate);
    }
  };
  await bater(2);
  assert.equal(varreduras, 0, "antes do intervalo, nada");
  await bater(1);
  assert.equal(varreduras, 1, "no intervalo, uma varredura");
  lerCadencia = () => ({ intervaloMin: 3, agendadorAtivo: false });
  await bater(4);
  assert.equal(varreduras, 1, "desligado, nada");
  lerCadencia = () => ({ intervaloMin: 3, agendadorAtivo: true });
  await bater(1);
  assert.equal(varreduras, 2, "religado depois do intervalo, varre na batida seguinte");
  lerCadencia = () => {
    throw new Error("configuração ilegível");
  };
  await bater(4);
  assert.equal(varreduras, 2, "a configuração que não se lê vale como desligada");
  assert.deepEqual(erros, []);
  await repositorio.parar();
});

test("devolverAmbiente limpa só o Ambiente do dono do Espaço e deixa a worktree onde está", async () => {
  const limpos: string[] = [];
  const ambienteDaDemanda = new AmbienteHostLocal();
  const gestao: GestaoDeAmbientes = {
    ...gestaoQueSoUsa(ambienteDaDemanda),
    ambienteDo: (ocupante) => (ocupante === "I-1" ? ({ id: "sandbox-1" } as Ambiente) : ambienteDaDemanda),
    limpar: (id) => {
      limpos.push(id);
      return Promise.resolve();
    },
  };
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:"), ambientes: gestao });
  const projeto = {
    nome: "loja",
    raiz_git: RAIZ_QUE_NAO_EXISTE,
    branch_base: "main",
    hospedagem: "github" as const,
    verificacoes: { preparacao: [], instalacao: [] },
  };
  await repositorio.devolverAmbiente(
    projeto,
    espacoDaDemanda(projeto, "I-1", RAIZ_QUE_NAO_EXISTE),
    join(RAIZ_QUE_NAO_EXISTE, "log"),
  );
  assert.deepEqual(limpos, ["sandbox-1"]);
});

test("o git do Espaço que ainda tem o Ambiente alocado roda nele, sem alocar outro nem devolver o dele", async () => {
  const pedidosAGestao: string[] = [];
  const ambienteAlocado = new AmbienteHostLocal();
  const gestao: GestaoDeAmbientes = {
    ...gestaoQueSoUsa(ambienteAlocado),
    ambienteDo: (ocupante) => (ocupante === "I-1" ? ambienteAlocado : ({ id: "do-servico" } as Ambiente)),
    alocar: () => {
      pedidosAGestao.push("alocar");
      return Promise.resolve(ambienteAlocado);
    },
    limpar: (id) => {
      pedidosAGestao.push(`limpar ${id}`);
      return Promise.resolve();
    },
  };
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:"), ambientes: gestao });
  const projeto = {
    nome: "loja",
    raiz_git: RAIZ_QUE_NAO_EXISTE,
    branch_base: "main",
    hospedagem: "github" as const,
    verificacoes: { preparacao: [], instalacao: [] },
  };
  const espaco = { ...espacoDaDemanda(projeto, "I-1", RAIZ_QUE_NAO_EXISTE), pasta: tmpdir() };
  assert.match(await repositorio.gitNoEspaco(projeto, espaco, "--version"), /^git version/);
  assert.deepEqual(pedidosAGestao, []);
});

test("logDoCheckFalho baixa da hospedagem do projeto o log dos passos que falharam do check", async (t) => {
  const raizGit = mkdtempSync(join(tmpdir(), "fabriquinha-log-do-check-"));
  const pastaDaHospedagem = mkdtempSync(join(tmpdir(), "fabriquinha-hospedagem-"));
  t.after(() => {
    rmSync(pastaDaHospedagem, { recursive: true, force: true });
    rmSync(raizGit, { recursive: true, force: true });
  });
  const hospedagem = hospedagemFalsa(pastaDaHospedagem);
  hospedagem.zerar();
  hospedagem.responder("run view 42", "log dos passos que falharam");
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:") });

  const log = await repositorio.logDoCheckFalho({ nome: "loja", raiz_git: raizGit, hospedagem: "github" }, "7", {
    nome: "windows",
    url: "https://github.com/org/loja/actions/runs/1/job/42",
  });

  assert.equal(log, "log dos passos que falharam");
});

test("conferir, publicar e ler o PR esperam a fila git do projeto: sem chamada da hospedagem antes da liberação", async (t) => {
  const c = criarRepositorioDeTeste();
  const pastaDaHospedagem = mkdtempSync(join(tmpdir(), "fabriquinha-hospedagem-fila-"));
  t.after(() => {
    rmSync(pastaDaHospedagem, { recursive: true, force: true });
  });
  const hospedagem = hospedagemFalsa(pastaDaHospedagem);
  hospedagem.zerar();
  const banco = new DatabaseSync(join(c.raiz, "fabriquinha.db"));
  t.after(() => {
    banco.close();
  });
  const repositorio = montarRepositorio({ banco, ambientes: gestaoQueSoUsa(new AmbienteHostLocal()) });
  const espaco = espacoDaDemanda(c.projeto, "I-1", c.raiz);
  await repositorio.prepararEspaco(c.projeto, espaco, c.log);
  const pedido = {
    titulo: "t",
    corpo: "c",
    conhecidos: [],
    marca: "marca",
    tickets: [],
    recusarCommitOrfao: (sha: string) => new Error(sha) as never,
  };
  const liberar = await ocuparAFilaDoProjeto(c.raiz, c.projeto.nome);

  const operacoes = Promise.allSettled([
    repositorio.conferir(c.projeto),
    repositorio.publicarPR(c.projeto, espaco, pedido, c.log),
    repositorio.situacaoDoPR(c.projeto, "1"),
    repositorio.situacaoDoPR(c.projeto, "1", { log: c.log, opcoes: { limiteMs: 0, carenciaMs: 0 } }),
    repositorio.logDoCheckFalho(c.projeto, "1", {
      nome: "ci",
      url: "https://github.com/org/loja/actions/runs/1/job/42",
    }),
  ]);
  await new Promise((resolver) => setTimeout(resolver, 100));
  assert.deepEqual(hospedagem.chamadas(), []);

  await liberar();
  await operacoes;
  assert.ok(hospedagem.chamadas().length > 0);
});

test("publicarPR vincula ao PR os itens do pedido; sem itens, nenhum comando de work-item roda", async (t) => {
  const c = criarRepositorioDeTeste();
  const pastaDaHospedagem = mkdtempSync(join(tmpdir(), "fabriquinha-hospedagem-itens-"));
  t.after(() => {
    rmSync(pastaDaHospedagem, { recursive: true, force: true });
  });
  const hospedagem = hospedagemFalsa(pastaDaHospedagem);
  hospedagem.zerar();
  const banco = new DatabaseSync(join(c.raiz, "fabriquinha.db"));
  t.after(() => {
    banco.close();
  });
  const repositorio = montarRepositorio({ banco, ambientes: gestaoQueSoUsa(new AmbienteHostLocal()) });
  const projeto = { ...c.projeto, hospedagem: "azure-devops" } as const;
  const espaco = espacoDaDemanda(projeto, "I-1", c.raiz);
  await repositorio.prepararEspaco(projeto, espaco, c.log);
  const pedido = {
    titulo: "t",
    corpo: "marca",
    conhecidos: [],
    marca: "marca",
    tickets: [],
    recusarCommitOrfao: (sha: string) => new Error(sha) as never,
  };

  await repositorio.publicarPR(projeto, espaco, pedido, c.log);
  assert.deepEqual(
    hospedagem.chamadas().filter(({ args }) => args.includes("work-item")),
    [],
  );

  await repositorio.publicarPR(projeto, espaco, { ...pedido, itens: [42, 43] }, c.log);
  assert.deepEqual(
    hospedagem.prs().map(({ itens }) => itens),
    [[42, 43]],
  );
});

test("itemDoBoards lê o item no Azure DevOps e recusa projeto de outra hospedagem", async (t) => {
  const raizGit = mkdtempSync(join(tmpdir(), "fabriquinha-item-"));
  const pastaDaHospedagem = mkdtempSync(join(tmpdir(), "fabriquinha-hospedagem-"));
  t.after(() => {
    rmSync(pastaDaHospedagem, { recursive: true, force: true });
    rmSync(raizGit, { recursive: true, force: true });
  });
  const hospedagem = hospedagemFalsa(pastaDaHospedagem);
  hospedagem.zerar();
  hospedagem.semearItem(42, { tipo: "Product Backlog Item", titulo: "Exportar", estado: "Committed" });
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:") });
  const projeto = { nome: "loja", raiz_git: raizGit, hospedagem: "azure-devops" } as const;

  assert.equal((await repositorio.itemDoBoards(projeto, 42)).titulo, "Exportar");
  await assert.rejects(repositorio.itemDoBoards({ ...projeto, hospedagem: "github" }, 42), {
    name: "ErroDeRegra",
    message: "o projeto loja não está no Azure DevOps (só projeto no Azure DevOps tem item do Boards)",
  });
});

test("responderThreadDoPR posta a resposta e resolverThreadDoPR resolve a thread na hospedagem do projeto", async (t) => {
  const raizGit = mkdtempSync(join(tmpdir(), "fabriquinha-responder-"));
  const pastaDaHospedagem = mkdtempSync(join(tmpdir(), "fabriquinha-hospedagem-"));
  t.after(() => {
    rmSync(pastaDaHospedagem, { recursive: true, force: true });
    rmSync(raizGit, { recursive: true, force: true });
  });
  const hospedagem = hospedagemFalsa(pastaDaHospedagem);
  hospedagem.zerar();
  hospedagem.abrirPr({
    head: "fabriquinha/I-1",
    base: "main",
    titulo: "t",
    corpo: "c",
    estado: "aberto",
    comentarios: [{ autor: "ana", texto: "revise", arquivo: "src/a.ts", linha: 4 }],
  });
  const repositorio = montarRepositorio({ banco: new DatabaseSync(":memory:") });

  const projeto = { nome: "loja", raiz_git: raizGit, hospedagem: "github" } as const;

  await repositorio.responderThreadDoPR(projeto, "1", "T1", "Corrigido no commit abc1234");
  await repositorio.resolverThreadDoPR(projeto, "1", "T1", "corrigido");

  assert.deepEqual(
    hospedagem.prs()[0]?.comentarios?.map(({ resposta, status }) => ({ resposta, status })),
    [{ resposta: "Corrigido no commit abc1234", status: "resolvida" }],
  );
});
