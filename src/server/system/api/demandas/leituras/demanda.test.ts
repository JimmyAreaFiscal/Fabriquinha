import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { abrirBancoTemporario } from "../../../../../../apoio-testes/banco/banco_temporario.ts";
import {
  abrirTrabalhoDoAgente,
  agregadoNoEstado,
  cadastrarProjetoLoja,
  comEvidencia,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { VezDoE2E } from "../../../../../modulos/ambiente/publico.ts";
import {
  Endereco,
  type PrevisaoDosGates,
  type ProblemaDaDemanda,
} from "../../../../../modulos/ciclo_de_vida/publico.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { gravarComentarioDoPR } from "../../../../../modulos/ciclo_de_vida/processo/armazenamento/comentarios_do_pr.ts";
import { PaginaDaDemanda } from "../../contrato/demanda.ts";
import { consultarDemanda } from "./demanda.ts";
import { montarCicloDeVidaDoBanco, montarDemandasDoBanco } from "../../../banco_da_fabriquinha.ts";
import {
  cenarioDaApiDoAgente,
  TICKETS_DA_API_DO_AGENTE,
  tokenDoTicket,
} from "../../../../../../apoio-testes/cenarios/cenario_da_api_do_agente.ts";
import {
  AmbienteComDockerProprio,
  cicloDeVidaDeTeste,
  gestaoQueSoUsa,
  ligarGestaoDeAmbientesNosModulos,
} from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";

const relogio = relogioFixo("2026-01-01T00:00:00.000Z");
const semSessaoViva = () => undefined;

/** A demanda `id` com `quantas` dependentes ainda em andamento, que o cancelamento levaria junto. */
function demandaComDependentes(banco: DatabaseSync, id: number, quantas: number): string {
  const predecessora = `I-${String(id)}`;
  gravarAgregadoPronto(banco, montarAgregadoDemanda(predecessora, "em_execucao"));
  for (let i = 1; i <= quantas; i++) {
    const dependente = `I-${String(id + i)}`;
    gravarAgregadoPronto(banco, montarAgregadoDemanda(dependente, "entender_e_desenhar"));
    banco
      .prepare("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES (?, ?)")
      .run(dependente, predecessora);
  }
  return predecessora;
}

/** Quantas vezes `consulta` pede ao banco para preparar um SQL. */
function contarPrepare(banco: DatabaseSync, consulta: () => unknown): number {
  const original = banco.prepare.bind(banco);
  let chamadas = 0;
  banco.prepare = (sql) => {
    chamadas++;
    return original(sql);
  };
  try {
    consulta();
  } finally {
    // @ts-expect-error devolve a função do protótipo, apagando a que o teste pôs na instância
    delete banco.prepare;
  }
  return chamadas;
}

test("CA-5: consultarDemanda prepara o mesmo número de SQL com 1 e com 20 dependentes", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const comUm = demandaComDependentes(banco, 1, 1);
  const comVinte = demandaComDependentes(banco, 10, 20);
  consultarDemanda(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), comUm, relogio, semSessaoViva);
  const preparosComUm = contarPrepare(banco, () =>
    consultarDemanda(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      comUm,
      relogio,
      semSessaoViva,
    ),
  );
  const preparosComVinte = contarPrepare(banco, () =>
    consultarDemanda(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      comVinte,
      relogio,
      semSessaoViva,
    ),
  );
  assert.equal(preparosComVinte, preparosComUm);
  assert.equal(
    consultarDemanda(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      comVinte,
      relogio,
      semSessaoViva,
    ).dependentes.length,
    20,
  );
});

test("a página traz os dependentes não terminados com título e estado, e cumpre o contrato", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const id = demandaComDependentes(banco, 1, 2);
  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    id,
    relogio,
    semSessaoViva,
  );
  assert.deepEqual(pagina.dependentes, [
    { demanda_id: "I-2", titulo: "demanda I-2", estado: "entender_e_desenhar" },
    { demanda_id: "I-3", titulo: "demanda I-3", estado: "entender_e_desenhar" },
  ]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
  assert.equal(banco.isTransaction, false);
});

test("a página traz o objetivo da demanda quando ela tem e o omite quando não tem", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-1", "entender_e_desenhar"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-2", "entender_e_desenhar"));
  banco.prepare("UPDATE demanda SET objetivo = 'Prompts menores' WHERE id = 'I-1'").run();
  const consultar = (id: string) =>
    consultarDemanda(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), id, relogio, semSessaoViva);
  assert.equal(consultar("I-1").demanda.objetivo, "Prompts menores");
  assert.equal("objetivo" in consultar("I-2").demanda, false);
});

test("I-478 CA-12: a página traz os itens do Boards da demanda e os omite quando não há", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-1", "entender_e_desenhar"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-2", "entender_e_desenhar"));
  const itens = [{ numero: 7, tipo: "Bug", titulo: "Boot morre", link: "https://dev.azure.com/o/p/_workitems/edit/7" }];
  banco.prepare("UPDATE demanda SET itens_do_boards = ? WHERE id = 'I-1'").run(JSON.stringify(itens));
  const consultar = (id: string) =>
    PaginaDaDemanda.parse(
      consultarDemanda(
        banco,
        montarCicloDeVidaDoBanco(banco),
        montarDemandasDoBanco(banco),
        id,
        relogio,
        semSessaoViva,
      ),
    );
  assert.deepEqual(consultar("I-1").demanda.itens_do_boards, itens);
  assert.equal("itens_do_boards" in consultar("I-2").demanda, false);
});

test("a demanda encaminhada de um achado de avaliação, da Avaliação que saiu (ticket 02), abre com a origem legível", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-1", "entender_e_desenhar"));
  banco.exec(`INSERT INTO avaliacao (id, projeto, de, ate, pedido, criada_em) VALUES ('av-1', 'loja', '2026-01-01', '2026-01-31', '', 't');
    INSERT INTO achado_avaliacao (avaliacao_id, achado_id, titulo, descricao, evidencia, demanda_id) VALUES ('av-1', 1, 'Achado', 'd', 'e', 'I-1')`);
  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );
  assert.deepEqual(pagina.origem, { avaliacao: "av-1", achado: 1, titulo: "Achado" });
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("a página traz a persona de cada execução, decisão, evidência, commit e resposta automática, e null no que é anterior (CA-1, CA-7, CA-8, CA-10)", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const desenvolvimento = Number(banco.prepare("SELECT id FROM persona WHERE nome = 'Desenvolvimento'").get()?.id);
  const agenteDe = (ticket: number) => ({ tipo: "agente" as const, trabalho_id: `e-I-1-T${String(ticket)}` });
  const execucaoDaPersona = agenteDe(3);
  const execucaoAntiga = agenteDe(2);
  const execucaoSoComModelo = agenteDe(1);
  const base = agregadoNoEstado("I-1", "em_execucao");
  const decisao = (decisao_id: number, por: object) => ({
    demanda_id: "I-1",
    ticket_id: 3,
    decisao_id,
    gate: "gate_demanda",
    resultado: "aprovado",
    por,
    em: "2026-01-01T00:00:00.000Z",
  });
  const agregado = comEvidencia(
    comEvidencia(
      {
        ...base,
        decisoes: [
          decisao(1, execucaoDaPersona),
          decisao(2, execucaoAntiga),
          decisao(3, { tipo: "auditor" }),
        ] as unknown as typeof base.decisoes,
      },
      { tipo: "execucao_testes", dados: {}, ticket_id: 3 },
      execucaoDaPersona,
    ),
    { tipo: "relatorio_sonar", dados: {}, ticket_id: 2 },
  );
  gravarAgregadoPronto(banco, agregado);
  abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 3 });
  abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 2 });
  abrirTrabalhoDoAgente(banco, { demanda_id: "I-1", ticket_id: 1 });
  banco
    .prepare(
      `UPDATE processo_do_trabalho SET persona_id = ?, modelo_provedor = 'claude-bridge',
         modelo_nome = 'claude-sonnet-5-5', effort = 'high', fim = '2026-01-01T00:05:00.000Z' WHERE id = ?`,
    )
    .run(desenvolvimento, execucaoDaPersona.trabalho_id);
  banco
    .prepare("UPDATE processo_do_trabalho SET modelo_provedor = 'claude-bridge', modelo_nome = 'm' WHERE id = ?")
    .run(execucaoSoComModelo.trabalho_id);
  banco
    .prepare(
      "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-1', ?, 'm', '2026-01-01T00:02:00.000Z', ?)",
    )
    .run("a".repeat(40), 3, desenvolvimento);
  banco
    .prepare(
      "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-1', 2, 'm', '2026-01-01T00:02:00.000Z', NULL)",
    )
    .run("b".repeat(40));
  banco
    .prepare(
      "INSERT INTO resposta_automatica (pergunta, resposta, processo_id, persona_id, respondida_em) VALUES ('Corrijo?', 'Sim', ?, ?, '2026-01-01T00:01:00.000Z')",
    )
    .run(execucaoDaPersona.trabalho_id, desenvolvimento);

  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );

  const persona = { id: desenvolvimento, nome: "Desenvolvimento" };
  assert.deepEqual(
    pagina.execucoes.map(({ ticket, modelo, effort, persona }) => ({ ticket, modelo, effort, persona })),
    [
      { ticket: "I-1.T3", modelo: { provedor: "claude-bridge", nome: "claude-sonnet-5-5" }, effort: "high", persona },
      { ticket: "I-1.T2", modelo: undefined, effort: undefined, persona: null },
      { ticket: "I-1.T1", modelo: { provedor: "claude-bridge", nome: "m" }, effort: undefined, persona: null },
    ],
  );
  assert.equal(pagina.execucoes.find((e) => e.ticket === "I-1.T3")?.fim, "2026-01-01T00:05:00.000Z");
  assert.equal(pagina.execucoes.find((e) => e.ticket === "I-1.T2")?.fim, undefined);
  assert.deepEqual(
    pagina.decisoes.map((d) => d.persona),
    [persona, null, null],
  );
  assert.deepEqual(
    pagina.evidencias.map((e) => [e.tipo, e.persona]),
    [
      ["execucao_testes", persona],
      ["relatorio_sonar", null],
    ],
  );
  assert.deepEqual(
    pagina.commits.map((c) => [c.ticket, c.persona]),
    [
      ["I-1.T3", persona],
      ["I-1.T2", null],
    ],
  );
  assert.deepEqual(pagina.respostas_automaticas, [
    {
      ticket: "I-1.T3",
      execucao: execucaoDaPersona.trabalho_id,
      pergunta: "Corrijo?",
      resposta: "Sim",
      persona,
      em: "2026-01-01T00:01:00.000Z",
    },
  ]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("a previsão da página é a da demanda no último cálculo, com o motivo quando está sem previsão, e some quando não há (CA-2, CA-3, CA-8)", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const id = demandaComDependentes(banco, 1, 0);
  const cicloDeVida = montarCicloDeVidaDoBanco(banco);
  const paginaComPrevisao = (demandas: PrevisaoDosGates["demandas"]) =>
    consultarDemanda(
      banco,
      { ...cicloDeVida, previsaoDosGates: () => ({ calculadaEm: "2026-01-01T00:00:00.000Z", demandas }) },
      montarDemandasDoBanco(banco),
      id,
      relogio,
      semSessaoViva,
    );
  const chegada = { gate: "gate_planejamento", restanteMs: 7_800_000, chegaEm: "2026-01-01T02:10:00.000Z" };
  const fim = { restanteMs: 9_000_000, chegaEm: "2026-01-01T02:30:00.000Z" };
  const comChegada = paginaComPrevisao([
    { demanda: "I-2", semPrevisao: "x" },
    { demanda: id, chegada, fim },
  ]);
  assert.deepEqual(comChegada.previsao, {
    gate: "gate_planejamento",
    restante_ms: 7_800_000,
    chega_em: "2026-01-01T02:10:00.000Z",
    fim: { restante_ms: 9_000_000, chega_em: "2026-01-01T02:30:00.000Z" },
  });
  assert.deepEqual(PaginaDaDemanda.parse(comChegada), comChegada);
  const bloqueada = paginaComPrevisao([
    { demanda: id, chegada: { ...chegada, iniciaEm: "2026-01-01T01:00:00.000Z" }, fim },
  ]);
  assert.deepEqual(bloqueada.previsao, {
    gate: "gate_planejamento",
    restante_ms: 7_800_000,
    chega_em: "2026-01-01T02:10:00.000Z",
    inicia_em: "2026-01-01T01:00:00.000Z",
    fim: { restante_ms: 9_000_000, chega_em: "2026-01-01T02:30:00.000Z" },
  });
  assert.deepEqual(PaginaDaDemanda.parse(bloqueada), bloqueada);
  assert.equal("inicia_em" in (comChegada.previsao ?? {}), false);
  const comFimSemPrevisao = paginaComPrevisao([{ demanda: id, chegada, fim: { semPrevisao: "falta histórico" } }]);
  assert.deepEqual(comFimSemPrevisao.previsao, {
    gate: "gate_planejamento",
    restante_ms: 7_800_000,
    chega_em: "2026-01-01T02:10:00.000Z",
    fim: { sem_previsao: "falta histórico" },
  });
  assert.deepEqual(PaginaDaDemanda.parse(comFimSemPrevisao), comFimSemPrevisao);
  const semPrevisao = paginaComPrevisao([{ demanda: id, semPrevisao: "o ticket falhou e espera o Auditor" }]);
  assert.deepEqual(semPrevisao.previsao, { sem_previsao: "o ticket falhou e espera o Auditor" });
  assert.deepEqual(PaginaDaDemanda.parse(semPrevisao), semPrevisao);
  assert.equal("previsao" in paginaComPrevisao([]), false);
});

test("CA-8: a página traz os reprocessamentos da demanda, com a persona e o motivo da falha, e só os dela", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-1", "concluida"));
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-2", "concluida"));
  const desenvolvimento = Number(banco.prepare("SELECT id FROM persona WHERE nome = 'Desenvolvimento'").get()?.id);
  const gravar = banco.prepare(
    "INSERT INTO reprocessamento_memoria (persona_id, demanda_id, resultado, motivo, em) VALUES (?, ?, ?, ?, ?)",
  );
  gravar.run(desenvolvimento, "I-1", "falha", "a execução caiu", "2026-01-01T00:03:00.000Z");
  gravar.run(desenvolvimento, "I-2", "sucesso", null, "2026-01-01T00:04:00.000Z");
  const outraPersona = banco.prepare("SELECT id, nome FROM persona WHERE id <> ? ORDER BY id").get(desenvolvimento);
  gravar.run(Number(outraPersona?.id), "I-1", "sucesso", null, "2026-01-01T00:05:00.000Z");
  const pagina = (id: string) =>
    consultarDemanda(banco, montarCicloDeVidaDoBanco(banco), montarDemandasDoBanco(banco), id, relogio, semSessaoViva);
  const daDemanda = pagina("I-1");
  assert.equal(daDemanda.demanda.estado, "concluida");
  assert.deepEqual(daDemanda.reprocessamentos, [
    {
      id: 1,
      persona: { id: desenvolvimento, nome: "Desenvolvimento" },
      resultado: "falha",
      motivo: "a execução caiu",
      em: "2026-01-01T00:03:00.000Z",
    },
    {
      id: 3,
      persona: { id: Number(outraPersona?.id), nome: String(outraPersona?.nome) },
      resultado: "sucesso",
      em: "2026-01-01T00:05:00.000Z",
    },
  ]);
  assert.deepEqual(PaginaDaDemanda.parse(daDemanda), daDemanda);
  assert.deepEqual(
    pagina("I-2").reprocessamentos.map((r) => [r.resultado, r.motivo]),
    [["sucesso", undefined]],
  );
});

test("CA-1 e CA-2: a página traz os comentários do PR final da demanda com a resposta proposta", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, {
    ...agregadoNoEstado("I-1", "revisar_demanda"),
    problemas: [
      {
        demanda_id: "I-1",
        numero: 1,
        origem: "fabriquinha",
        passo: "check_final",
        descricao: "comentário aberto",
        registrado_em: "2026-01-01T00:00:00.000Z",
        ticket_id: 4,
      },
    ],
    pull_requests: [
      {
        numero: 7,
        url: "https://h/pr/7",
        head: "abc",
        estado: "aberto",
        atualizado_em: "2026-01-01T00:00:00.000Z",
      },
    ],
  });
  const comentario = {
    thread: "t1",
    autor: "revisora",
    texto: "falta o caso vazio",
    arquivo: "src/app.py",
    linha: 12,
    url: "https://h/pr/7#t1",
    resposta: "Não corrigido: o caso não existe",
    desfecho: "nao_corrigido" as const,
    estado: "proposta" as const,
  };
  gravarComentarioDoPR(banco, { demanda_id: "I-1", pr: 7, problema: 1, ...comentario });

  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );

  assert.deepEqual(pagina.comentarios_do_pr, [{ pr: 7, ...comentario }]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("I-443 CA-3: a página traz o comentário do PR da rodada com o endereço dela", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, {
    ...agregadoNoEstado("I-1", "em_execucao"),
    pull_requests: [
      {
        rodada_id: 1,
        numero: 8,
        url: "https://h/pr/8",
        head: "abc",
        estado: "aberto",
        atualizado_em: "2026-01-01T00:00:00.000Z",
      },
    ],
  });
  const comentario = {
    pr: 8,
    thread: "t1",
    autor: "revisora",
    texto: "falta o caso vazio",
    url: "https://h/pr/8#t1",
    estado: "proposta" as const,
    resposta: "Corrigido.",
    desfecho: "corrigido" as const,
  };
  gravarComentarioDoPR(banco, { demanda_id: "I-1", rodada_id: 1, ticket_id: 3, ...comentario });

  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );

  assert.deepEqual(pagina.comentarios_do_pr, [{ ...comentario, rodada: "I-1.R1" }]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("CA-11: a página traz os problemas registrados no encerramento, com a origem, o passo, a descrição e a data", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const agregado = agregadoNoEstado("I-1", "revisar_demanda");
  const problema = (
    numero: number,
    origem: ProblemaDaDemanda["origem"],
    passo: ProblemaDaDemanda["passo"],
    descricao: string,
  ): ProblemaDaDemanda => ({
    demanda_id: "I-1",
    numero,
    origem,
    passo,
    descricao,
    registrado_em: `2026-01-01T00:0${String(numero)}:00.000Z`,
    ticket_id: 4,
  });
  gravarAgregadoPronto(banco, {
    ...agregado,
    problemas: [
      problema(1, "fabriquinha", "check_final", "o check lint falhou"),
      problema(2, "auditor", "manual", "o merge quebrou o login"),
    ],
  });
  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );
  assert.deepEqual(pagina.problemas, [
    {
      numero: 1,
      origem: "fabriquinha",
      passo: "check_final",
      descricao: "o check lint falhou",
      em: "2026-01-01T00:01:00.000Z",
    },
    {
      numero: 2,
      origem: "auditor",
      passo: "manual",
      descricao: "o merge quebrou o login",
      em: "2026-01-01T00:02:00.000Z",
    },
  ]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("CA-3: o ticket que espera a vez do e2e do projeto traz o ticket que a ocupa, e só ele", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-1", "revisar_demanda"));
  const consultar = () =>
    consultarDemanda(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      "I-1",
      relogio,
      semSessaoViva,
    );
  assert.deepEqual(
    consultar().tickets.filter((t) => "aguardando_e2e" in t),
    [],
  );
  const vez = new VezDoE2E(banco, relogio);
  const { projeto } = consultar().demanda;
  vez.pedir(projeto, { ocupante: "I-9.T1", origem: "verificacao" });
  vez.pedir(projeto, { ocupante: "I-1.T2", origem: "verificacao" });
  const pagina = consultar();
  assert.deepEqual(
    pagina.tickets.filter((t) => "aguardando_e2e" in t).map((t) => [t.ref, t.aguardando_e2e]),
    [["I-1.T2", "I-9.T1"]],
  );
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});

test("CA-6: com Docker próprio, o e2e em duas demandas do projeto não mostra espera na página de nenhuma", (t) => {
  ligarGestaoDeAmbientesNosModulos(gestaoQueSoUsa(new AmbienteComDockerProprio()));
  t.after(() => {
    ligarGestaoDeAmbientesNosModulos();
  });
  const { banco } = cenarioDaApiDoAgente();
  const alvos = [TICKETS_DA_API_DO_AGENTE.estresse, TICKETS_DA_API_DO_AGENTE.deOutraDemanda];
  for (const alvo of alvos) cicloDeVidaDeTeste(banco).doAgente(tokenDoTicket(alvo))?.pedirVezDoE2E();

  for (const { demanda } of alvos) {
    const pagina = consultarDemanda(
      banco,
      montarCicloDeVidaDoBanco(banco),
      montarDemandasDoBanco(banco),
      demanda,
      relogio,
      semSessaoViva,
    );
    assert.deepEqual(
      pagina.tickets.filter((ticket) => "aguardando_e2e" in ticket),
      [],
    );
  }
});

test("CA-13: a página traz o tempo de tickets, rodada e etapas tirado das Tentativas, com criado_em e concluido_em nulos", () => {
  const { banco } = abrirBancoTemporario();
  cadastrarProjetoLoja(banco);
  const tentativa = (ticket_id: number, numero: number, inicio: string, fim?: string) => ({
    ticket: Endereco.doTicket("I-1", ticket_id),
    numero,
    inicio: `2026-01-01T${inicio}:00.000Z`,
    ...(fim !== undefined && { fim: `2026-01-01T${fim}:00.000Z` }),
  });
  const base = agregadoNoEstado("I-1", "revisar_demanda");
  gravarAgregadoPronto(banco, {
    ...base,
    tentativas: [
      tentativa(2, 1, "10:00", "10:05"),
      tentativa(3, 1, "10:10", "10:20"),
      tentativa(3, 2, "10:50", "10:55"),
      tentativa(4, 1, "11:00"),
    ],
  });
  const pagina = consultarDemanda(
    banco,
    montarCicloDeVidaDoBanco(banco),
    montarDemandasDoBanco(banco),
    "I-1",
    relogio,
    semSessaoViva,
  );
  const instante = (hora: string) => `2026-01-01T${hora}:00.000Z`;
  assert.deepEqual(
    pagina.tickets.map((t) => [t.ref, t.tempo]),
    [
      ["I-1.T1", undefined],
      ["I-1.T2", { inicio: instante("10:00"), fim: instante("10:05") }],
      ["I-1.T3", { inicio: instante("10:10"), fim: instante("10:55") }],
      ["I-1.T4", { inicio: instante("11:00") }],
    ],
  );
  assert.deepEqual(
    pagina.rodadas.map((r) => r.tempo),
    [{ inicio: instante("10:10"), fim: instante("10:55") }],
  );
  assert.deepEqual(pagina.tempo_por_etapa, [
    { etapa: "planejar", duracao_ms: 5 * 60_000 },
    { etapa: "implementar", duracao_ms: 45 * 60_000 },
  ]);
  assert.deepEqual(PaginaDaDemanda.parse(pagina), pagina);
});
