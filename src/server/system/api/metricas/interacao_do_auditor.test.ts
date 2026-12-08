import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { somarMeses } from "../../../../shared/nucleo/periodo.ts";
import { registrarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { gravarEventoDeInteracao, inicioDaMedicao } from "../../../../modulos/interacao/publico.ts";
import { MOTIVO_APROVACAO_AUTOMATICA_PR, type CicloDeVida } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { InteracaoDoAuditor } from "../contrato/metricas.ts";
import { consultarInteracaoDoAuditor } from "./interacao_do_auditor.ts";

const abrirBancoTemporario = fabricaDeBancosTemporarios();
let banco: ReturnType<typeof abrirBancoTemporario>["banco"];
beforeEach(() => {
  banco = abrirBancoTemporario().banco;
});

const mesDe = (instante: string) => instante.slice(0, 7);

test("conta taxa de recomendação e gate depois do início da medição", () => {
  const inicio = inicioDaMedicao(banco);
  const instante = new Date(Date.parse(inicio) + 1000).toISOString();
  const mes = mesDe(instante);
  registrarProjeto(banco, {
    nome: "loja",
    raiz_git: "/repos/loja",
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "loja",
  });
  banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
    VALUES ('I-1', 'loja', 'Título', 'problema', 'd', 'em_execucao', '${instante}', 'f', 's', 1, 'b-I-1');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
    VALUES ('I-1', 1, 'planejar', 'concluido', '${instante}');
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
    VALUES ('I-1', 2, 'implementar', 'concluido', '${instante}');
    INSERT INTO trabalho_agentico VALUES ('sessao-planejar', 'I-1', 1, 'autonomo', 'conv');
    INSERT INTO trabalho_agentico VALUES ('sessao-pr', 'I-1', 2, 'autonomo', 'conv');`);
  gravarEventoDeInteracao(banco, {
    tipo: "resposta_a_pergunta",
    sessao: "sessao-planejar",
    etapa: "planejar",
    projeto: "loja",
    demanda: "I-1",
    instante,
    pergunta: "Qual opção?",
    recomendada: "opção B",
    tipoDeResposta: "outra",
  });
  gravarEventoDeInteracao(banco, {
    tipo: "resposta_a_pergunta",
    sessao: "sessao-planejar",
    etapa: "planejar",
    projeto: "loja",
    demanda: "I-1",
    instante: new Date(Date.parse(instante) - 1).toISOString(),
    pergunta: "Confirmar?",
    recomendada: "sim",
    tipoDeResposta: "recomendada",
  });
  gravarEventoDeInteracao(banco, {
    tipo: "resposta_a_pergunta",
    sessao: "sessao-planejar",
    etapa: "planejar",
    projeto: "loja",
    demanda: "I-1",
    instante,
    pergunta: "Sem recomendação?",
    recomendada: null,
    tipoDeResposta: "sem_recomendacao",
  });
  gravarEventoDeInteracao(banco, {
    tipo: "mensagem_livre",
    sessao: "sessao-pr",
    etapa: "entender_e_desenhar",
    projeto: "loja",
    demanda: "I-1",
    instante,
  });
  gravarEventoDeInteracao(banco, {
    tipo: "mensagem_livre",
    sessao: "sessao-inexistente",
    etapa: "entender_e_desenhar",
    projeto: "loja",
    demanda: "I-1",
    instante,
  });
  gravarEventoDeInteracao(banco, {
    tipo: "mensagem_livre",
    sessao: "sessao-pr",
    etapa: "implementar",
    projeto: "loja",
    demanda: "I-1",
    instante,
  });
  const cicloDeVida = {
    andamentos: () => [
      {
        demanda: { id: "I-1", projeto: "loja" },
        tickets: [
          { ticket_id: 1, rodada_id: null },
          { ticket_id: 2, rodada_id: 7 },
        ],
        decisoes: [
          {
            gate: "gate_planejamento",
            resultado: "aprovado",
            ticket_id: 1,
            por: { tipo: "auditor" },
            em: instante,
          },
          {
            gate: "gate_planejamento",
            resultado: "aprovado",
            ticket_id: 1,
            por: { tipo: "auditor" },
            em: new Date(Date.parse(inicio) - 1).toISOString(),
          },
          {
            gate: "gate_planejamento",
            resultado: "aprovado",
            ticket_id: 1,
            por: { tipo: "agente" },
            em: instante,
          },
          {
            gate: "gate_demanda",
            resultado: "reprovado",
            ticket_id: 99,
            por: { tipo: "auditor" },
            em: instante,
          },
          {
            gate: "gate_pr",
            resultado: "aprovado",
            nota: 4,
            ticket_id: 2,
            por: { tipo: "auditor" },
            em: instante,
          },
          {
            gate: "gate_pr",
            resultado: "aprovado",
            ticket_id: 2,
            por: { tipo: "auditor" },
            em: instante,
          },
          {
            gate: "gate_pr",
            resultado: "aprovado",
            motivo: MOTIVO_APROVACAO_AUTOMATICA_PR,
            ticket_id: 2,
            por: { tipo: "auditor" },
            em: instante,
          },
          {
            gate: "gate_pr",
            resultado: "aprovado",
            motivo: MOTIVO_APROVACAO_AUTOMATICA_PR,
            ticket_id: 2,
            por: { tipo: "fabriquinha" },
            em: instante,
          },
          {
            gate: "gate_revisao_rodada",
            resultado: "aprovado",
            ticket_id: 2,
            por: { tipo: "auditor" },
            em: instante,
          },
        ],
      },
    ],
  } as unknown as CicloDeVida;
  const resultado = consultarInteracaoDoAuditor(banco, cicloDeVida, { de: mes, ate: mes }, { agora: () => instante });
  assert.deepEqual(
    resultado.etapas.find((etapa) => etapa.etapa === "planejar"),
    {
      etapa: "planejar",
      total: 2,
      recomendadas: 1,
      percentual: 50,
    },
  );
  InteracaoDoAuditor.parse(resultado);
  assert.deepEqual(
    resultado.gates.find((gate) => gate.gate === "gate_planejamento"),
    {
      gate: "gate_planejamento",
      total: 1,
      aprovadoSemMudanca: 0,
      semMudanca: 0,
      mudancas: {
        reprovacao: 0,
        ajuste_na_conversa: 0,
        resposta_fora_da_recomendada: 1,
        nota_abaixo_de_5: 0,
      },
    },
  );
  assert.deepEqual(
    resultado.gates.find((gate) => gate.gate === "gate_demanda"),
    {
      gate: "gate_demanda",
      total: 1,
      aprovadoSemMudanca: 0,
      semMudanca: 0,
      mudancas: {
        reprovacao: 1,
        ajuste_na_conversa: 0,
        resposta_fora_da_recomendada: 0,
        nota_abaixo_de_5: 0,
      },
    },
  );
  assert.deepEqual(
    resultado.gates.find((gate) => gate.gate === "gate_pr"),
    {
      gate: "gate_pr",
      total: 2,
      aprovadoSemMudanca: 0,
      semMudanca: 0,
      mudancas: {
        reprovacao: 0,
        ajuste_na_conversa: 2,
        resposta_fora_da_recomendada: 0,
        nota_abaixo_de_5: 1,
      },
    },
  );
});

test("filtra decisões fora do período e de outros projetos", () => {
  const inicio = inicioDaMedicao(banco);
  const instante = new Date(Date.parse(inicio) + 1000).toISOString();
  const mes = mesDe(instante);
  const cicloDeVida = {
    andamentos: () => [
      {
        demanda: { id: "I-1", projeto: "loja" },
        tickets: [],
        decisoes: [
          { gate: "gate_demanda", resultado: "reprovado", ticket_id: 1, por: { tipo: "auditor" }, em: instante },
        ],
      },
    ],
  } as unknown as CicloDeVida;
  const relogio = { agora: () => instante };
  for (const filtro of [
    { projeto: "loja", de: somarMeses(mes, 1), ate: somarMeses(mes, 1) },
    { projeto: "loja", de: somarMeses(mes, -1), ate: somarMeses(mes, -1) },
    { projeto: "site", de: mes, ate: mes },
  ]) {
    const resultado = consultarInteracaoDoAuditor(banco, cicloDeVida, filtro, relogio);
    assert.equal(resultado.gates.find((gate) => gate.gate === "gate_demanda")?.total, 0);
  }
});

test("sem eventos produz taxas sem dados", () => {
  const inicio = inicioDaMedicao(banco);
  const mes = mesDe(inicio);
  const resultado = consultarInteracaoDoAuditor(
    banco,
    { andamentos: () => [] } as unknown as CicloDeVida,
    { de: mes, ate: mes },
    { agora: () => inicio },
  );
  InteracaoDoAuditor.parse(resultado);
  assert.ok(resultado.etapas.every((etapa) => etapa.percentual === null));
  assert.ok(resultado.gates.every((gate) => gate.aprovadoSemMudanca === null));
});
