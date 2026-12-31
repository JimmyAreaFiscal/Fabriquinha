import assert from "node:assert/strict";
import { test } from "node:test";
import {
  AUTORA_DOS_PEDIDOS,
  bancoComProjeto,
  CONTEXTO_DOS_PEDIDOS,
  OUTRA_SESSAO,
  pedidoEnviadoDeTeste,
  registrarPedidoDeTeste,
  situacaoGravada,
} from "../../../../../apoio-testes/cenarios/pedidos_de_teste.ts";
import { cicloDeVidaNoContexto } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import { carregarDemanda } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { montarDemandasDoBanco } from "../../../../server/system/banco_da_fabriquinha.ts";
import { registrarPedidoComProcesso } from "../../../../server/system/cli/demanda_externa/registro_do_pedido.ts";
import { ErroDeEscopo, ErroDeInexistente } from "../../../../shared/nucleo/erros.ts";
import { lerPedido } from "../armazenamento/pedidos.ts";
import {
  editarPedido,
  enviarPedido,
  registrarCancelamentoDosPedidos,
  registrarConclusaoDoPedido,
  registrarPedido,
  registrarReaberturaDoPedido,
} from "./gestao_de_pedidos.ts";

/** Os Pedidos sozinhos, sem o processo que o fluxo do servidor grava junto. */
const semProcesso = (): void => undefined;

test("CA-4: editar só o título mantém tipo e descrição; a edição vazia é recusada", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  assert.equal(editarPedido(banco, id, { titulo: "Novo" }, AUTORA_DOS_PEDIDOS).titulo, "Novo");
  const { titulo, tipo, descricao } = lerPedido(banco, id);
  assert.deepEqual([titulo, tipo, descricao], ["Novo", "funcionalidade", "Desc"]);
  assert.throws(() => editarPedido(banco, id, {}, AUTORA_DOS_PEDIDOS), /informe ao menos um campo/);
  assert.throws(() => editarPedido(banco, id, { tipo: "outro" }, AUTORA_DOS_PEDIDOS), /^ErroDeRegra: tipo:/);
});

test("CA-3: editar o objetivo troca só ele; objetivo em branco é recusado; pedido sem objetivo segue sem", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  assert.equal(lerPedido(banco, id).objetivo, "Obj");
  assert.equal(editarPedido(banco, id, { objetivo: "Novo objetivo" }, AUTORA_DOS_PEDIDOS).objetivo, "Novo objetivo");
  assert.deepEqual([lerPedido(banco, id).objetivo, lerPedido(banco, id).titulo], ["Novo objetivo", "Titulo"]);
  assert.throws(() => editarPedido(banco, id, { objetivo: "  " }, AUTORA_DOS_PEDIDOS), /^ErroDeRegra: objetivo:/);
  banco.prepare("UPDATE demanda SET objetivo = NULL WHERE id = ?").run(id);
  assert.equal("objetivo" in lerPedido(banco, id), false);
  assert.equal("objetivo" in editarPedido(banco, id, { titulo: "Outro" }, AUTORA_DOS_PEDIDOS), false);
  assert.equal(lerPedido(banco, id).titulo, "Outro");
});

test("CA-2: registrar sem objetivo é recusado apontando o campo", () => {
  const banco = bancoComProjeto();
  const semObjetivo = { projeto: "fabriquinha", titulo: "T", tipo: "funcionalidade", descricao: "D" };
  assert.throws(() => registrarPedido(banco, semObjetivo, AUTORA_DOS_PEDIDOS, () => 0), /^ErroDeRegra: objetivo:/);
});

test("CA-5: o pedido enviado tem o conteúdo congelado", () => {
  const banco = bancoComProjeto();
  const id = pedidoEnviadoDeTeste(banco);
  assert.throws(() => editarPedido(banco, id, { descricao: "Outra" }, AUTORA_DOS_PEDIDOS), /congelado/);
  assert.equal(lerPedido(banco, id).descricao, "Desc");
});

test("CA-6: outra sessão não edita e o erro nomeia a sessão autora; o pedido inexistente dá ErroDeInexistente", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  assert.throws(
    () => editarPedido(banco, id, { titulo: "X" }, OUTRA_SESSAO),
    (erro: Error) => erro instanceof ErroDeEscopo && erro.message.includes("S1"),
  );
  assert.equal(lerPedido(banco, id).titulo, "Titulo");
  assert.throws(() => editarPedido(banco, "I-999", { titulo: "X" }, AUTORA_DOS_PEDIDOS), ErroDeInexistente);
});

const ITENS_DO_BOARDS = [
  { numero: 12, tipo: "Task", titulo: "Gravar o item", link: "https://dev.azure.com/o/p/_workitems/edit/12" },
  { numero: 7, tipo: "Bug", titulo: "Corrigir a tela", link: "https://dev.azure.com/o/p/_workitems/edit/7" },
];

test("CA-12: o registro grava os itens do Boards na ordem, e a demanda relida os tem", async () => {
  const banco = bancoComProjeto();
  const conteudo = { projeto: "fabriquinha", titulo: "T", tipo: "problema", descricao: "D", objetivo: "O" };
  const { demanda } = await registrarPedidoComProcesso(
    cicloDeVidaNoContexto(banco, CONTEXTO_DOS_PEDIDOS),
    montarDemandasDoBanco(banco),
    { ...conteudo, itens_do_boards: ITENS_DO_BOARDS },
    AUTORA_DOS_PEDIDOS,
  );
  const { id } = demanda;
  assert.deepEqual(lerPedido(banco, id).itens_do_boards, ITENS_DO_BOARDS);
  assert.deepEqual(carregarDemanda(banco, id).demanda.itens_do_boards, ITENS_DO_BOARDS);
});

test("a edição troca a lista inteira dos itens do Boards; a demanda sem itens segue sem o campo", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  assert.equal("itens_do_boards" in lerPedido(banco, id), false);
  assert.equal("itens_do_boards" in editarPedido(banco, id, { titulo: "Outro" }, AUTORA_DOS_PEDIDOS), false);
  editarPedido(banco, id, { itens_do_boards: ITENS_DO_BOARDS }, AUTORA_DOS_PEDIDOS);
  assert.deepEqual(lerPedido(banco, id).itens_do_boards, ITENS_DO_BOARDS);
  editarPedido(banco, id, { titulo: "Mais um" }, AUTORA_DOS_PEDIDOS);
  assert.deepEqual(lerPedido(banco, id).itens_do_boards, ITENS_DO_BOARDS);
  editarPedido(banco, id, { itens_do_boards: ITENS_DO_BOARDS.slice(1) }, AUTORA_DOS_PEDIDOS);
  assert.deepEqual(lerPedido(banco, id).itens_do_boards, ITENS_DO_BOARDS.slice(1));
});

test("lista vazia, número não positivo ou link sem https são recusados, sem gravar", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  const [item] = ITENS_DO_BOARDS;
  for (const itens of [[], [{ ...item, numero: 0 }], [{ ...item, link: "javascript:alert(1)" }]]) {
    assert.throws(
      () => editarPedido(banco, id, { itens_do_boards: itens }, AUTORA_DOS_PEDIDOS),
      /^ErroDeRegra: itens_do_boards/,
    );
  }
  assert.equal("itens_do_boards" in lerPedido(banco, id), false);
});

test("a situação vai de rascunho a enviado e a concluído; pedir a mesma situação não muda nada", () => {
  const banco = bancoComProjeto();
  const id = registrarPedidoDeTeste(banco);
  assert.throws(() => {
    registrarConclusaoDoPedido(banco, id, semProcesso);
  }, /está na situação rascunho e não pode passar a concluido/);
  enviarPedido(banco, id, semProcesso);
  assert.equal(situacaoGravada(banco, id), "enviado");
  registrarConclusaoDoPedido(banco, id, semProcesso);
  registrarConclusaoDoPedido(banco, id, semProcesso);
  assert.equal(situacaoGravada(banco, id), "concluido");
  assert.throws(() => {
    registrarCancelamentoDosPedidos(banco, [id]);
  }, /não pode passar a cancelado/);
});

test("CA-3: o pedido concluído volta a enviado junto do problema, que devolve o que gravou; sem concluir, nada muda", () => {
  const banco = bancoComProjeto();
  const id = pedidoEnviadoDeTeste(banco);
  registrarConclusaoDoPedido(banco, id, semProcesso);
  assert.throws(() => {
    registrarReaberturaDoPedido(banco, id, () => {
      throw new Error("o problema não gravou");
    });
  }, /o problema não gravou/);
  assert.equal(situacaoGravada(banco, id), "concluido");
  assert.equal(
    registrarReaberturaDoPedido(banco, id, () => "problema"),
    "problema",
  );
  assert.equal(situacaoGravada(banco, id), "enviado");
  const rascunho = registrarPedidoDeTeste(banco);
  assert.throws(() => {
    registrarReaberturaDoPedido(banco, rascunho, semProcesso);
  }, /rascunho e não pode ser reaberta/);
  assert.equal(situacaoGravada(banco, rascunho), "rascunho");
});

test("o rascunho e o enviado se cancelam juntos; o cancelado não volta a ser enviado", () => {
  const banco = bancoComProjeto();
  const rascunho = registrarPedidoDeTeste(banco);
  const enviado = pedidoEnviadoDeTeste(banco);
  registrarCancelamentoDosPedidos(banco, [rascunho, enviado]);
  assert.deepEqual([situacaoGravada(banco, rascunho), situacaoGravada(banco, enviado)], ["cancelado", "cancelado"]);
  assert.throws(() => {
    enviarPedido(banco, rascunho, semProcesso);
  }, /não pode passar a enviado/);
});
