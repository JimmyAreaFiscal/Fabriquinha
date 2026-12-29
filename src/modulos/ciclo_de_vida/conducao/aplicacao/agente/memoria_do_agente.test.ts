/**
 * O `lembrar`, o `refletir` e o `aprender` do agente contra banco real, no ticket e na conversa com a persona: devolvem
 * e gravam a memória da persona da execução e recusam a execução sem persona e a situação vazia.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import {
  abrirConversaDoAgente,
  abrirTrabalhoDoAgente,
  cadastrarProjetoLoja,
  gravarAgregadoPronto,
  INSTANTE_DO_CENARIO,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { ErroDeEscopo, ErroDeRegra } from "../../../../../shared/nucleo/erros.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import {
  inserirFato,
  inserirLembrancaDoFato,
  listarFatosDaPersona,
} from "../../../../sessoes/memoria/armazenamento/fatos.ts";
import { escopoDoProcessoAberto } from "./escopo.ts";
import { listarMemoriaDaPersona } from "../../../../sessoes/publico.ts";
import { aprenderNaMemoriaDaPersona, lembrarFatosDaPersona, refletirFatoDaPersona } from "./memoria_do_agente.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
const DESENVOLVIMENTO = 1;

function cenario(persona_id?: number, etapa = "implementar") {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-206", "em_execucao", {
      rodadas: [montarRodada("I-206", 2, "implementar")],
      tickets: [montarTicket("I-206", 9, etapa, { rodada_id: 2, estado: "em_execucao" })],
    }),
  );
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-206", ticket_id: 9 });
  if (persona_id !== undefined) {
    banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(persona_id, trabalho_id);
  }
  return { banco, agente: escopoDoProcessoAberto(banco, { id: trabalho_id }), modulos: modulosDoCicloDeTeste(banco) };
}

const lembrancas = (banco: ReturnType<typeof cenario>["banco"]) =>
  banco
    .prepare("SELECT fato_id, demanda_id, execucao_id FROM lembranca_memoria_persona")
    .all()
    .map((linha) => ({ ...linha }));

test("devolve o fato da persona da execução e grava a lembrança com a demanda e a execução", async () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO);
  const id = inserirFato(banco, {
    persona_id: DESENVOLVIMENTO,
    fato: "migração quebrou",
    resultado: "banco travou",
    conclusao: "teste a migração",
    justificativa: "aconteceu",
    demanda_id: "I-1",
    em: INSTANTE_DO_CENARIO,
  });
  const fatos = await lembrarFatosDaPersona(modulos, agente, "migração", relogioFixo(INSTANTE_DO_CENARIO));
  assert.deepEqual(fatos, [{ id, fato: "migração quebrou", resultado: "banco travou", conclusao: "teste a migração" }]);
  assert.deepEqual(lembrancas(banco), [{ fato_id: id, demanda_id: "I-206", execucao_id: "e-I-206-T9" }]);
});

async function contagemDepoisDeLembrarUmFatoComTresLembrancas({ banco, agente, modulos }: ReturnType<typeof cenario>) {
  const id = inserirFato(banco, {
    ...fatoDaReflexao,
    persona_id: DESENVOLVIMENTO,
    demanda_id: "I-1",
    em: INSTANTE_DO_CENARIO,
  });
  for (const demanda_id of ["I-2", "I-3", "I-4"]) {
    inserirLembrancaDoFato(banco, {
      fato_id: id,
      demanda_id,
      execucao_id: "E-1",
      da_reflexao: false,
      em: INSTANTE_DO_CENARIO,
    });
  }
  const lembrados = await lembrarFatosDaPersona(modulos, agente, "deploy", relogioFixo(INSTANTE_DO_CENARIO));
  assert.equal(lembrados.length, 1);
  return listarFatosDaPersona(banco, DESENVOLVIMENTO)[0]?.lembrancas;
}

test("CA-9: a lembrança num ticket de implementação soma na contagem do fato", async () => {
  assert.equal(await contagemDepoisDeLembrarUmFatoComTresLembrancas(cenario(DESENVOLVIMENTO)), 4);
});

test("CA-10: a lembrança na reflexão do encerramento não soma na contagem do fato", async () => {
  assert.equal(await contagemDepoisDeLembrarUmFatoComTresLembrancas(cenario(DESENVOLVIMENTO, "encerrar_demanda")), 3);
});

test("CA-7: a execução sem persona é recusada dizendo que a memória é da persona", async () => {
  const { agente, modulos } = cenario();
  await assert.rejects(
    () => lembrarFatosDaPersona(modulos, agente, "qualquer", relogioFixo(INSTANTE_DO_CENARIO)),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("a memória é da persona"),
  );
});

test("a situação vazia é recusada", async () => {
  const { agente, modulos } = cenario(DESENVOLVIMENTO);
  await assert.rejects(
    () => lembrarFatosDaPersona(modulos, agente, "  ", relogioFixo(INSTANTE_DO_CENARIO)),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("falta a situação"),
  );
});

const EM_REFLEXAO = "encerrar_demanda";
const relogio = relogioFixo(INSTANTE_DO_CENARIO);
const fatoDaReflexao = {
  fato: "mock passou e o deploy quebrou",
  resultado: "deploy quebrado",
  conclusao: "teste com o banco real",
  justificativa: "custou um dia",
};
const aprendizado = { aprendizado: "evitar mock", justificativa: "o deploy quebrou", texto: "# Memória\n- [E 1] x" };
const fatosGravados = (banco: ReturnType<typeof cenario>["banco"]) =>
  banco.prepare("SELECT persona_id, demanda_id, ticket_id, execucao_id, em FROM fato_memoria_persona").all();

test("CA-1: refletir grava o fato com a persona, a demanda, o ticket, a execução e o instante na reflexão", async () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO, EM_REFLEXAO);
  await refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio);
  assert.deepEqual(
    fatosGravados(banco).map((linha) => ({ ...linha })),
    [
      {
        persona_id: DESENVOLVIMENTO,
        demanda_id: "I-206",
        ticket_id: 9,
        execucao_id: "e-I-206-T9",
        em: INSTANTE_DO_CENARIO,
      },
    ],
  );
});

test("CA-3 e CA-4: substitui arquiva o citado por compilação e distinto_de o mantém ativo", async () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO, EM_REFLEXAO);
  const primeiro = await refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio);
  const compilado = await refletirFatoDaPersona(modulos, agente, { ...fatoDaReflexao, substitui: [primeiro] }, relogio);
  await refletirFatoDaPersona(modulos, agente, { ...fatoDaReflexao, distinto_de: [compilado] }, relogio);
  assert.deepEqual(
    listarFatosDaPersona(banco, DESENVOLVIMENTO)
      .map(({ id, arquivado_por }) => ({ id, arquivado_por }))
      .sort((um, outro) => um.id - outro.id),
    [
      { id: primeiro, arquivado_por: "compilacao" },
      { id: compilado, arquivado_por: undefined },
      { id: compilado + 1, arquivado_por: undefined },
    ],
  );
});

test("CA-8: refletir fora da reflexão é recusado dizendo que só vale na reflexão, sem gravar", async () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO);
  await assert.rejects(
    () => refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("refletir só vale na reflexão"),
  );
  assert.deepEqual(fatosGravados(banco), []);
});

test("CA-4: aprender grava o texto como versão nova do memoria.md da persona na reflexão", () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO, EM_REFLEXAO);
  aprenderNaMemoriaDaPersona(modulos, agente, aprendizado, relogio);
  const [arquivo] = listarMemoriaDaPersona(banco, DESENVOLVIMENTO);
  assert.deepEqual(
    [arquivo?.conteudo, arquivo?.referencia, arquivo?.execucao_id],
    [aprendizado.texto, "I-206", "e-I-206-T9"],
  );
});

test("CA-9: aprender fora da reflexão é recusado dizendo que só vale na reflexão, sem mudar o memoria.md", () => {
  const { banco, agente, modulos } = cenario(DESENVOLVIMENTO);
  assert.throws(
    () => aprenderNaMemoriaDaPersona(modulos, agente, aprendizado, relogio),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("aprender só vale na reflexão"),
  );
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
});

test("refletir e aprender na reflexão de execução sem persona são recusados", async () => {
  const { agente, modulos } = cenario(undefined, EM_REFLEXAO);
  const semPersona = (erro: unknown) => erro instanceof ErroDeRegra && erro.message.includes("a memória é da persona");
  await assert.rejects(refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio), semPersona);
  assert.throws(() => aprenderNaMemoriaDaPersona(modulos, agente, aprendizado, relogio), semPersona);
});

function cenarioDaConversa() {
  const { banco } = abrirBancoTemporario();
  const { trabalho_id, sessao } = abrirConversaDoAgente(banco, DESENVOLVIMENTO);
  const agente = { ator: { tipo: "agente" as const, trabalho_id }, sessao, persona_id: DESENVOLVIMENTO };
  return { banco, agente, modulos: modulosDoCicloDeTeste(banco) };
}

const textoDeLinhas = (linhas: number): string =>
  Array.from({ length: linhas }, (_, i) => `- [E ${String(i)}] regra`).join("\n");

test("CA-3: aprender na conversa grava o texto de 40 linhas com origem conversa e o id da sessão", () => {
  const { banco, agente, modulos } = cenarioDaConversa();
  const texto = textoDeLinhas(40);
  aprenderNaMemoriaDaPersona(modulos, agente, { ...aprendizado, texto }, relogio);
  const [arquivo] = listarMemoriaDaPersona(banco, DESENVOLVIMENTO);
  assert.deepEqual(
    [arquivo?.conteudo, arquivo?.origem, arquivo?.referencia, arquivo?.execucao_id, arquivo?.aprendizado],
    [texto, "conversa", agente.sessao, agente.ator.trabalho_id, aprendizado.aprendizado],
  );
});

test("CA-4: refletir na conversa grava o fato com a origem conversa e o id da sessão, sem ticket", async () => {
  const { banco, agente, modulos } = cenarioDaConversa();
  await refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio);
  assert.deepEqual(
    fatosGravados(banco).map((linha) => ({ ...linha })),
    [
      {
        persona_id: DESENVOLVIMENTO,
        demanda_id: `conversa:${agente.sessao}`,
        ticket_id: null,
        execucao_id: agente.ator.trabalho_id,
        em: INSTANTE_DO_CENARIO,
      },
    ],
  );
});

test("CA-5: lembrar na conversa traz o fato da persona sobre a situação e grava a lembrança da conversa", async () => {
  const { banco, agente, modulos } = cenarioDaConversa();
  const id = inserirFato(banco, {
    persona_id: DESENVOLVIMENTO,
    fato: "rodei só o teste do arquivo",
    resultado: "testes afetados quebraram no CI",
    conclusao: "rode os testes afetados",
    justificativa: "custou uma rodada",
    demanda_id: "I-1",
    em: INSTANTE_DO_CENARIO,
  });
  const fatos = await lembrarFatosDaPersona(modulos, agente, "testes afetados", relogio);
  assert.deepEqual(
    fatos.map((fato) => fato.id),
    [id],
  );
  assert.deepEqual(lembrancas(banco), [
    { fato_id: id, demanda_id: `conversa:${agente.sessao}`, execucao_id: agente.ator.trabalho_id },
  ]);
  assert.equal(listarFatosDaPersona(banco, DESENVOLVIMENTO)[0]?.lembrancas, 1);
});

test("CA-6: aprender na conversa com 101 linhas é recusado mandando converter itens em fatos, sem mudar a memória", () => {
  const { banco, agente, modulos } = cenarioDaConversa();
  aprenderNaMemoriaDaPersona(modulos, agente, { ...aprendizado, texto: textoDeLinhas(40) }, relogio);
  assert.throws(
    () => aprenderNaMemoriaDaPersona(modulos, agente, { ...aprendizado, texto: textoDeLinhas(101) }, relogio),
    (erro) => erro instanceof ErroDeRegra && erro.message.includes("refletir"),
  );
  assert.deepEqual(
    listarMemoriaDaPersona(banco, DESENVOLVIMENTO).map(({ conteudo, versao }) => [conteudo, versao]),
    [[textoDeLinhas(40), 1]],
  );
});

test("CA-9: depois de encerrada a conversa, lembrar, refletir e aprender falham com o erro de execução terminada", async () => {
  const { banco, agente, modulos } = cenarioDaConversa();
  banco
    .prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = ?")
    .run(INSTANTE_DO_CENARIO, agente.ator.trabalho_id);
  const jaTerminou = (erro: unknown) => erro instanceof ErroDeEscopo && erro.message.includes("já terminou");
  await assert.rejects(lembrarFatosDaPersona(modulos, agente, "qualquer", relogio), jaTerminou);
  await assert.rejects(refletirFatoDaPersona(modulos, agente, fatoDaReflexao, relogio), jaTerminou);
  assert.throws(() => aprenderNaMemoriaDaPersona(modulos, agente, aprendizado, relogio), jaTerminou);
  assert.deepEqual(listarMemoriaDaPersona(banco, DESENVOLVIMENTO), []);
  assert.deepEqual(fatosGravados(banco), []);
});
