import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { fabricaDeBancosTemporarios } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { somarMeses } from "../../../../shared/nucleo/periodo.ts";
import { registrarProjeto } from "../../../../../apoio-testes/demandas_de_teste.ts";
import { MOTIVO_APROVACAO_AUTOMATICA_PR } from "../../processo/publico.ts";
import { registrarEventoDeInteracao, inicioDaMedicao } from "../armazenamento/eventos_de_interacao.ts";
import { consultarInteracaoDoAuditor } from "./interacao_do_auditor.ts";

type LeituraDeAndamentos = Parameters<typeof consultarInteracaoDoAuditor>[1];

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
    INSERT INTO trabalho_agentico VALUES ('sessao-planejar', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'conv');
    INSERT INTO trabalho_agentico VALUES ('sessao-pr', 'ticket', 'I-1.T2', 'I-1', 'autonomo', 'conv');`);
  registrarEventoDeInteracao(banco, {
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
  registrarEventoDeInteracao(banco, {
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
  registrarEventoDeInteracao(banco, {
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
  registrarEventoDeInteracao(banco, {
    tipo: "mensagem_livre",
    sessao: "sessao-pr",
    etapa: "entender_e_desenhar",
    projeto: "loja",
    demanda: "I-1",
    instante,
  });
  registrarEventoDeInteracao(banco, {
    tipo: "mensagem_livre",
    sessao: "sessao-inexistente",
    etapa: "entender_e_desenhar",
    projeto: "loja",
    demanda: "I-1",
    instante,
  });
  registrarEventoDeInteracao(banco, {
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
  } as unknown as LeituraDeAndamentos;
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
  } as unknown as LeituraDeAndamentos;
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
    { andamentos: () => [] },
    { de: mes, ate: mes },
    { agora: () => inicio },
  );
  assert.ok(resultado.etapas.every((etapa) => etapa.percentual === null));
  assert.ok(resultado.gates.every((gate) => gate.aprovadoSemMudanca === null));
  assert.ok(resultado.artefatosPorEtapa.every((daEtapa) => daEtapa.artefatos.every((a) => a.gerados === 0)));
  assert.deepEqual(resultado.periodoMedido, { inicio, fim: `${somarMeses(mes, 1)}-01T00:00:00.000Z` });
  const noMesSeguinte = consultarInteracaoDoAuditor(
    banco,
    { andamentos: () => [] },
    { de: somarMeses(mes, 1), ate: somarMeses(mes, 1) },
    { agora: () => inicio },
  );
  assert.equal(noMesSeguinte.periodoMedido.inicio, `${somarMeses(mes, 1)}-01T00:00:00.000Z`);
});

test("telas: visitas, cliques por visita e rolagem até o fim por página, com filtro de projeto e sem dados", () => {
  const inicio = inicioDaMedicao(banco);
  const instante = new Date(Date.parse(inicio) + 1000).toISOString();
  const mes = mesDe(instante);
  for (const nome of ["loja", "site"])
    registrarProjeto(banco, {
      nome,
      raiz_git: `/repos/${nome}`,
      branch_base: "main",
      hospedagem: "github",
      chave_sonarqube: nome,
    });
  const visitar = (
    visita: string,
    pagina: "metricas" | "heatmap",
    cliques: number,
    rolada: boolean,
    projeto?: string,
  ) => {
    const contexto = { visita, instante, ...(projeto === undefined ? {} : { projeto }) };
    registrarEventoDeInteracao(banco, { tipo: "visita_de_tela", pagina, ...contexto });
    for (let i = 0; i < cliques; i++)
      registrarEventoDeInteracao(banco, { tipo: "clique_na_visita", elemento: "botao", ...contexto });
    if (rolada) registrarEventoDeInteracao(banco, { tipo: "fim_da_visita", ...contexto });
  };
  visitar("m1", "metricas", 4, true);
  visitar("m2", "metricas", 3, false);
  visitar("m3", "metricas", 3, false);
  visitar("m4", "metricas", 0, false);
  visitar("h1", "heatmap", 1, true, "loja");
  visitar("h2", "heatmap", 2, false, "site");
  registrarEventoDeInteracao(banco, { tipo: "clique_na_visita", elemento: "link", visita: "antiga", instante });
  const cicloDeVida = { andamentos: () => [] } as unknown as LeituraDeAndamentos;
  const consultar = (projeto?: string) => {
    const resultado = consultarInteracaoDoAuditor(
      banco,
      cicloDeVida,
      { projeto, de: mes, ate: mes },
      { agora: () => instante },
    );
    return Object.fromEntries(resultado.telas.map((tela) => [tela.pagina, tela]));
  };
  const todos = consultar();
  assert.deepEqual(todos.metricas, {
    pagina: "metricas",
    visitas: 4,
    cliques: 10,
    roladas: 1,
    cliquesPorVisita: 2.5,
    taxaDeRolagemAteOFim: 25,
  });
  assert.equal(todos.heatmap?.visitas, 2);
  assert.deepEqual(todos.chat, {
    pagina: "chat",
    visitas: 0,
    cliques: 0,
    roladas: 0,
    cliquesPorVisita: null,
    taxaDeRolagemAteOFim: null,
  });
  const daLoja = consultar("loja");
  assert.equal(daLoja.metricas, undefined);
  assert.deepEqual(daLoja.heatmap, {
    pagina: "heatmap",
    visitas: 1,
    cliques: 1,
    roladas: 1,
    cliquesPorVisita: 1,
    taxaDeRolagemAteOFim: 100,
  });
});
