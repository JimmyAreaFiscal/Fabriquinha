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
  assert.deepEqual(resultado.artefatos, []);
});

test("artefatos: taxa de abertura e de leitura até o fim por tipo, com o PR só de abertura", () => {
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
  const demandas = ["I-1", "I-2", "I-3", "I-4"];
  for (const id of demandas)
    banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('${id}', 'loja', 'Título', 'problema', 'd', 'em_execucao', '${instante}', 'f', 's', 1, 'b-${id}');
      INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('p-${id}', '${id}', 'plano', '{}', '${instante}');`);
  banco.exec(`INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em)
      VALUES ('I-1', 1, 'planejar', 'concluido', '${instante}');
    INSERT INTO rodada VALUES ('I-1', 1, 't', 'implementar', '${instante}', 0, 'b');
    INSERT INTO evidencia_demanda (id, demanda_id, ticket_id, tipo, dados, em) VALUES ('d1', 'I-1', 1, 'desenho_solucao', '{}', '${instante}');
    INSERT INTO evidencia_demanda (id, demanda_id, rodada_id, tipo, dados, em) VALUES ('pr1', 'I-1', 1, 'pr_aberto', '{}', '${instante}');
    INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('antiga', 'I-2', 'aula_codigo', '{}', '${new Date(Date.parse(inicio) - 1000).toISOString()}');
    INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('aula', 'I-3', 'aula_codigo', '{}', '${instante}');`);
  const evento = (tipo: "abertura_de_artefato" | "fim_de_artefato", demanda: string, resto: object) =>
    gravarEventoDeInteracao(banco, {
      tipo,
      projeto: "loja",
      demanda,
      instante,
      tipoDeArtefato: "plano",
      classe: "dados",
      ...resto,
    });
  evento("abertura_de_artefato", "I-1", {});
  evento("abertura_de_artefato", "I-1", {});
  evento("fim_de_artefato", "I-1", {});
  evento("abertura_de_artefato", "I-2", {});
  evento("fim_de_artefato", "I-3", {});
  evento("abertura_de_artefato", "I-1", { tipoDeArtefato: "desenho_solucao", ticket: "I-1.T1" });
  evento("abertura_de_artefato", "I-1", { tipoDeArtefato: "pr", rodada: "I-1.R1", classe: "pr" });
  const cicloDeVida = {
    andamentos: () =>
      [...demandas, "I-9"].map((id) => ({
        demanda: { id, projeto: id === "I-9" ? "site" : "loja" },
        tickets: [],
        decisoes: [],
      })),
  } as unknown as CicloDeVida;
  const resultado = consultarInteracaoDoAuditor(
    banco,
    cicloDeVida,
    { projeto: "loja", de: mes, ate: mes },
    { agora: () => instante },
  );
  InteracaoDoAuditor.parse(resultado);
  assert.deepEqual(resultado.artefatos, [
    { tipo: "aula_codigo", gerados: 1, abertos: 0, lidosAteOFim: 0, taxaDeAbertura: 0, taxaDeLeituraAteOFim: null },
    { tipo: "desenho_solucao", gerados: 1, abertos: 1, lidosAteOFim: 0, taxaDeAbertura: 100, taxaDeLeituraAteOFim: 0 },
    { tipo: "plano", gerados: 4, abertos: 2, lidosAteOFim: 1, taxaDeAbertura: 50, taxaDeLeituraAteOFim: 50 },
    { tipo: "pr", gerados: 1, abertos: 1, lidosAteOFim: null, taxaDeAbertura: 100, taxaDeLeituraAteOFim: null },
    { tipo: "pr_aberto", gerados: 1, abertos: 0, lidosAteOFim: 0, taxaDeAbertura: 0, taxaDeLeituraAteOFim: null },
  ]);
});

test("artefatos: evidência com anexo só é lida até o fim pelo fim do anexo, não pelo dos dados", () => {
  const inicio = inicioDaMedicao(banco);
  const instante = new Date(Date.parse(inicio) + 1000).toISOString();
  const mes = mesDe(instante);
  registrarProjeto(banco, {
    nome: "oficina",
    raiz_git: "/repos/oficina",
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "oficina",
  });
  const casos = [
    { demanda: "I-71", tipo: "video_demonstracao", classe: "video" },
    { demanda: "I-72", tipo: "mensagem_pr", classe: "texto" },
    { demanda: "I-73", tipo: "desenho_solucao", classe: "html" },
  ] as const;
  for (const { demanda, tipo, classe } of casos) {
    banco.exec(`INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch)
      VALUES ('${demanda}', 'oficina', 'Título', 'problema', 'd', 'em_execucao', '${instante}', 'f', 's', 1, 'b-${demanda}');
      INSERT INTO evidencia_demanda (id, demanda_id, tipo, dados, em) VALUES ('ev-${demanda}', '${demanda}', '${tipo}', '{}', '${instante}');
      INSERT INTO arquivo_evidencia VALUES ('ev-${demanda}', 1, 'anexo', '${"a".repeat(64)}', 'text/plain', 1);`);
    const evento = (
      tipoDoEvento: "abertura_de_artefato" | "fim_de_artefato",
      classeDoEvento: "dados" | typeof classe,
    ) =>
      gravarEventoDeInteracao(banco, {
        tipo: tipoDoEvento,
        projeto: "oficina",
        demanda,
        instante,
        tipoDeArtefato: tipo,
        classe: classeDoEvento,
        ...(classeDoEvento === "dados" ? {} : { anexo: "a".repeat(64) }),
      });
    evento("abertura_de_artefato", "dados");
    evento("fim_de_artefato", "dados");
    evento("abertura_de_artefato", classe);
  }
  const cicloDeVida = {
    andamentos: () =>
      casos.map(({ demanda }) => ({ demanda: { id: demanda, projeto: "oficina" }, tickets: [], decisoes: [] })),
  } as unknown as CicloDeVida;
  const consultar = () =>
    consultarInteracaoDoAuditor(
      banco,
      cicloDeVida,
      { projeto: "oficina", de: mes, ate: mes },
      { agora: () => instante },
    );
  const leituras = () => Object.fromEntries(consultar().artefatos.map((a) => [a.tipo, a.taxaDeLeituraAteOFim]));
  assert.deepEqual(leituras(), { desenho_solucao: 0, mensagem_pr: 0, video_demonstracao: 0 });
  for (const { demanda, tipo, classe } of casos)
    gravarEventoDeInteracao(banco, {
      tipo: "fim_de_artefato",
      projeto: "oficina",
      demanda,
      instante,
      tipoDeArtefato: tipo,
      classe,
      anexo: "a".repeat(64),
    });
  assert.deepEqual(leituras(), { desenho_solucao: 100, mensagem_pr: 100, video_demonstracao: 100 });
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
    gravarEventoDeInteracao(banco, { tipo: "visita_de_tela", pagina, ...contexto });
    for (let i = 0; i < cliques; i++)
      gravarEventoDeInteracao(banco, { tipo: "clique_na_visita", elemento: "botao", ...contexto });
    if (rolada) gravarEventoDeInteracao(banco, { tipo: "fim_da_visita", ...contexto });
  };
  visitar("m1", "metricas", 4, true);
  visitar("m2", "metricas", 3, false);
  visitar("m3", "metricas", 3, false);
  visitar("m4", "metricas", 0, false);
  visitar("h1", "heatmap", 1, true, "loja");
  visitar("h2", "heatmap", 2, false, "site");
  gravarEventoDeInteracao(banco, { tipo: "clique_na_visita", elemento: "link", visita: "antiga", instante });
  const cicloDeVida = { andamentos: () => [] } as unknown as CicloDeVida;
  const consultar = (projeto?: string) => {
    const resultado = consultarInteracaoDoAuditor(
      banco,
      cicloDeVida,
      { projeto, de: mes, ate: mes },
      { agora: () => instante },
    );
    InteracaoDoAuditor.parse(resultado);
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
