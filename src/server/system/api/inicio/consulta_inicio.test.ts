import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import {
  cenarioDoInicio,
  em,
  gravarDemandaComRespostasPropostas,
  rodada,
  ticket,
} from "../../../../../apoio-testes/cenarios/cenario_do_inicio.ts";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Endereco, type PrevisaoDosGates } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { gravarComentarioDoPR } from "../../../../modulos/ciclo_de_vida/processo/publico.ts";
import { motorDoBanco } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import { relogioDoSistema, relogioFixo } from "../../../../shared/nucleo/relogio.ts";
import { DadosDoInicio } from "../contrato/inicio.ts";
import type { SessaoDeDemanda } from "../sessoes/historico_demanda.ts";
import { consultarInicio } from "./consulta_inicio.ts";
import { trabalhoVivoDaSessao } from "../demandas/leituras/pendencias.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import { configuracao, salvarConfiguracao } from "../../../../modulos/ciclo_de_vida/despacho/publico.ts";
import { AUDITOR } from "../../../../shared/nucleo/demanda/ator.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();

function cenario(): DatabaseSync {
  const { banco } = abrirBancoTemporario();
  cenarioDoInicio(banco);
  return banco;
}

/** O Início do cenário, sem sessão viva. */
function consultarInicioDoCenario() {
  const banco = cenario();
  return consultarInicio(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    relogioDoSistema,
    () => undefined,
  );
}

const viva = (atividade?: string) => ({
  execucao: "x",
  ocupado: true,
  desde: em(31),
  dialogos: [],
  ...(atividade && { atividade }),
});

test("I-488: o ticket que volta sozinho leva volta_em ao Início, e reaberto antes do horário deixa de esperar", () => {
  const banco = cenario();
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-330", "em_execucao", {
      rodadas: [rodada("I-330", 1, "implementar")],
      tickets: [ticket("I-330", 1, "implementar", "falhou", { rodada_id: 1, estado_alterado_em: em(0) })],
      tentativas: [
        {
          ticket: Endereco.doTicket("I-330", 1),
          numero: 1,
          inicio: em(0),
          fim: em(0),
          processo_id: "x330",
          resultado: { tipo: "falha_infraestrutura", causa: "servico_externo_inacessivel", motivo: "sem registro" },
        },
      ],
    }),
  );
  salvarConfiguracao(banco, { ...configuracao(banco), agendadorAtivo: true });
  const relogio = relogioFixo(em(1));
  const cicloDeVida = montarCicloDeVidaDoBanco(banco, { relogio });
  const doTicket = () =>
    DadosDoInicio.parse(
      consultarInicio(banco, cicloDeVida, montarDemandasDoBanco(banco), relogio, () => undefined),
    ).aguarda.filter((pendencia) => pendencia.item === "I-330.T1");
  assert.deepEqual(
    doTicket().map((p) => [p.tipo, p.motivo, p.volta_em, p.condicao]),
    [["retomada_automatica", "sem registro", em(2), undefined]],
  );
  const reaberto = cicloDeVida.reabrir({ demanda_id: "I-330", ticket_id: 1 }, "tente de novo", AUDITOR);
  assert.equal(reaberto.estado, "aberto");
  assert.deepEqual(doTicket(), []);
});

test("aguarda: as Pendências da regra única, das que destravam mais demandas e, no empate, da mais antiga", () => {
  const { aguarda } = consultarInicioDoCenario();
  const comum = (id: string, destrava = 0) => ({ demanda: id, projeto: "loja", titulo: `demanda ${id}`, destrava });
  const inicioDosTempos = "2026-01-01T00:00:00.000Z";
  assert.deepEqual(aguarda, [
    {
      tipo: "gate_humano",
      item: "I-303.R2",
      motivo: "PR #7 da rodada aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "desenvolvimento",
      desde: inicioDosTempos,
      ...comum("I-303", 1),
      rodada: "I-303.R2",
    },
    {
      tipo: "gate_humano",
      item: "I-303.R5",
      motivo: "PR da rodada aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "desenvolvimento",
      desde: inicioDosTempos,
      ...comum("I-303", 1),
      rodada: "I-303.R5",
    },
    {
      tipo: "item_bloqueado",
      item: "I-303.T6",
      motivo: "Tentativas esgotadas: testes falharam",
      acao_esperada: "reabrir_com_instrucao",
      fase: "desenvolvimento",
      desde: em(6),
      ...comum("I-303", 1),
      rodada: "I-303.R4",
    },
    {
      tipo: "dialogo_do_agente",
      item: "I-303.T3",
      motivo: "A conversa da sessão aguarda o Auditor",
      acao_esperada: "responder",
      fase: "desenvolvimento",
      desde: em(41),
      ...comum("I-303", 1),
      rodada: "I-303.R3",
      sessao: "s-ajustes",
    },
    {
      tipo: "gate_humano",
      item: "I-301",
      motivo: "Aprovação da demanda aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "demanda",
      desde: inicioDosTempos,
      ...comum("I-301"),
    },
    {
      tipo: "gate_humano",
      item: "I-302",
      motivo: "Aprovação do planejamento aguarda decisão",
      acao_esperada: "decidir_gate",
      fase: "planejamento",
      desde: inicioDosTempos,
      ...comum("I-302"),
    },
    {
      tipo: "item_bloqueado",
      item: "I-304.T8",
      motivo: "Tentativas esgotadas",
      acao_esperada: "reabrir_com_instrucao",
      fase: "encerramento",
      desde: em(8),
      ...comum("I-304"),
    },
    {
      tipo: "revisao_parada",
      item: "I-307",
      motivo:
        "A revisão integral foi rejeitada: o ticket 9 está cancelado (conclua todo o trabalho pendente antes da revisão integral)",
      acao_esperada: "reabrir_com_instrucao",
      fase: "encerramento",
      desde: em(9),
      ...comum("I-307"),
    },
    {
      tipo: "revisao_parada",
      item: "I-309",
      motivo: "A revisão integral não começou; veja o log do serviço (journalctl --user -u fabriquinha)",
      acao_esperada: "reabrir_com_instrucao",
      fase: "encerramento",
      desde: em(10),
      ...comum("I-309"),
    },
    {
      tipo: "dialogo_do_agente",
      item: "I-300.T1",
      motivo: "A conversa da sessão aguarda o Auditor",
      acao_esperada: "responder",
      fase: "demanda",
      desde: em(40),
      ...comum("I-300"),
      sessao: "s-conversa",
    },
  ]);
});

test("trabalhoVivoDaSessao: o diálogo traz a pergunta do processo vivo; a conversa, não", () => {
  const sessao: SessaoDeDemanda = {
    sessao: "s1",
    projeto: "loja",
    demanda: "I-303",
    titulo: "demanda I-303",
    rodada: "I-303.R4",
    ticket: "I-303.T5",
    etapa: "implementar",
    modo: "interativo",
    estado: "aguardando_humano",
    pendencia: {
      tipo: "dialogo_do_agente",
      item: "I-303.T5",
      motivo: "O agente pergunta: Qual ordem?",
      acao_esperada: "responder",
      desde: em(9),
    },
    desde: em(9),
    inicio: em(1),
    resultado: "concluida",
  };
  const comPergunta = () => ({
    ...viva(),
    dialogos: [{ type: "extension_ui_request" as const, id: "d", method: "select", title: "Qual ordem?", em: em(9) }],
  });
  assert.deepEqual(trabalhoVivoDaSessao(sessao, comPergunta), {
    ticket: Endereco.doTicket("I-303", 5),
    pergunta: "Qual ordem?",
    desde: em(9),
  });
  assert.equal(trabalhoVivoDaSessao(sessao, () => undefined).pergunta, undefined);
});

test("aguarda: o merge final do PR da demanda e o despacho parado com o agendador desligado", () => {
  const { banco } = abrirBancoTemporario();
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/repos/loja', 'main', 'github', 'k')`);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-310", "encerrar_demanda", {
      tickets: [ticket("I-310", 1, "encerrar_demanda", "aberto")],
      encerramento: {
        demanda_id: "I-310",
        branch: "fabriquinha/I-310",
        base: "main",
        limpeza_pendente: [],
        aguardando_merge_humano: true,
      },
      pull_requests: [{ numero: 12, url: "https://pr/12", head: "abc", estado: "aberto", atualizado_em: em(2) }],
    }),
  );
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-311", "em_execucao", {
      rodadas: [rodada("I-311", 1, "implementar")],
      tickets: [ticket("I-311", 5, "implementar", "aberto", { rodada_id: 1 })],
    }),
  );
  const tipos = () =>
    consultarInicio(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogioDoSistema,
      () => undefined,
    ).aguarda.map((p) => [p.tipo, p.item, p.motivo, p.desde]);
  assert.deepEqual(tipos(), [
    ["acao_externa", "I-310", "Integrar o PR final #12 na plataforma", em(1)],
    ["despacho_parado", "I-311.T5", "Ticket aberto e elegível, com o agendador desligado", em(5)],
  ]);
  banco.exec("UPDATE configuracao SET agendador_ativo = 1");
  assert.deepEqual(
    tipos().map(([tipo]) => tipo),
    ["acao_externa"],
  );
});

test("aguarda: a resposta proposta vira pendência própria, com o agendador ligado ou desligado, até todas serem aceitas ou a demanda voltar à revisão", () => {
  const { banco } = abrirBancoTemporario();
  const [primeira, segunda] = gravarDemandaComRespostasPropostas(banco, ["t1", "t2"]);
  assert.ok(primeira && segunda);
  const aguarda = () =>
    consultarInicio(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogioDoSistema,
      () => undefined,
    ).aguarda.map((p) => [p.tipo, p.item, p.acao_esperada, p.fase]);
  const daResposta = [["resposta_a_comentario", "I-320", "responder", "encerramento"]];
  const doDespacho = [["despacho_parado", "I-320.T2", "executar", "encerramento"]];
  const comAgendador = (ligado: number) => {
    banco.exec(`UPDATE configuracao SET agendador_ativo = ${String(ligado)}`);
    return aguarda();
  };
  assert.deepEqual(comAgendador(0), daResposta);
  assert.deepEqual(comAgendador(1), daResposta);
  gravarComentarioDoPR(banco, { ...primeira, estado: "aceita" });
  assert.deepEqual(comAgendador(1), daResposta);
  banco.exec("UPDATE processo_demanda SET estado = 'revisar_demanda' WHERE demanda_id = 'I-320'");
  assert.ok(comAgendador(1).every(([tipo]) => tipo !== "resposta_a_comentario"));
  banco.exec("UPDATE processo_demanda SET estado = 'encerrar_demanda' WHERE demanda_id = 'I-320'");
  gravarComentarioDoPR(banco, { ...segunda, estado: "aceita" });
  assert.deepEqual(comAgendador(1), []);
  assert.deepEqual(comAgendador(0), doDespacho);
});

test("I-443: a resposta proposta no PR da rodada vai para Você com o agendador ligado e sai quando a thread deixa de esperar", () => {
  const { banco } = abrirBancoTemporario();
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/repos/loja', 'main', 'github', 'k')`);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-330", "em_execucao", {
      rodadas: [rodada("I-330", 1, "encerrar_rodada")],
      tickets: [ticket("I-330", 2, "encerrar_rodada", "aberto", { rodada_id: 1 })],
      pull_requests: [
        { rodada_id: 1, numero: 7, url: "https://pr/7", head: "abc", estado: "aberto", atualizado_em: em(2) },
      ],
    }),
  );
  const comentario = {
    demanda_id: "I-330",
    pr: 7,
    rodada_id: 1,
    ticket_id: 2,
    thread: "t1",
    autor: "ana",
    texto: "e a lista vazia?",
    url: "https://pr/7#t1",
    resposta: "Corrigido no commit abc1234.",
    desfecho: "corrigido" as const,
  };
  const aguarda = () =>
    consultarInicio(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogioDoSistema,
      () => undefined,
    ).aguarda.map((p) => [p.tipo, p.item, p.motivo, p.acao_esperada]);
  banco.exec("UPDATE configuracao SET agendador_ativo = 1");

  gravarComentarioDoPR(banco, { ...comentario, estado: "proposta" });
  assert.deepEqual(aguarda(), [
    ["resposta_a_comentario", "I-330.R1", "Resposta a comentário do PR aguarda o seu aval", "responder"],
  ]);

  gravarComentarioDoPR(banco, { ...comentario, estado: "aberto" });
  assert.deepEqual(aguarda(), []);
});

test("aguarda: a revisão parada vem da regra pura, com o agora do teste e sem abrir a revisão", () => {
  const banco = cenario();
  const aguarda = (agora: string) =>
    consultarInicio(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      relogioFixo(agora),
      () => undefined,
    ).aguarda.filter((p) => p.demanda === "I-308");
  assert.deepEqual(aguarda(new Date().toISOString()), []);
  const daqui3Minutos = new Date(Date.now() + 3 * 60_000).toISOString();
  assert.deepEqual(
    aguarda(daqui3Minutos).map((p) => [p.tipo, p.motivo]),
    [["revisao_parada", "A revisão integral não começou; veja o log do serviço (journalctl --user -u fabriquinha)"]],
  );
  assert.doesNotMatch(readFileSync(new URL("./consulta_inicio.ts", import.meta.url), "utf8"), /iniciarRevisaoDemanda/);
  assert.equal(
    (banco.prepare("SELECT estado FROM processo_demanda WHERE demanda_id = 'I-308'").get() as { estado: string })
      .estado,
    "em_execucao",
  );
});

test("rodando: as sessões que rodam com o que o agente faz, ou o título do ticket", () => {
  const banco = cenario();
  const fazendo = (dados: DadosDoInicio) => dados.rodando.map((s) => [s.sessao, s.fazendo]);
  assert.deepEqual(
    fazendo(
      consultarInicio(
        banco,
        montarCicloDeVidaDoBanco(banco),
        montarDemandasDoBanco(banco),
        relogioDoSistema,
        () => undefined,
      ),
    ),
    [
      ["s-titulo", "Busca por cupom"],
      ["s-viva", undefined],
    ],
  );
  assert.deepEqual(
    fazendo(
      consultarInicio(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), relogioDoSistema, (s) =>
        s === "s-viva" ? viva("lendo src/cupom.ts") : viva(),
      ),
    ),
    [
      ["s-titulo", "Busca por cupom"],
      ["s-viva", "lendo src/cupom.ts"],
    ],
  );
});

test("rodando, sem situação injetada: o processo vivo vem das Sessões, só das sessões com execução aberta", (t) => {
  const banco = cenario();
  t.mock.method(motorDoBanco(banco), "situacao", (sessao: string) =>
    sessao === "s-viva" ? viva("lendo src/cupom.ts") : undefined,
  );
  assert.deepEqual(
    consultarInicio(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), relogioDoSistema).rodando.map(
      (s) => [s.sessao, s.fazendo],
    ),
    [
      ["s-titulo", "Busca por cupom"],
      ["s-viva", "lendo src/cupom.ts"],
    ],
  );
});

test("board: um cartão por demanda fora da execução e um por rodada aberta nela, só das em andamento", () => {
  const dados = consultarInicioDoCenario();
  assert.equal(dados.quantidadeEmAndamento, 9);
  assert.deepEqual(
    dados.board.map((c) => [c.coluna, c.ref, c.ticket?.ref, c.ticket?.estado, c.ticket?.modo, c.outros, c.bloqueios]),
    [
      ["entender_e_desenhar", "I-300", "I-300.T1", "aberto", "interativo", 0, []],
      ["gate_demanda", "I-301", "I-301.T1", "em_execucao", undefined, 0, []],
      ["gate_planejamento", "I-302", undefined, undefined, undefined, 0, []],
      ["gate_pr", "I-303.R2", undefined, undefined, undefined, 0, []],
      ["ajustar_resultado", "I-303.R3", "I-303.T3", "em_execucao", "interativo", 0, []],
      ["implementar", "I-303.R4", "I-303.T5", "em_execucao", "autonomo", 3, []],
      ["gate_pr", "I-303.R5", undefined, undefined, undefined, 0, []],
      ["encerrar_demanda", "I-304", "I-304.T8", "falhou", undefined, 0, []],
      ["revisar_demanda", "I-305", undefined, undefined, undefined, 0, ["I-303"]],
      ["implementar", "I-307", undefined, undefined, undefined, 0, []],
      ["implementar", "I-308", undefined, undefined, undefined, 0, []],
      ["implementar", "I-309", undefined, undefined, undefined, 0, []],
    ],
  );
  assert.deepEqual(
    dados.board.filter((c) => c.ticket?.pi_ativo).map((c) => c.ticket?.ref),
    ["I-303.T5"],
  );
  assert.deepEqual(dados.board[0], {
    coluna: "entender_e_desenhar",
    ref: "I-300",
    demanda: "I-300",
    projeto: "loja",
    titulo: "demanda I-300",
    ticket: { ref: "I-300.T1", etapa: "entender_e_desenhar", estado: "aberto", modo: "interativo" },
    outros: 0,
    bloqueios: [],
  });
});

const problema = (demanda_id: string, numero: number, passo: string, ticket_id: number) => ({
  demanda_id,
  numero,
  origem: "fabriquinha",
  passo,
  descricao: "falhou",
  registrado_em: em(numero),
  ticket_id,
});

test("problemasPosEncerramento: a reaberta com o último passo e a travada com o motivo, sem as que não voltaram (CA-6, CA-7)", () => {
  const { banco } = abrirBancoTemporario();
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/repos/loja', 'main', 'github', 'k')`);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-320", "revisar_demanda", {
      tickets: [ticket("I-320", 1, "revisar_demanda", "aberto"), ticket("I-320", 2, "revisar_demanda", "aberto")],
      problemas: [problema("I-320", 1, "check_final", 1), problema("I-320", 2, "manual", 2)],
    }),
  );
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-321", "encerrar_demanda", {
      tickets: [ticket("I-321", 1, "encerrar_demanda", "falhou")],
      tentativas: [
        {
          ticket: Endereco.doTicket("I-321", 1),
          numero: 1,
          inicio: em(0),
          fim: em(6),
          processo_id: "x1",
          resultado: { tipo: "interrompida", por: { tipo: "fabriquinha" }, motivo: "check final falhou" },
        },
      ],
    }),
  );
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-322", "encerrar_demanda", {
      tickets: [ticket("I-322", 1, "revisar_demanda", "cancelado"), ticket("I-322", 2, "encerrar_demanda", "aberto")],
      problemas: [problema("I-322", 1, "integracao", 1)],
    }),
  );
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-323", "revisar_demanda"));
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-324", "concluida", {
      tickets: [ticket("I-324", 1, "revisar_demanda", "concluido")],
      problemas: [problema("I-324", 1, "limpeza", 1)],
    }),
  );
  const dados = consultarInicio(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    relogioDoSistema,
    () => undefined,
  );
  const identificacao = (id: string) => ({ demanda: id, projeto: "loja", titulo: `demanda ${id}` });
  assert.deepEqual(dados.problemasPosEncerramento, [
    { ...identificacao("I-320"), situacao: "reaberta", passo: "manual" },
    { ...identificacao("I-321"), situacao: "travada_no_encerramento", motivo: "check final falhou" },
    { ...identificacao("I-322"), situacao: "reaberta", passo: "integracao" },
  ]);
  assert.deepEqual(DadosDoInicio.parse(dados), dados);
});

test("problemasPosEncerramento: a travada sem tentativa não traz motivo, e sem reaberta nem travada a lista vem vazia (CA-8)", () => {
  assert.deepEqual(consultarInicioDoCenario().problemasPosEncerramento, [
    { demanda: "I-304", projeto: "loja", titulo: "demanda I-304", situacao: "travada_no_encerramento" },
  ]);
  const { banco } = abrirBancoTemporario();
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('loja', '/repos/loja', 'main', 'github', 'k')`);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-325", "revisar_demanda"));
  const { problemasPosEncerramento } = consultarInicio(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    relogioDoSistema,
    () => undefined,
  );
  assert.deepEqual(problemasPosEncerramento, []);
});

test("previsao: o último cálculo do Ciclo de Vida, das demandas em andamento e sem a que parou num gate (CA-1, CA-8, CA-9)", () => {
  const banco = cenario();
  const cicloDeVida = montarCicloDeVidaDoBanco(banco);
  const previsaoCalculada: PrevisaoDosGates = {
    calculadaEm: em(5),
    total: { restanteMs: 7_200_000, chegaEm: em(59) },
    demandas: [
      {
        demanda: "I-300",
        chegada: { gate: "gate_demanda", restanteMs: 1_800_000, chegaEm: em(35) },
        fim: { semPrevisao: "ainda não há histórico" },
      },
      {
        demanda: "I-303",
        chegada: { gate: "gate_pr", restanteMs: 7_200_000, chegaEm: em(59), iniciaEm: em(30) },
        fim: { restanteMs: 3_000_000, chegaEm: em(58) },
      },
      { demanda: "I-304", semPrevisao: "o ticket falhou e espera o Auditor" },
      {
        demanda: "I-306",
        chegada: { gate: "gate_pr", restanteMs: 60_000, chegaEm: em(6) },
        fim: { restanteMs: 120_000, chegaEm: em(7) },
      },
    ],
  };
  const dados = consultarInicio(
    banco,
    { ...cicloDeVida, previsaoDosGates: () => previsaoCalculada },
    montarDemandasDoBanco(banco),
    relogioDoSistema,
    () => undefined,
  );
  assert.deepEqual(dados.previsao, {
    calculada_em: em(5),
    total: { restante_ms: 7_200_000, chega_em: em(59) },
    demandas: [
      {
        demanda: "I-300",
        projeto: "loja",
        titulo: "demanda I-300",
        previsao: {
          gate: "gate_demanda",
          restante_ms: 1_800_000,
          chega_em: em(35),
          fim: { sem_previsao: "ainda não há histórico" },
        },
      },
      {
        demanda: "I-303",
        projeto: "loja",
        titulo: "demanda I-303",
        previsao: {
          gate: "gate_pr",
          restante_ms: 7_200_000,
          chega_em: em(59),
          inicia_em: em(30),
          fim: { restante_ms: 3_000_000, chega_em: em(58) },
        },
      },
      {
        demanda: "I-304",
        projeto: "loja",
        titulo: "demanda I-304",
        previsao: { sem_previsao: "o ticket falhou e espera o Auditor" },
      },
    ],
  });
  assert.deepEqual(DadosDoInicio.parse(dados), dados);
});

test("previsao: sem demanda prevista, a lista vem vazia e sem total (CA-11)", () => {
  const banco = cenario();
  const cicloDeVida = montarCicloDeVidaDoBanco(banco);
  const { previsao } = consultarInicio(
    banco,
    { ...cicloDeVida, previsaoDosGates: () => ({ calculadaEm: em(5), demandas: [] }) },
    montarDemandasDoBanco(banco),
    relogioDoSistema,
    () => undefined,
  );
  assert.deepEqual(previsao, { calculada_em: em(5), demandas: [] });
});
