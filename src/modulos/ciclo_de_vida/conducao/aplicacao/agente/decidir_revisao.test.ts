/**
 * A decisão do agente sobre o próprio ticket de revisão, contra banco real: aprovar exige as evidências, reprovar traz o
 * motivo e as correções (rodada) ou o plano (demanda), e o que não vale é recusado antes de ler o JSON ou gravar.
 */
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  cadastrarProjetoLoja,
  comEvidencia,
  gravarAgregadoPronto,
  INSTANTE_DO_CENARIO as em,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { carregarDemanda } from "../../../processo/publico.ts";
import { comDemanda } from "../../../processo/armazenamento/agregado_da_demanda.ts";
import { decidirRevisao } from "./decidir_revisao.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

const lerJson = (valor: string) => Promise.resolve(JSON.parse(valor) as unknown);

const DEFEITOS = [
  { id: "D-1", descricao: "falha", caso_concreto: "src/a.ts:1 devolve vazio", criterio: "CA-1" },
  { id: "D-2", descricao: "vaza", caso_concreto: "src/b.ts:2 imprime o token" },
];
const conferenciaDe = (...situacoes: string[]) =>
  JSON.stringify(situacoes.map((situacao, i) => ({ id: `D-${String(i + 1)}`, situacao, como_conferido: "rodei" })));

/** I-206 em `estado`, a rodada 2 em `faseDaRodada` e o ticket T9 de `etapa` (da rodada 2 se `naRodada`) com a execução aberta. */
function cenario(estado: string, faseDaRodada: string, etapa: string, naRodada = true) {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-206", estado, {
      rodadas: [montarRodada("I-206", 2, faseDaRodada)],
      tickets: [
        montarTicket("I-206", 1, "planejar", { estado: "concluido" }),
        montarTicket("I-206", 3, "implementar", { rodada_id: 2, estado: "concluido" }),
        montarTicket("I-206", 9, etapa, { ...(naRodada && { rodada_id: 2 }) }),
      ],
    }),
  );
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-206", ticket_id: 9 });
  return { banco, processo: { id: trabalho_id } };
}

const COMPROVACAO = { criterios: [{ id: "CA-1", atendido: true, arquivos: [] }] };
const EVIDENCIAS_RODADA: [string, object][] = [
  ["arquivos_alterados", { base: "a", head: "b", arquivos: [], previstosNaoTocados: [] }],
  ["matriz_fitness", { linhas: [{ nome: "f", comando: "c", codigoSaida: 0, log: "f.log" }] }],
  ["explicacao_fitness", { explicacoes: [] }],
  ["comprovacao_criterios", COMPROVACAO],
];
const EVIDENCIAS_INTEGRAL: [string, object][] = [
  ["matriz_fitness", { linhas: [{ nome: "f", comando: "c", codigoSaida: 0, log: "f.log" }] }],
  ["comprovacao_criterios", COMPROVACAO],
  [
    "testes_estresse",
    {
      aplicavel: true,
      justificativa: "",
      cenarios: [{ nome: "n", objetivo: "o", comando: "c", resultado: "passou", observado: "ok" }],
    },
  ],
  [
    "analise_seguranca",
    { aplicavel: true, justificativa: "", ameacas: [{ descricao: "d", mitigacao: "m" }], achados: [] },
  ],
];

/** Submete ao ticket as evidências que a Revisão confere na aprovação. */
function evidenciar(banco: DatabaseSync, lista: [string, object][]) {
  comDemanda(banco, "I-206", (ag) =>
    lista.reduce(
      (a, [tipo, dados]) => comEvidencia(a, { tipo, dados, ticket_id: 9 } as never, a.demanda.criada_por, em),
      ag,
    ),
  );
}

const estadoDa = (banco: DatabaseSync) => {
  const { demanda, rodadas, tickets } = carregarDemanda(banco, "I-206");
  return {
    demanda: demanda.estado,
    rodada: rodadas[0]?.estado,
    ticket: tickets.find((t) => t.ticket_id === 9)?.estado,
  };
};

const decisoes = (banco: DatabaseSync) => carregarDemanda(banco, "I-206").decisoes;

test("aprovar a revisão de rodada registra a decisão do agente na rodada", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  evidenciar(banco, EVIDENCIAS_RODADA);
  const resposta = await decidirRevisao(
    modulosDoCicloDeTeste(banco),
    processo,
    { ticket: "I-206.T9", veredito: "aprovar" },
    lerJson,
  );
  assert.deepEqual(resposta, { ticket: "I-206.T9", rodada: "I-206.R2", resultado: "aprovado" });
  assert.deepEqual(estadoDa(banco), { demanda: "em_execucao", rodada: "encerrar_rodada", ticket: "concluido" });
  assert.deepEqual(
    decisoes(banco).map((d) => [d.ticket_id, d.resultado, d.por]),
    [[9, "aprovado", { tipo: "agente", trabalho_id: processo.id }]],
  );
});

test("aprovar sem as evidências lista as ausentes e a rodada segue em revisão", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  const aprovar = decidirRevisao(
    modulosDoCicloDeTeste(banco),
    processo,
    { ticket: "I-206.T9", veredito: "aprovar" },
    lerJson,
  );
  await assert.rejects(aprovar, (erro: Error) =>
    EVIDENCIAS_RODADA.every(([tipo]) => erro.message.includes(`${tipo} ausente`)),
  );
  assert.equal(estadoDa(banco).rodada, "revisar_rodada");
  assert.deepEqual(decisoes(banco), []);
});

test("a revisão integral exige a matriz de fitness e as três evidências e, com elas, vai a encerramento", async () => {
  const { banco, processo } = cenario("revisar_demanda", "concluida", "revisar_demanda", false);
  const pedido = { ticket: "I-206.T9", veredito: "aprovar" };
  await assert.rejects(decidirRevisao(modulosDoCicloDeTeste(banco), processo, pedido, lerJson), (erro: Error) =>
    EVIDENCIAS_INTEGRAL.every(([tipo]) => erro.message.includes(`${tipo} ausente`)),
  );
  evidenciar(banco, EVIDENCIAS_INTEGRAL);
  assert.deepEqual(await decidirRevisao(modulosDoCicloDeTeste(banco), processo, pedido, lerJson), {
    ticket: "I-206.T9",
    resultado: "aprovado",
  });
  assert.equal(estadoDa(banco).demanda, "encerrar_demanda");
});

test("reprovar a revisão de rodada completa as correções com demanda, rodada e ticket local", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  const lidos: unknown[][] = [];
  const correcoes = JSON.stringify([{ titulo: "a", descricao: "b" }]);
  const resposta = await decidirRevisao(
    modulosDoCicloDeTeste(banco),
    processo,
    { ticket: "I-206.T9", veredito: "reprovar", motivo: "falta", correcoes, defeitos: JSON.stringify(DEFEITOS) },
    (valor, opcao) => {
      lidos.push([valor, opcao]);
      return lerJson(valor);
    },
  );
  assert.deepEqual(resposta, { ticket: "I-206.T9", rodada: "I-206.R2", resultado: "reprovado" });
  assert.deepEqual(lidos, [
    [correcoes, "--correcoes"],
    [JSON.stringify(DEFEITOS), "--defeitos"],
  ]);
  const agregado = carregarDemanda(banco, "I-206");
  assert.equal(agregado.rodadas[0]?.estado, "implementar");
  assert.equal(agregado.tickets.filter((t) => t.etapa === "implementar").length, 2);
});

test("reprovar a revisão integral registra a decisão com o motivo e lê o plano", async () => {
  const { banco, processo } = cenario("revisar_demanda", "concluida", "revisar_demanda", false);
  const plano = {
    demanda_id: "I-206",
    criterios: [],
    rodadas: [{ demanda_id: "I-206", rodada_id: 1, titulo: "corrige", e2e: false }],
    tickets: [{ demanda_id: "I-206", ticket_id: 1, rodada_id: 1, titulo: "t", descricao: "d" }],
  };
  const pedido = {
    ticket: "I-206.T9",
    veredito: "reprovar",
    motivo: "falta",
    plano: JSON.stringify(plano),
    defeitos: JSON.stringify(DEFEITOS),
  };
  const resposta = await decidirRevisao(modulosDoCicloDeTeste(banco), processo, pedido, lerJson);
  assert.deepEqual(resposta, { ticket: "I-206.T9", resultado: "reprovado" });
  assert.deepEqual(
    decisoes(banco).map((d) => [d.ticket_id, d.resultado, d.motivo, d.defeitos]),
    [[9, "reprovado", "falta", DEFEITOS]],
  );
  assert.equal(carregarDemanda(banco, "I-206").rodadas.length, 2);
});

test("CA-5: reprovar a revisão integral sem defeitos ou com defeito incompleto não grava nada", async () => {
  const { banco, processo } = cenario("revisar_demanda", "concluida", "revisar_demanda", false);
  const reprovar = (defeitos?: unknown) =>
    decidirRevisao(
      modulosDoCicloDeTeste(banco),
      processo,
      {
        ticket: "I-206.T9",
        veredito: "reprovar",
        motivo: "falta",
        plano: "[]",
        ...(defeitos !== undefined && { defeitos: JSON.stringify(defeitos) }),
      },
      lerJson,
    );
  await assert.rejects(reprovar(), /reprovar a revisão integral exige --defeitos \(passe --defeitos com a lista/);
  await assert.rejects(reprovar([{ id: "D-1", descricao: "falha" }]), /defeitos\.0\.caso_concreto/);
  assert.deepEqual(decisoes(banco), []);
});

/** A revisão integral T9 depois de uma reprovação com D-1 e D-2 na T5, já concluída. */
function cenarioDaSegundaRevisaoIntegral() {
  const { banco, processo } = cenario("revisar_demanda", "concluida", "revisar_demanda", false);
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    tickets: [...ag.tickets, montarTicket("I-206", 5, "revisar_demanda", { estado: "concluido" }) as never],
  }));
  const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-206", ticket_id: 5 });
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    decisoes: [
      {
        demanda_id: "I-206",
        ticket_id: 5,
        decisao_id: 1,
        gate: "gate_revisao_demanda",
        resultado: "reprovado",
        motivo: "falta",
        defeitos: DEFEITOS,
        por: { tipo: "agente", trabalho_id },
        em,
      },
    ],
  }));
  evidenciar(banco, EVIDENCIAS_INTEGRAL);
  return { banco, processo };
}

test("CA-6 e CA-7: a decisão seguinte confere todos os defeitos e só aprova sem nenhum que persiste", async () => {
  const { banco, processo } = cenarioDaSegundaRevisaoIntegral();
  const decidir = (veredito: string, extra: object = {}) =>
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, { ticket: "I-206.T9", veredito, ...extra }, lerJson);
  await assert.rejects(decidir("aprovar"), /a conferência não cita D-1, D-2 \(passe --conferencia/);
  await assert.rejects(decidir("aprovar", { conferencia: conferenciaDe("corrigido") }), /a conferência não cita D-2/);
  await assert.rejects(
    decidir("aprovar", { conferencia: conferenciaDe("corrigido", "persiste") }),
    /não aprova com D-2 que persiste/,
  );
  assert.equal(decisoes(banco).length, 1);
  await decidir("aprovar", { conferencia: conferenciaDe("corrigido", "corrigido") });
  assert.equal(estadoDa(banco).demanda, "encerrar_demanda");
  assert.equal(decisoes(banco).length, 2);
});

test("CA-7: reprovar com D-n que persiste é aceito e grava a conferência com os novos defeitos", async () => {
  const { banco, processo } = cenarioDaSegundaRevisaoIntegral();
  const plano = {
    demanda_id: "I-206",
    criterios: [],
    rodadas: [{ demanda_id: "I-206", rodada_id: 1, titulo: "corrige", e2e: false }],
    tickets: [{ demanda_id: "I-206", ticket_id: 1, rodada_id: 1, titulo: "t", descricao: "d" }],
  };
  await decidirRevisao(
    modulosDoCicloDeTeste(banco),
    processo,
    {
      ticket: "I-206.T9",
      veredito: "reprovar",
      motivo: "D-2 persiste",
      plano: JSON.stringify(plano),
      defeitos: JSON.stringify([DEFEITOS[1]]),
      conferencia: conferenciaDe("corrigido", "persiste"),
    },
    lerJson,
  );
  const gravada = decisoes(banco).at(-1);
  assert.deepEqual(gravada?.defeitos, [DEFEITOS[1]]);
  assert.deepEqual(gravada.conferencia, JSON.parse(conferenciaDe("corrigido", "persiste")));
});

test("CA-1 e CA-7: a revisão de rodada exige --defeitos ao reprovar e não os leva ao aprovar", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  const correcoes = JSON.stringify([{ titulo: "a", descricao: "b" }]);
  const decidir = (veredito: string, extra: object = {}) =>
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, { ticket: "I-206.T9", veredito, ...extra }, lerJson);
  await assert.rejects(
    decidir("reprovar", { motivo: "falta", correcoes }),
    /reprovar a revisão da rodada exige --defeitos/,
  );
  await assert.rejects(decidir("aprovar", { defeitos: JSON.stringify(DEFEITOS) }), /aprovar não leva --defeitos/);
  await assert.rejects(
    decidir("aprovar", { conferencia: conferenciaDe("corrigido") }),
    /a conferência cita D-1, que a reprovação anterior não tem/,
  );
  assert.deepEqual(decisoes(banco), []);
});

test("veredito fora de aprovar|reprovar, opção que falta ou sobra e ticket alheio não gravam nada", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  const decidir = (veredito: string, extra: object = {}, ticket = "I-206.T9") =>
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, { ticket, veredito, ...extra }, lerJson);
  await assert.rejects(decidir("talvez"), { message: 'veredito "talvez" inválido (use aprovar ou reprovar)' });
  await assert.rejects(decidir("reprovar"), { message: "reprovar exige --motivo (passe --motivo)" });
  await assert.rejects(decidir("reprovar", { motivo: "m" }), {
    message: "reprovar exige --correcoes (passe --correcoes)",
  });
  await assert.rejects(decidir("reprovar", { motivo: "m", correcoes: "{" }), SyntaxError);
  await assert.rejects(
    decidir("reprovar", { motivo: "m", correcoes: "{}", defeitos: JSON.stringify(DEFEITOS) }),
    /vetor/,
  );
  for (const opcao of ["motivo", "correcoes", "plano"]) {
    await assert.rejects(decidir("aprovar", { [opcao]: "m" }), { message: /^aprovar não leva/ });
  }
  await assert.rejects(decidir("aprovar", {}, "I-206.T3"), {
    message: "o agente só age no próprio ticket (aja em I-206.T9)",
  });
  await assert.rejects(decidir("aprovar", {}, "T-9"), /I-206\.T9/);
  assert.deepEqual(decisoes(banco), []);
});

test("o ticket que não é de revisão não decide", async () => {
  const { banco, processo } = cenario("em_execucao", "implementar", "implementar");
  await assert.rejects(
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, { ticket: "I-206.T9", veredito: "aprovar" }, lerJson),
    {
      message: "o ticket I-206.T9 é de implementar, não de revisão (só ticket de revisão decide)",
    },
  );
});

test("execução terminada, inclusive durante a leitura do JSON, não grava", async () => {
  const { banco, processo } = cenario("em_execucao", "revisar_rodada", "revisar_rodada");
  const encerrar = () => banco.prepare("UPDATE processo_do_trabalho SET fim = ? WHERE id = ?").run(em, processo.id);
  const pedido = { ticket: "I-206.T9", veredito: "reprovar", motivo: "m", correcoes: "[]" };
  await assert.rejects(
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, pedido, (valor) => {
      encerrar();
      return lerJson(valor);
    }),
    /já terminou/,
  );
  await assert.rejects(
    decidirRevisao(modulosDoCicloDeTeste(banco), processo, { ticket: "I-206.T9", veredito: "aprovar" }, lerJson),
    /já terminou/,
  );
  assert.deepEqual(decisoes(banco), []);
});
