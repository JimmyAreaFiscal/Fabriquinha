import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { CatalogoDeOperacoes } from "../contrato/operacoes.ts";
import type { Pedido, Rota } from "../rotas.ts";
import { ROTAS } from "../servidor.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const rotaDe = (metodo: Rota["metodo"], caminho: string): Rota => {
  const achada = ROTAS.find((rota) => rota.metodo === metodo && rota.caminho === caminho);
  assert.ok(achada, `${metodo} ${caminho}`);
  return achada;
};

const catalogo = () => CatalogoDeOperacoes.parse(rotaDe("GET", "/api/operacoes").tratar({} as Pedido));

const operacaoDoCatalogo = (nome: string) => {
  const achada = catalogo().find((operacao) => operacao.nome === nome);
  assert.ok(achada, nome);
  return achada;
};

const pedidoFalso = (params: Record<string, string>, corpo?: unknown): Pedido =>
  ({
    params,
    corpo,
    banco: abrirBancoTemporario().banco,
    demandas: {
      alocacoesDaPersona: (id: number) =>
        id === 4 ? [{ projeto: "loja", lugares: ["Implementar", "Auditor automático"] }] : [],
      pedido: (id: string) => ({ dependentesPendentes: id === "I-1" ? ["I-2", "I-3"] : [] }),
      projeto: (nome: string) => ({ nome }),
      pedidos: ({ projeto }: { projeto: string }) => (projeto === "vazio" ? [] : [{ id: "I-2" }, { id: "I-1" }]),
    },
    cicloDeVida: {
      estados: (ids: string[]) => new Map(ids.map((id) => [id, { estado: id === "I-1" ? "concluida" : "cancelada" }])),
    },
  }) as unknown as Pedido;

function confirmacaoDe(metodo: Rota["metodo"], caminho: string, pedido: Pedido): string | undefined {
  const { operacao } = rotaDe(metodo, caminho);
  assert.ok("nome" in operacao && operacao.confirmacao, `${metodo} ${caminho} não pede confirmação`);
  return operacao.confirmacao(pedido);
}

test("CA-1: o catálogo lista as 80 operações, sem nome repetido, com método e caminho de uma rota", () => {
  const operacoes = catalogo();
  assert.equal(operacoes.length, 80);
  assert.equal(new Set(operacoes.map(({ nome }) => nome)).size, 80);
  assert.ok(operacoes.every(({ descricao }) => descricao !== ""));
  assert.deepEqual(
    [operacaoDoCatalogo("persona alterar").metodo, operacaoDoCatalogo("persona alterar").caminho],
    ["PATCH", "/api/personas/:id"],
  );
});

test("CA-2: `projeto criar` traz o JSON Schema do corpo com nome e raiz_git obrigatórios", () => {
  const { corpo } = operacaoDoCatalogo("projeto criar");
  const obrigatorios = corpo?.required as string[];
  assert.ok(obrigatorios.includes("nome"));
  assert.ok(obrigatorios.includes("raiz_git"));
});

test("a consulta e o corpo saem como o cliente os envia", () => {
  assert.deepEqual(operacaoDoCatalogo("persona aprendizados").consulta?.required, undefined);
  assert.deepEqual(Object.keys(operacaoDoCatalogo("demanda anexo").consulta?.properties ?? {}), [
    "tipo",
    "rodada",
    "ticket",
    "medir",
    "baixar",
  ]);
  assert.deepEqual(operacaoDoCatalogo("sessao listar").consulta?.required, ["escopo"]);
  assert.equal(operacaoDoCatalogo("projeto configurar-sdlc").corpo?.type, "object");
  assert.ok(!("nome" in (operacaoDoCatalogo("projeto configurar-sdlc").corpo?.properties as object)));
  assert.ok(operacaoDoCatalogo("rodada decidir-pr").corpo);
});

test("as rotas fora do catálogo dizem o motivo", () => {
  const fora = ROTAS.flatMap(({ metodo, caminho, operacao }) =>
    "foraDoCatalogo" in operacao ? [{ rota: `${metodo} ${caminho}`, motivo: operacao.foraDoCatalogo }] : [],
  );
  assert.deepEqual(
    fora.map(({ rota }) => rota).sort((a, b) => a.localeCompare(b)),
    [
      "DELETE /api/personas/:id/memoria/:arquivo",
      "GET /api/operacoes",
      "GET /api/sessoes/:sessao/eventos",
      "POST /api/interacao/eventos",
      "POST /api/personas/:id/memoria",
    ],
  );
  assert.ok(fora.every(({ motivo }) => motivo !== ""));
});

test("as 9 operações sem volta exigem confirmação", () => {
  assert.deepEqual(
    catalogo()
      .filter(({ exige_confirmacao }) => exige_confirmacao)
      .map(({ nome }) => nome)
      .sort((a, b) => a.localeCompare(b)),
    [
      "ambiente eliminar",
      "demanda arquivar",
      "demanda cancelar",
      "demanda decidir",
      "feedback apagar",
      "persona arquivar-fato",
      "persona deletar",
      "projeto arquivar-concluidas",
      "projeto remover",
    ],
  );
});

test("o texto da confirmação diz o que será afetado", () => {
  const casos: [Rota["metodo"], string, Record<string, string>, RegExp][] = [
    ["DELETE", "/api/ambiente/:id", { id: "amb-7" }, /ambiente amb-7/],
    ["DELETE", "/api/projetos/:nome", { nome: "loja" }, /projeto loja.*I-1, I-2/],
    ["POST", "/api/demandas/:id/cancelar", { id: "I-1" }, /demanda I-1.*I-2, I-3/],
    ["POST", "/api/demandas/:id/cancelar", { id: "I-9" }, /demanda I-9.*nenhuma/],
    ["POST", "/api/demandas/:id/arquivar", { id: "I-1" }, /demanda I-1.*arquivada/],
    ["POST", "/api/projetos/:nome/arquivar", { nome: "loja" }, /projeto loja: I-1$/],
    ["DELETE", "/api/projetos/:nome", { nome: "vazio" }, /projeto vazio.*nenhuma/],
    ["POST", "/api/projetos/:nome/arquivar", { nome: "vazio" }, /projeto vazio: nenhuma/],
    ["DELETE", "/api/personas/feedback/:id", { id: "4" }, /feedback 4/],
    ["POST", "/api/personas/:id/fatos/:fato/arquivar", { id: "2", fato: "9" }, /fato 9 da persona 2/],
    ["POST", "/api/personas/:id/deletar", { id: "2" }, /persona Revisão .*não está alocada/],
    ["POST", "/api/personas/:id/deletar", { id: "4" }, /persona Johnny Dev .*loja \(Implementar, Auditor automático\)/],
  ];
  for (const [metodo, caminho, params, texto] of casos) {
    assert.match(String(confirmacaoDe(metodo, caminho, pedidoFalso(params))), texto, caminho);
  }
});

test("decidir a demanda só pede confirmação ao reprovar, com o texto do cancelamento", () => {
  const decidir = (corpo: unknown) =>
    confirmacaoDe("POST", "/api/demandas/:id/decisao", pedidoFalso({ id: "I-1" }, corpo));
  assert.equal(
    decidir({ resultado: "reprovado", motivo: "não" }),
    confirmacaoDe("POST", "/api/demandas/:id/cancelar", pedidoFalso({ id: "I-1" })),
  );
  assert.equal(decidir({ resultado: "aprovado" }), undefined);
  assert.equal(decidir(undefined), undefined);
  assert.equal(decidir(null), undefined);
});
