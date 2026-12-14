import assert from "node:assert/strict";
import { test } from "node:test";
import { ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { CATALOGO_DE_ETAPAS, EtapaTicket, type TipoVerificacao } from "../../../etapas/publico.ts";
import { ConferenciaDoPR } from "./conferencia_do_pr.ts";
import { LIMITE } from "../../../evidencias/publico.ts";
import { classificarComando, montarVerificacoesDaEtapa, ULTIMOS_BYTES_DO_LOG } from "./verificacao.ts";
import { DatabaseSync } from "node:sqlite";
import { montarRepositorio } from "../../../../repositorio/publico.ts";

const REPOSITORIO = montarRepositorio({ banco: new DatabaseSync(":memory:") });

const COM_CODIGO: TipoVerificacao[] = ["testes", "fitness", "sonar", "hooks_do_commit"];

const LISTA_DA_ETAPA: Record<EtapaTicket, TipoVerificacao[]> = {
  entender_e_desenhar: [],
  planejar: [],
  implementar: COM_CODIGO,
  revisar_rodada: ["fitness"],
  encerrar_rodada: ["conferencia_do_pr"],
  ajustar_resultado: [],
  revisar_demanda: ["fitness"],
  encerrar_demanda: ["conferencia_do_pr"],
  resolver_conflito: COM_CODIGO,
};

for (const etapa of EtapaTicket.options) {
  test(`${etapa}: exige ${JSON.stringify(LISTA_DA_ETAPA[etapa])}`, () => {
    assert.deepEqual(CATALOGO_DE_ETAPAS[etapa].verificacoes, LISTA_DA_ETAPA[etapa]);
  });
}

test("montarVerificacoesDaEtapa monta pelo catálogo, só o que a etapa exige, e recusa a que ela não exige", () => {
  const conferencia = new ConferenciaDoPR(
    REPOSITORIO,
    { nome: "loja", raiz_git: "/x", hospedagem: "github" },
    "1",
    "/log",
  );

  assert.equal(
    montarVerificacoesDaEtapa("encerrar_rodada", { conferencia_do_pr: () => conferencia }).conferencia_do_pr,
    conferencia,
  );
  assert.deepEqual(montarVerificacoesDaEtapa("implementar", {}), {});
  assert.throws(
    () => montarVerificacoesDaEtapa("implementar", { conferencia_do_pr: () => conferencia }),
    (erro) =>
      erro instanceof ErroDeRegra && erro.message.includes("implementar não exige a verificação conferencia_do_pr"),
  );
});

test("o log de cada comando guarda o que cabe num anexo de texto da Evidência", () => {
  assert.equal(ULTIMOS_BYTES_DO_LOG, LIMITE.texto);
});

test("classificarComando: só a falha técnica carrega o nome do log do comando", () => {
  const r = { codigo: 1, estourou: false, duracaoMs: 1, log: "" };
  assert.deepEqual(classificarComando("npm test", r, "teste-back.log"), {
    classe: "tecnica",
    motivo: "npm test saiu com código 1",
    comando: "npm test",
    log: "teste-back.log",
  });
  assert.equal(classificarComando("npm test", { ...r, codigo: 0 }, "teste-back.log"), undefined);
  assert.equal(classificarComando("npm test", { ...r, codigo: 127 }, "teste-back.log")?.classe, "infraestrutura");
  assert.equal(classificarComando("npm test", r, "e2e-back.log", 1)?.classe, "tecnica");
});
