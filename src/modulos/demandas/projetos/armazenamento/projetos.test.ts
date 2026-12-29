import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { ZodError } from "zod";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { editarProjeto, gravarConfiguracaoSdlc, registrarProjeto } from "../aplicacao/cadastro.ts";
import { ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { Projeto, ProjetoConfigurado } from "../nucleo/projeto.ts";
import { escrever } from "../../../../shared/armazenamento/banco.ts";
import { abrirBancoDaFabriquinha } from "../../../../server/system/banco_da_fabriquinha.ts";
import {
  alocacoesDaPersona,
  buscarProjeto,
  donoDoRepositorio,
  gravarProjeto,
  listarProjetos,
  projetoExistente,
  substituirPersona,
} from "./projetos.ts";

const TABELAS = [
  "projeto",
  "configuracao_etapa_projeto",
  "comando_preparacao_projeto",
  "comando_instalacao_projeto",
  "fitness_function_projeto",
  "linguagem_projeto",
  "configuracao_e2e",
  "glob_e2e",
];
const cadastro = (nome = "a") => ({
  nome,
  branch_base: "main",
  chave_sonarqube: "chave",
  raiz_git: `/repo/${nome}`,
  hospedagem: "github",
});
const minima = (nome = "a") => ({
  ...cadastro(nome),
  verificacoes: {
    fitness: [{ nome: "f", comando: "  npm run f  ", descricao: "d" }],
    linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "npm test" }],
  },
});
const completa = ProjetoConfigurado.parse({
  ...minima(),
  etapas: [
    { etapa: "planejar", persona_id: 2, effort: "high" },
    {
      etapa: "implementar",
      persona_id: 3,
      effort: "low",
      modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
    },
    { etapa: "resolver_conflito", persona_id: 2 },
  ],
  persona_auditor_automatico: 2,
  effort_auditor_automatico: "max",
  modelo_auditor_automatico: { provedor: "github-copilot", nome: "gpt-5" },
  verificacoes: {
    preparacao: ["primeiro", "segundo"],
    instalacao: ["npm ci", "npm rebuild"],
    fitness: [
      { nome: "z", comando: "c", descricao: "d" },
      { nome: "a", comando: "c", descricao: "d" },
    ],
    linguagens: [
      { caminho: "web", linguagem: "ts", comando_teste: "t" },
      { caminho: "api", linguagem: "ts", comando_teste: "t" },
    ],
    e2e: [
      { caminho_linguagem: "web", comando_build: "b", comando_execucao: "e", codigo_falha: 255 },
      { caminho_linguagem: "api", comando_build: "b", comando_execucao: "e", codigo_falha: 1 },
    ],
    globs: [
      { caminho_linguagem: "web", glob: "z/*" },
      { caminho_linguagem: "api", glob: "b/*" },
      { caminho_linguagem: "api", glob: "a/*" },
    ],
  },
});
const canonica = {
  ...completa,
  etapas: completa.etapas,
  verificacoes: {
    ...completa.verificacoes,
    fitness: [completa.verificacoes.fitness[1], completa.verificacoes.fitness[0]],
    linguagens: [completa.verificacoes.linguagens[1], completa.verificacoes.linguagens[0]],
    e2e: [completa.verificacoes.e2e[1], completa.verificacoes.e2e[0]],
    globs: [completa.verificacoes.globs[2], completa.verificacoes.globs[1], completa.verificacoes.globs[0]],
  },
};
function comBanco(corpo: (banco: DatabaseSync, raiz: string) => void): void {
  const { raiz, banco, fechar } = abrirBancoTemporario();
  try {
    for (const nome of ["a", "b"]) gravarProjeto(banco, Projeto.parse(cadastro(nome)));
    corpo(banco, raiz);
  } finally {
    fechar();
  }
}
const fotografarTabelas = (banco: DatabaseSync): unknown[] =>
  TABELAS.map((tabela) => banco.prepare(`SELECT * FROM ${tabela} ORDER BY 1, 2, 3`).all());

function gravarCompleta(banco: DatabaseSync): void {
  gravarProjeto(banco, completa);
  banco.exec(
    "DELETE FROM comando_preparacao_projeto WHERE projeto = 'a'; INSERT INTO comando_preparacao_projeto VALUES ('a', 10, 'segundo'), ('a', 2, 'primeiro')",
  );
}

const JOHNNY_DEV = 4;
const SUBSTITUTA = 2;
const sobreposicaoDaEtapa = { effort: "high", modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" } };

function gravarJohnnyDevEmDoisProjetos(banco: DatabaseSync): void {
  gravarProjeto(
    banco,
    Projeto.parse({
      ...cadastro("a"),
      etapas: [{ etapa: "implementar", persona_id: JOHNNY_DEV, ...sobreposicaoDaEtapa }],
      persona_auditor_automatico: JOHNNY_DEV,
      effort_auditor_automatico: "max",
    }),
  );
  banco.exec("DELETE FROM configuracao_etapa_projeto WHERE projeto = 'b' AND etapa = 'implementar'");
}

test("substituirPersona passa à substituta as etapas de todos os projetos e o Auditor, com o effort e o modelo", () => {
  comBanco((banco) => {
    gravarJohnnyDevEmDoisProjetos(banco);
    substituirPersona(banco, JOHNNY_DEV, SUBSTITUTA);
    assert.deepEqual(alocacoesDaPersona(banco, JOHNNY_DEV), []);
    assert.deepEqual(alocacoesDaPersona(banco, SUBSTITUTA), [
      { projeto: "a", lugares: ["Ajustar resultado", "Implementar", "Resolver conflito", "Auditor automático"] },
      { projeto: "b", lugares: ["Ajustar resultado", "Implementar", "Resolver conflito"] },
    ]);
    const projeto = projetoExistente(banco, "a");
    assert.deepEqual(
      projeto.etapas.find(({ etapa }) => etapa === "implementar"),
      { etapa: "implementar", persona_id: SUBSTITUTA, ...sobreposicaoDaEtapa },
    );
    assert.equal(projeto.effort_auditor_automatico, "max");
  });
});

test("substituirPersona sem substituta recusa dizendo cada projeto e lugar, e nada muda", () => {
  comBanco((banco) => {
    gravarJohnnyDevEmDoisProjetos(banco);
    const antes = fotografarTabelas(banco);
    assert.throws(() => {
      substituirPersona(banco, JOHNNY_DEV, undefined);
    }, /projeto a \(Ajustar resultado, Implementar, Resolver conflito, Auditor automático\); projeto b \(/);
    assert.deepEqual(fotografarTabelas(banco), antes);
  });
});

test("substituirPersona sem substituta e sem alocação não faz nada", () => {
  comBanco((banco) => {
    const antes = fotografarTabelas(banco);
    substituirPersona(banco, SUBSTITUTA, undefined);
    assert.deepEqual(fotografarTabelas(banco), antes);
  });
});

test("projetoExistente devolve o projeto cadastrado", () => {
  comBanco((banco) => {
    assert.deepEqual(projetoExistente(banco, "a"), Projeto.parse(cadastro()));
  });
});

test("projetoExistente recusa o projeto inexistente, com a orientação padrão ou a de quem chama", () => {
  comBanco((banco) => {
    for (const [orientacao, mensagem] of [
      [undefined, "o projeto fantasma não existe (confira o nome do projeto)"],
      ["confira a execução", "o projeto fantasma não existe (confira a execução)"],
    ])
      assert.throws(
        () => projetoExistente(banco, "fantasma", orientacao),
        (erro) => erro instanceof ErroDeInexistente && erro.message === mensagem,
      );
  });
});

test("donoDoRepositorio acha só o outro projeto que usa o repositório; gravarProjeto atualiza o mesmo nome", () => {
  comBanco((banco) => {
    gravarProjeto(banco, Projeto.parse({ ...cadastro(), branch_base: "dev" }));
    assert.equal(listarProjetos(banco).length, 2);
    assert.equal(projetoExistente(banco, "a").branch_base, "dev");
    assert.equal(donoDoRepositorio(banco, "/repo/a", "outro"), "a");
    assert.equal(donoDoRepositorio(banco, "/repo/a", "a"), undefined);
    assert.equal(donoDoRepositorio(banco, "/inexistente", "a"), undefined);
  });
});

test("ida e volta completa, com listas na ordem canônica", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    assert.deepEqual(buscarProjeto(banco, "a"), canonica);
    assert.deepEqual(listarProjetos(banco), [canonica, Projeto.parse(cadastro("b"))]);
  });
});

test("a gravação SDLC mantém as etapas e a preparação gravadas pelo cadastro", () => {
  comBanco((banco) => {
    const ignoradas = gravarConfiguracaoSdlc(banco, completa);
    assert.deepEqual(ignoradas.etapas, Projeto.parse(cadastro()).etapas);
    assert.equal(ignoradas.persona_auditor_automatico, 1);
    assert.equal(ignoradas.effort_auditor_automatico, "max");
    assert.deepEqual(ignoradas.verificacoes.preparacao, []);
    gravarProjeto(banco, { ...completa, verificacoes: { ...completa.verificacoes, preparacao: ["uv sync"] } });
    const mantidas = gravarConfiguracaoSdlc(banco, ProjetoConfigurado.parse(minima()));
    assert.deepEqual(mantidas.etapas, canonica.etapas);
    assert.equal(mantidas.persona_auditor_automatico, 2);
    assert.equal(mantidas.effort_auditor_automatico, "max");
    assert.deepEqual(mantidas.modelo_auditor_automatico, completa.modelo_auditor_automatico);
    assert.deepEqual(mantidas.verificacoes.preparacao, ["uv sync"]);
    assert.deepEqual(buscarProjeto(banco, "a")?.etapas, canonica.etapas);
  });
});

test("preparação: lida sem SDLC, substituída na ordem 1..n; a inválida não altera nada", () => {
  comBanco((banco) => {
    const projetoB = projetoExistente(banco, "b");
    assert.deepEqual(projetoB.verificacoes.preparacao, []);
    gravarProjeto(banco, {
      ...projetoB,
      verificacoes: { ...projetoB.verificacoes, preparacao: ["uv venv .venv", "uv sync"] },
    });
    assert.deepEqual(projetoExistente(banco, "b").verificacoes.linguagens, []);
    assert.deepEqual(projetoExistente(banco, "b").verificacoes.preparacao, ["uv venv .venv", "uv sync"]);
    gravarCompleta(banco);
    const projetoA = projetoExistente(banco, "a");
    gravarProjeto(banco, { ...projetoA, verificacoes: { ...projetoA.verificacoes, preparacao: ["npm ci"] } });
    assert.deepEqual(buscarProjeto(banco, "a"), {
      ...canonica,
      verificacoes: { ...canonica.verificacoes, preparacao: ["npm ci"] },
    });
    assert.deepEqual(
      banco
        .prepare("SELECT ordem, comando FROM comando_preparacao_projeto WHERE projeto = 'b' ORDER BY ordem")
        .all()
        .map((comando) => ({ ...comando })),
      [
        { ordem: 1, comando: "uv venv .venv" },
        { ordem: 2, comando: "uv sync" },
      ],
    );
    const antes = fotografarTabelas(banco);
    assert.throws(() => {
      gravarProjeto(banco, { ...projetoA, verificacoes: { ...projetoA.verificacoes, preparacao: ["npm ci", ""] } });
    }, /CHECK/);
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.equal(banco.isTransaction, false);
    assert.deepEqual(projetoExistente(banco, "b").verificacoes.preparacao, ["uv venv .venv", "uv sync"]);
  });
});

test("etapas: lidas sem SDLC, substituídas; a inválida não altera nada", () => {
  comBanco((banco) => {
    const projetoB = projetoExistente(banco, "b");
    assert.deepEqual(projetoB.etapas, Projeto.parse(cadastro("b")).etapas);
    const etapasB = Projeto.parse({
      ...projetoB,
      etapas: [{ etapa: "ajustar_resultado", persona_id: 2, effort: "max" }],
    }).etapas;
    gravarProjeto(banco, { ...projetoB, etapas: etapasB });
    assert.deepEqual(projetoExistente(banco, "b").verificacoes.linguagens, []);
    assert.deepEqual(projetoExistente(banco, "b").etapas, etapasB);
    gravarCompleta(banco);
    const substituido = Projeto.parse({
      ...completa,
      etapas: [{ etapa: "revisar_demanda", persona_id: 1 }],
    });
    gravarProjeto(banco, substituido);
    assert.deepEqual(buscarProjeto(banco, "a"), { ...canonica, etapas: substituido.etapas });
    const antes = fotografarTabelas(banco);
    assert.throws(() => {
      gravarProjeto(
        banco,
        Projeto.parse({
          ...completa,
          etapas: [{ etapa: "planejar", persona_id: 0 }],
        }),
      );
    }, /persona_id/);
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.equal(banco.isTransaction, false);
    assert.deepEqual(projetoExistente(banco, "b").etapas, etapasB);
  });
});

test("a leitura dentro de uma escrita faz parte dela, sem abrir outra transação", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    assert.deepEqual(
      escrever(banco, () => buscarProjeto(banco, "a")),
      canonica,
    );
    assert.deepEqual(
      escrever(banco, () => listarProjetos(banco)),
      [canonica, Projeto.parse(cadastro("b"))],
    );
  });
});

test("configuração mínima aplica defaults e trim; opcionais ficam ausentes", () => {
  comBanco((banco) => {
    const esperado = ProjetoConfigurado.parse(minima());
    gravarProjeto(banco, esperado);
    assert.deepEqual(buscarProjeto(banco, "a"), esperado);
    assert.equal(esperado.verificacoes.fitness[0]?.comando, "npm run f");
    banco.exec("UPDATE projeto SET link_produto = 'https://produto.exemplo.com'");
    assert.equal(Object.hasOwn(projetoExistente(banco, "a"), "link_produto"), false);
  });
});

test("arquivos_de_dependencias é gravada, lida e removida ao regravar sem ela", () => {
  comBanco((banco) => {
    const base = ProjetoConfigurado.parse(minima());
    gravarProjeto(banco, { ...base, arquivos_de_dependencias: ["requirements.txt", "web/package.json"] });
    assert.deepEqual(buscarProjeto(banco, "a")?.arquivos_de_dependencias, ["requirements.txt", "web/package.json"]);
    gravarProjeto(banco, base);
    assert.equal(Object.hasOwn(projetoExistente(banco, "a"), "arquivos_de_dependencias"), false);
  });
});

test("harness é gravado, lido e regravado; sem ele, o projeto roda no pi", () => {
  comBanco((banco) => {
    const base = ProjetoConfigurado.parse(minima());
    gravarProjeto(banco, base);
    assert.equal(buscarProjeto(banco, "a")?.harness, "pi");
    gravarProjeto(banco, { ...base, harness: "claude-code" });
    assert.equal(buscarProjeto(banco, "a")?.harness, "claude-code");
    gravarProjeto(banco, base);
    assert.equal(buscarProjeto(banco, "a")?.harness, "pi");
  });
});

test("mesmo nome de linguagem em caminhos distintos e leitura após reabrir", () => {
  comBanco((banco, raiz) => {
    gravarCompleta(banco);
    const outro = abrirBancoDaFabriquinha(raiz);
    try {
      assert.deepEqual(
        projetoExistente(outro, "a").verificacoes.linguagens.map((linguagem) => linguagem.linguagem),
        ["ts", "ts"],
      );
      assert.deepEqual(buscarProjeto(outro, "a"), canonica);
    } finally {
      outro.close();
    }
  });
});

test("substituição SDLC remove listas opcionais e mantém etapas, preparação e instalação; gravação integral substitui todas", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    const nova = ProjetoConfigurado.parse({
      ...minima(),
      raiz_git: "/novo",
      hospedagem: "azure-devops",
      branch_base: "dev",
      chave_sonarqube: "k2",
    });
    const lida = gravarConfiguracaoSdlc(banco, nova);
    assert.deepEqual(buscarProjeto(banco, "a"), {
      ...nova,
      etapas: canonica.etapas,
      persona_auditor_automatico: 2,
      effort_auditor_automatico: "max",
      modelo_auditor_automatico: completa.modelo_auditor_automatico,
      verificacoes: {
        ...nova.verificacoes,
        preparacao: canonica.verificacoes.preparacao,
        instalacao: canonica.verificacoes.instalacao,
      },
    });
    assert.equal(lida.raiz_git, "/novo");
    assert.deepEqual(lida.etapas, canonica.etapas);
    assert.deepEqual(lida.verificacoes.preparacao, canonica.verificacoes.preparacao);
    assert.equal(banco.prepare("SELECT count(*) AS n FROM glob_e2e").get()?.n, 0);
    gravarProjeto(banco, Projeto.parse(cadastro()));
    assert.deepEqual(buscarProjeto(banco, "a"), Projeto.parse(cadastro()));
  });
});

test("ausência: projeto inexistente lê undefined; cadastro sem SDLC é legível; upsert insere", () => {
  comBanco((banco) => {
    const antes = fotografarTabelas(banco);
    assert.deepEqual(buscarProjeto(banco, "a"), Projeto.parse(cadastro()));
    assert.equal(buscarProjeto(banco, "nao-existe"), undefined);
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.throws(
      () => gravarConfiguracaoSdlc(banco, ProjetoConfigurado.parse(minima("nao-existe"))),
      ErroDeInexistente,
    );
    assert.equal(banco.isTransaction, false);
    gravarProjeto(banco, ProjetoConfigurado.parse(minima("nao-existe")));
    assert.deepEqual(buscarProjeto(banco, "nao-existe"), ProjetoConfigurado.parse(minima("nao-existe")));
  });
});

test("entrada inválida é rejeitada pelo schema antes da gravação e não altera nada", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    const antes = fotografarTabelas(banco);
    assert.throws(() => {
      gravarProjeto(
        banco,
        ProjetoConfigurado.parse({ ...completa, verificacoes: { ...completa.verificacoes, linguagens: [] } }),
      );
    }, ZodError);
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.deepEqual(buscarProjeto(banco, "a"), canonica);
  });
});

test("erro tardio no INSERT de glob reverte tudo e libera a transação", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    const antes = fotografarTabelas(banco);
    banco.exec(
      "CREATE TRIGGER falha_glob BEFORE INSERT ON glob_e2e WHEN NEW.glob = 'boom' BEGIN SELECT RAISE(ABORT, 'falha de teste'); END",
    );
    const nova = ProjetoConfigurado.parse({
      ...minima(),
      branch_base: "dev",
      verificacoes: {
        ...minima().verificacoes,
        e2e: [{ caminho_linguagem: ".", comando_build: "b", comando_execucao: "e", codigo_falha: 3 }],
        globs: [{ caminho_linguagem: ".", glob: "boom" }],
      },
    });
    assert.throws(() => {
      gravarProjeto(banco, nova);
    }, /falha de teste/);
    assert.equal(banco.isTransaction, false);
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.deepEqual(buscarProjeto(banco, "a"), canonica);
    assert.throws(() => {
      gravarProjeto(banco, { ...nova, nome: "novo", raiz_git: "/novo" });
    }, /falha de teste/);
    assert.equal(buscarProjeto(banco, "novo"), undefined);
    assert.deepEqual(fotografarTabelas(banco), antes);
  });
});

test("repositório duplicado propaga o erro e preserva a configuração anterior", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    const antes = fotografarTabelas(banco);
    assert.throws(() => {
      gravarProjeto(banco, { ...completa, raiz_git: "/repo/b" });
    }, /UNIQUE/);
    assert.deepEqual(fotografarTabelas(banco), antes);
  });
});

test("projetos são isolados e campos comuns são compartilhados com o cadastro", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    gravarProjeto(banco, ProjetoConfigurado.parse(minima("b")));
    assert.deepEqual(buscarProjeto(banco, "a"), canonica);
    assert.equal(projetoExistente(banco, "b").verificacoes.fitness.length, 1);
    banco.exec("UPDATE projeto SET branch_base = 'outra' WHERE nome = 'a'");
    assert.equal(buscarProjeto(banco, "a")?.branch_base, "outra");
    gravarProjeto(banco, { ...completa, branch_base: "nova" });
    assert.equal(banco.prepare("SELECT branch_base FROM projeto WHERE nome = 'a'").get()?.branch_base, "nova");
  });
});

test("leitura é um snapshot: substituição commitada entre os SELECTs só aparece na leitura seguinte", () => {
  comBanco((banco, raiz) => {
    gravarCompleta(banco);
    const nova = ProjetoConfigurado.parse({
      ...minima(),
      branch_base: "dev",
      verificacoes: { ...minima().verificacoes, linguagens: [{ caminho: "web", linguagem: "ts", comando_teste: "t" }] },
    });
    const leitor = new DatabaseSync(join(raiz, "fabriquinha.db"));
    // eslint-disable-next-line @typescript-eslint/unbound-method -- restauração do método; chamada usa .call(leitor).
    const prepararConsulta = leitor.prepare;
    let escreveu = false;
    try {
      assert.equal(leitor.prepare("PRAGMA journal_mode").get()?.journal_mode, "wal");
      leitor.prepare = (sql: string) => {
        if (sql.includes("FROM linguagem_projeto") && !escreveu) {
          escreveu = true;
          gravarProjeto(banco, nova);
        }
        return prepararConsulta.call(leitor, sql);
      };
      assert.deepEqual(buscarProjeto(leitor, "a"), canonica);
      assert.ok(escreveu);
      assert.equal(leitor.isTransaction, false);
      assert.deepEqual(buscarProjeto(leitor, "a"), nova);
      assert.equal(leitor.isTransaction, false);
    } finally {
      leitor.prepare = prepararConsulta;
      leitor.close();
    }
  });
});

test("raiz_git relativa é rejeitada pelo schema sem mutação; cadastro e SDLC compartilham a raiz", () => {
  comBanco((banco) => {
    banco.exec("DELETE FROM projeto");
    registrarProjeto(banco, cadastro("loja"));
    registrarProjeto(banco, cadastro("outro"));
    const sdlc = ProjetoConfigurado.parse(minima("loja"));
    gravarConfiguracaoSdlc(banco, sdlc);
    const antes = fotografarTabelas(banco);
    assert.throws(
      () => gravarConfiguracaoSdlc(banco, ProjetoConfigurado.parse({ ...sdlc, raiz_git: "repo-relativo" })),
      (erro) => erro instanceof ZodError && erro.issues[0]?.message === "caminho absoluto",
    );
    assert.deepEqual(fotografarTabelas(banco), antes);
    assert.equal(banco.isTransaction, false);
    assert.equal(buscarProjeto(banco, "loja")?.raiz_git, "/repo/loja");
    assert.equal(listarProjetos(banco).length, 2);
    gravarConfiguracaoSdlc(banco, { ...sdlc, raiz_git: "/repos/nova" });
    assert.equal(buscarProjeto(banco, "loja")?.raiz_git, "/repos/nova");
  });
});

test("cadastro edita preparação e instalação sem substituir as demais verificações", () => {
  comBanco((banco) => {
    gravarCompleta(banco);
    const editado = editarProjeto(banco, {
      ...completa,
      verificacoes: { preparacao: ["npm ci"], instalacao: ["uv sync"] },
    });
    assert.deepEqual(editado.verificacoes, {
      ...canonica.verificacoes,
      preparacao: ["npm ci"],
      instalacao: ["uv sync"],
    });
  });
});

test("listarProjetos vazio não inventa registros", () => {
  const { banco, fechar } = abrirBancoTemporario();
  assert.deepEqual(listarProjetos(banco), []);
  fechar();
});
