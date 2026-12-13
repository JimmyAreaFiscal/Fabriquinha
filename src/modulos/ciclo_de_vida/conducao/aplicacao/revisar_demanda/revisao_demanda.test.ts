import assert from "node:assert/strict";
import { readFileSync, realpathSync } from "node:fs";
import { test } from "node:test";
import {
  comandoQueEscreveDiretorioAtual,
  comandoQueEscreveTextoNaSaida,
  comandoQueSaiComCodigo,
} from "../../../../comandos_de_shell_para_teste.ts";
import { FABRIQUINHA } from "../../../etapas/publico.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import { caminhoArquivo } from "../../../../../shared/armazenamento/arquivos.ts";
import {
  caminhoDaWorktreeDemanda,
  commitarArquivo,
  rodarGit,
} from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import {
  cenarioRevisao,
  montarTicket,
  REF_GLOBAL,
  REF_RODADA,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { buscarProjeto, gravarProjeto } from "../../../../../../apoio-testes/demandas_de_teste.ts";
import { prepararRevisaoDemanda } from "./revisao_demanda.ts";

type Banco = Parameters<typeof carregarDemanda>[0];

const matrizDoRevisor = (banco: Banco) =>
  carregarDemanda(banco, "I-1").evidencias.filter((e) => e.ticket_id === 3 && e.tipo === "matriz_fitness");

function comFitness(banco: Banco, fitness: { nome: string; comando: string; descricao: string }[]) {
  const projeto = buscarProjeto(banco, "loja");
  assert.ok(projeto);
  gravarProjeto(banco, { ...projeto, verificacoes: { ...projeto.verificacoes, fitness } });
}

test("CA-1: a fitness roda na worktree da demanda e a matriz_fitness do ticket leva o log", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  comFitness(banco, [{ nome: "integracao", comando: comandoQueEscreveDiretorioAtual(), descricao: "d" }]);
  const espaco = await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  const worktreeDaDemanda = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  assert.equal(realpathSync(espaco.pasta), realpathSync(worktreeDaDemanda));
  const [matriz] = matrizDoRevisor(banco);
  assert.ok(matriz);
  assert.deepEqual(matriz.autor, FABRIQUINHA);
  const [linha] = (matriz.dados as { linhas: { nome: string; codigoSaida: number; log: string }[] }).linhas;
  assert.deepEqual([linha?.nome, linha?.codigoSaida, linha?.log], ["integracao", 0, "integracao.log"]);
  const [anexo] = banco.prepare("SELECT caminho, sha256 FROM arquivo_evidencia").all();
  assert.equal(anexo?.caminho, "integracao.log");
  assert.equal(
    realpathSync(readFileSync(caminhoArquivo(banco, String(anexo.sha256)), "utf8").trim()),
    realpathSync(worktreeDaDemanda),
  );
});

test("CA-4: regravar no revisar_demanda seguinte substitui a matriz, rodada outra vez", async () => {
  const { banco } = await cenarioRevisao({ integral: true });
  comFitness(banco, [{ nome: "integracao", comando: comandoQueEscreveTextoNaSaida("primeira"), descricao: "d" }]);
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  comFitness(banco, [{ nome: "integracao", comando: comandoQueEscreveTextoNaSaida("segunda"), descricao: "d" }]);
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  const matrizes = matrizDoRevisor(banco);
  assert.equal(matrizes.length, 1);
  assert.match(JSON.stringify(matrizes[0]?.dados), /segunda/);
  assert.doesNotMatch(JSON.stringify(matrizes[0]?.dados), /primeira/);
});

const linhasDaMatriz = (banco: Banco) =>
  (matrizDoRevisor(banco)[0]?.dados as { linhas: { codigoSaida: number | null; estourou: boolean; log: string }[] })
    .linhas;

for (const [descricao, comando, codigoEsperado] of [
  ["sai com código 1", comandoQueSaiComCodigo(1), 1],
  ["não existe", "comando-que-nao-existe-i322", undefined],
] as const) {
  test(`CA-3, CA-6: fitness que ${descricao} deixa a matriz gravada com a linha falhando`, async () => {
    const { banco } = await cenarioRevisao({ integral: true });
    comFitness(banco, [{ nome: "integracao", comando, descricao: "d" }]);
    await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
    const [linha] = linhasDaMatriz(banco);
    if (codigoEsperado === undefined) assert.notEqual(linha?.codigoSaida, 0);
    else assert.equal(linha?.codigoSaida, codigoEsperado);
    assert.deepEqual([linha?.estourou, linha?.log], [false, "integracao.log"]);
    assert.equal(banco.prepare("SELECT caminho FROM arquivo_evidencia").all().length, 1);
  });
}

test("CA-6: fitness que estoura o tempo limite deixa a matriz gravada com estourou verdadeiro", async () => {
  const { banco } = await cenarioRevisao({ integral: true });
  comFitness(banco, [{ nome: "integracao", comando: comandoQueSaiComCodigo(0), descricao: "d" }]);
  const modulos = modulosDoCicloDeTeste(banco);
  const estourada = { codigo: null, saida: "", erro: "", limiteEstourado: true, duracaoMs: 1 };
  const repositorio = {
    ...modulos.repositorio,
    prepararEspaco: async (...entrada: Parameters<typeof modulos.repositorio.prepararEspaco>) => {
      const espaco = await modulos.repositorio.prepararEspaco(...entrada);
      const ambiente = Object.create(espaco.ambiente, {
        executar: { value: () => Promise.resolve(estourada) },
      }) as typeof espaco.ambiente;
      return { ...espaco, ambiente };
    },
  };
  await prepararRevisaoDemanda({ banco, repositorio }, REF_GLOBAL);
  const [linha] = linhasDaMatriz(banco);
  assert.deepEqual([linha?.codigoSaida, linha?.estourou], [null, true]);
});

test("CA-7: worktree que não pode ser preparada falha antes de gravar a matriz", async () => {
  const { banco } = await cenarioRevisao({ integral: true });
  const modulos = modulosDoCicloDeTeste(banco);
  const repositorio = { ...modulos.repositorio, prepararEspaco: () => Promise.reject(new Error("disco cheio")) };
  await assert.rejects(prepararRevisaoDemanda({ banco, repositorio: repositorio }, REF_GLOBAL), /disco cheio/);
  assert.equal(matrizDoRevisor(banco).length, 0);
});

test("recusa ticket inexistente", async () => {
  const { banco } = await cenarioRevisao({ integral: true });
  await assert.rejects(
    prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), { ...REF_RODADA, ticket_id: 99 }),
    /I-1.T99 não existe/,
  );
});

interface ArquivosAlteradosGravados {
  base: string;
  head: string;
  arquivos: { caminho: string; status: string; adicionadas: number; removidas: number }[];
}

const alteradosDoRevisor = (banco: Banco, ticket_id: number) =>
  carregarDemanda(banco, "I-1").evidencias.find((e) => e.ticket_id === ticket_id && e.tipo === "arquivos_alterados")
    ?.dados as unknown as ArquivosAlteradosGravados | undefined;

const caminhos = (alterados?: ArquivosAlteradosGravados) => alterados?.arquivos.map((a) => a.caminho);

function reprovarIntegralAnterior(banco: Banco, evidencia?: { head: string }) {
  comDemanda(banco, "I-1", (ag) => ({
    ...ag,
    tickets: [
      ...ag.tickets.map((t) => (t.ticket_id === 3 ? { ...t, estado: "concluido" } : t)),
      montarTicket("I-1", 4, "revisar_demanda"),
    ] as never,
    decisoes: [
      {
        demanda_id: "I-1",
        ticket_id: 3,
        decisao_id: 1,
        gate: "gate_revisao_demanda",
        resultado: "reprovado",
        motivo: "m",
        defeitos: [{ id: "D-1", descricao: "d", caso_concreto: "c" }],
        por: { tipo: "auditor" },
        em: "2026-01-01T00:00:00.000Z",
      },
    ] as never,
    evidencias: [
      ...ag.evidencias,
      ...(evidencia
        ? [
            {
              demanda_id: "I-1",
              ticket_id: 3,
              tipo: "arquivos_alterados",
              autor: FABRIQUINHA,
              dados: { base: evidencia.head, head: evidencia.head, arquivos: [], previstosNaoTocados: [] },
              em: "2026-01-01T00:00:00.000Z",
            },
          ]
        : []),
    ] as never,
  }));
}

test("CA-1: a primeira revisão grava o arquivos_alterados da demanda, da base ao commit revisado", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  const inicio = rodarGit(worktree, "rev-parse", "HEAD");
  const commitado = commitarArquivo(worktree, "feature.ts", "export {};\n");
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  const alterados = alteradosDoRevisor(banco, 3);
  assert.deepEqual([alterados?.base, alterados?.head], [inicio, commitado]);
  assert.deepEqual(alterados?.arquivos, [
    { caminho: "feature.ts", status: "A", adicionadas: 1, removidas: 0, previsto: null },
  ]);
});

test("CA-1: a base é o início da demanda mesmo se a base publicada avançou depois", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  const inicio = rodarGit(worktree, "rev-parse", "HEAD");
  commitarArquivo(worktree, "feature.ts", "export {};\n");
  commitarArquivo(c.repo, "outra.txt", "outra\n");
  rodarGit(c.repo, "push", "-q", "origin", "integracao");
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  const alterados = alteradosDoRevisor(banco, 3);
  assert.equal(alterados?.base, inicio);
  assert.deepEqual(caminhos(alterados), ["feature.ts"]);
});

test("CA-2: a revisão seguinte parte do commit que a revisão anterior revisou", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  const revisado = commitarArquivo(worktree, "feature.ts", "export {};\n");
  reprovarIntegralAnterior(banco, { head: revisado });
  const corrigido = commitarArquivo(worktree, "correcao.ts", "export {};\n");
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), { ...REF_GLOBAL, ticket_id: 4 });
  const alterados = alteradosDoRevisor(banco, 4);
  assert.deepEqual([alterados?.base, alterados?.head], [revisado, corrigido]);
  assert.deepEqual(caminhos(alterados), ["correcao.ts"]);
});

test("revisão anterior que não gravou o arquivos_alterados deixa a seguinte partir do início da demanda", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  const inicio = rodarGit(worktree, "rev-parse", "HEAD");
  commitarArquivo(worktree, "feature.ts", "export {};\n");
  reprovarIntegralAnterior(banco);
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), { ...REF_GLOBAL, ticket_id: 4 });
  assert.equal(alteradosDoRevisor(banco, 4)?.base, inicio);
});

test("demanda que partiu da branch de uma predecessora mede o diff a partir do commit de partida", async () => {
  const { c, banco } = await cenarioRevisao({ integral: true });
  const worktree = caminhoDaWorktreeDemanda(c.raiz, "loja", "I-1");
  const partida = commitarArquivo(worktree, "da_predecessora.ts", "export {};\n");
  commitarArquivo(worktree, "feature.ts", "export {};\n");
  comDemanda(banco, "I-1", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, partida: { branch: "fabriquinha/I-0", commit: partida } },
  }));
  await prepararRevisaoDemanda(modulosDoCicloDeTeste(banco), REF_GLOBAL);
  const alterados = alteradosDoRevisor(banco, 3);
  assert.equal(alterados?.base, partida);
  assert.deepEqual(caminhos(alterados), ["feature.ts"]);
});
