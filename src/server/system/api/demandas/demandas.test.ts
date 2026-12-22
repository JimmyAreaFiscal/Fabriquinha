// Rotas de leitura das demandas (CA-1 a CA-12 e CA-37) contra o servidor web de verdade.
import assert from "node:assert/strict";
import { test } from "node:test";
import { Endereco, gravarAnexos } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { metricasDasDemandasDoPeriodo } from "../metricas/metricas_do_periodo.ts";
import { guardarBytes } from "../../../../shared/armazenamento/arquivos.ts";
import { comDemanda } from "../../../../modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { gravarUsoDeclarado } from "../../../../../apoio-testes/sessoes_de_teste.ts";
import {
  agregadoNoEstado,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { cenarioDemandas } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import { BoardDeDemandas, PaginaDaDemanda } from "../contrato/demanda.ts";
import { origemDe } from "../../../../../apoio-testes/banco/banco_de_metricas.ts";

interface Anexo {
  nome: string;
  classe: string;
  link: string;
}
interface Evidencia {
  tipo: string;
  ticket?: string;
  anexos: Anexo[];
}
interface PendenciaDaTela {
  tipo: string;
  item: string;
  acao_esperada: string;
  desde: string;
}
interface Pagina {
  demanda: { tipo: string; descricao: string };
  uso: { modelos: { modelo: string; tokens_entrada: number }[]; custo: { conhecido: number }; textoDoCusto: string };
  rodadas: { ref: string; pr?: { id: string; url: string }; ticket_atual_por_etapa: Record<string, string> }[];
  tickets: {
    ref: string;
    etapa: string;
    sessao?: string;
    pi_ativo?: true;
    titulo?: string;
    motivo?: string;
    instrucao?: string;
    elegivel: boolean;
  }[];
  decisoes: { ticket: string; resultado: string; motivo?: string; nota?: number; por: string }[];
  evidencias: Evidencia[];
  encerramento: { passos: { feito: boolean }[]; aguardando_merge?: { url: string; ticket: string } };
  pendencias: PendenciaDaTela[];
  dependencias: unknown[];
  dependentes: { demanda_id: string; titulo: string; estado: string }[];
}
interface Board {
  demandas: {
    id: string;
    projeto: string;
    titulo: string;
    estado: string;
    custo: { conhecido: number; media_do_projeto?: number };
    rodadas: unknown[];
    bloqueios: unknown[];
    pendencias: PendenciaDaTela[];
  }[];
  trabalho: unknown[];
}
const prFinal = {
  numero: 9,
  url: "https://pr/9",
  head: "abc",
  estado: "aberto" as const,
  atualizado_em: "2026-01-01T00:00:00.000Z",
};
const comportamento = (evidencias: Evidencia[]): Evidencia => {
  const e = evidencias.find((x) => x.tipo === "comportamento");
  assert.ok(e);
  return e;
};

test("CA-1: o board traz a I-206 com o estado dela", async () => {
  const { pedir } = await cenarioDemandas();
  const r = await pedir("/api/demandas");
  assert.equal(r.status, 200);
  const i206 = r.json<Board>().demandas.find((d) => d.id === "I-206");
  assert.deepEqual(BoardDeDemandas.parse(r.json()), r.json());
  assert.deepEqual([i206?.projeto, i206?.titulo, i206?.estado], ["loja", "demanda I-206", "em_execucao"]);
  assert.ok(i206);
  assert.equal(i206.custo.conhecido, 0);
  assert.equal(i206.custo.conhecido, (await pedir("/api/demandas/I-206")).json<Pagina>().uso.custo.conhecido);
});

test("o custo do board atualiza depois que um ticket encerra", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const board = () => pedir("/api/demandas").then((resposta) => resposta.json<Board>());
  assert.equal((await board()).demandas[0]?.custo.conhecido, 0);
  banco.exec(`INSERT INTO trabalho_agentico VALUES ('s-custo', 'I-206', 3, 'autonomo', 'conv');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('xu-custo', 's-custo', '2026-01-01T00:00:00.000Z', '2026-01-02T00:00:00.000Z', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('xu-custo', 'p', 'm', 10, 1, 0, 0, 0.3);
    UPDATE ticket_demanda SET estado = 'concluido' WHERE demanda_id = 'I-206' AND ticket_id = 3;`);
  assert.equal((await board()).demandas[0]?.custo.conhecido, 0.3);
});

test("CA-2, CA-3 e CA-6: a média do projeto vem das demandas concluídas pelo agregado, sem a cancelada", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const agoraIso = new Date().toISOString();
  banco.exec(
    "INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube) VALUES ('site', '/repos/site', 'main', 'github', 'k2')",
  );
  const declararCusto = (demanda_id: string, custo: number) =>
    gravarUsoDeclarado(banco, {
      ferramenta: "claude",
      sessao: `externa-${demanda_id}`,
      demanda_id,
      linhas: [
        {
          modelo: "m",
          tokens_entrada: 1,
          tokens_saida: 1,
          tokens_cache_leitura: 0,
          tokens_cache_escrita: 0,
          custo,
          chamadas: 1,
        },
      ],
    });
  for (const [id, estado, custo] of [
    ["I-210", "concluida", 2],
    ["I-211", "concluida", 4],
    ["I-212", "cancelada", 50],
    ["I-213", "concluida", 10],
  ] as const) {
    const agregado = montarAgregadoDemanda(id, estado);
    const projeto = id === "I-213" ? "site" : "loja";
    gravarAgregadoPronto(banco, {
      ...agregado,
      demanda: { ...agregado.demanda, projeto, estado_alterado_em: agoraIso },
    });
    declararCusto(id, custo);
  }
  const { demandas } = (await pedir("/api/demandas")).json<Board>();
  const mediaDe = (id: string) => demandas.find((d) => d.id === id)?.custo.media_do_projeto;
  assert.deepEqual(["I-206", "I-210", "I-212", "I-213"].map(mediaDe), [3, 3, 3, 10]);
});

test("CA-2: a concluída arquivada pelo projeto entra na média; a concluída há 13 meses fica fora", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const agora = new Date();
  const haTrezeMeses = new Date(agora);
  haTrezeMeses.setUTCMonth(haTrezeMeses.getUTCMonth() - 13);
  for (const [id, custo, concluidaEm] of [
    ["I-210", 2, agora],
    ["I-211", 4, agora],
    ["I-212", 100, haTrezeMeses],
  ] as const) {
    const agregado = agregadoNoEstado(id, "concluida");
    gravarAgregadoPronto(banco, {
      ...agregado,
      demanda: { ...agregado.demanda, estado_alterado_em: concluidaEm.toISOString() },
      tickets: agregado.tickets.map((ticket) =>
        ticket.estado === "concluido" ? { ...ticket, estado_alterado_em: concluidaEm.toISOString() } : ticket,
      ),
    });
    gravarUsoDeclarado(banco, {
      ferramenta: "claude",
      sessao: `externa-${id}`,
      demanda_id: id,
      linhas: [
        {
          modelo: "m",
          tokens_entrada: 1,
          tokens_saida: 1,
          tokens_cache_leitura: 0,
          tokens_cache_escrita: 0,
          custo,
          chamadas: 1,
        },
      ],
    });
  }
  const mediaDoProjeto = async () =>
    (await pedir("/api/demandas")).json<Board>().demandas.find((d) => d.id === "I-206")?.custo.media_do_projeto;
  assert.equal(await mediaDoProjeto(), 3);
  const arquivamento = await pedir("/api/projetos/loja/arquivar", { metodo: "POST" });
  assert.equal(arquivamento.status, 200);
  assert.equal(arquivamento.json<{ arquivadas: number }>().arquivadas, 3);
  assert.equal(await mediaDoProjeto(), 3);
});

test("CA-2: sem o cookie da sessão, 401 com a orientação de rodar fabriquinha abrir", async () => {
  const { pedir } = await cenarioDemandas();
  const r = await pedir("/api/demandas", { cookie: false });
  assert.equal(r.status, 401);
  assert.match(String(r.json().erro), /fabriquinha abrir/);
});

test("CA-3: as duas rodadas da I-206 com o estado de cada uma e o PR aberto da R2", async () => {
  const { pedir } = await cenarioDemandas();
  const i206 = (await pedir("/api/demandas")).json<Board>().demandas[0];
  assert.deepEqual(i206?.rodadas, [
    { ref: "I-206.R1", estado: "concluida" },
    { ref: "I-206.R2", estado: "gate_pr", pr: { id: "7", url: "https://pr/7" } },
  ]);
});

test("CA-3: a página traz o PR só da rodada em gate; a R1 concluída, com PR integrado, fica sem", async () => {
  const { pedir } = await cenarioDemandas();
  const r = await pedir("/api/demandas/I-206");
  assert.deepEqual(PaginaDaDemanda.parse(r.json()), r.json());
  const { rodadas } = r.json<Pagina>();
  assert.deepEqual(
    rodadas.map((r) => [r.ref, r.pr]),
    [
      ["I-206.R1", undefined],
      ["I-206.R2", { id: "7", url: "https://pr/7" }],
    ],
  );
});

test("CA-4: a I-207 aparece com o bloqueio da I-206 e o estado dela; integrada, deixa de bloquear", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const i207 = () => pedir("/api/demandas").then((r) => r.json<Board>().demandas[1]);
  assert.deepEqual((await i207())?.bloqueios, [{ demanda_id: "I-206", estado: "em_execucao" }]);
  banco.exec("UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = 'I-206'");
  assert.deepEqual((await i207())?.bloqueios, []);
});

test("CA-8: a revisão integral aprovada antes do problema não libera a dependente; ela volta a liberar quando a demanda conclui", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const reaberta = agregadoNoEstado("I-300", "revisar_demanda");
  gravarAgregadoPronto(banco, {
    ...reaberta,
    tickets: [...reaberta.tickets, { ...reaberta.tickets[3], ticket_id: 6 }],
    decisoes: [
      {
        demanda_id: "I-300",
        ticket_id: 4,
        decisao_id: 1,
        gate: "gate_revisao_demanda",
        resultado: "aprovado",
        por: { tipo: "auditor" },
        em: "2026-01-01T00:00:00.000Z",
      },
    ],
    problemas: [
      {
        demanda_id: "I-300",
        numero: 1,
        origem: "auditor",
        passo: "manual",
        descricao: "quebrou",
        registrado_em: "2026-01-02T00:00:00.000Z",
        ticket_id: 6,
      },
    ],
  } as typeof reaberta);
  gravarAgregadoPronto(banco, agregadoNoEstado("I-301", "planejar"));
  banco.exec("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES ('I-301', 'I-300')");
  const bloqueios = async () =>
    (await pedir("/api/demandas")).json<Board>().demandas.find((d) => d.id === "I-301")?.bloqueios;
  assert.deepEqual(await bloqueios(), [{ demanda_id: "I-300", estado: "revisar_demanda" }]);
  banco.exec("UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = 'I-300'");
  assert.deepEqual(await bloqueios(), []);
});

test("CA-5: o trabalho global ativo traz o ticket em execução com a etapa e a rodada", async () => {
  const { pedir } = await cenarioDemandas();
  assert.deepEqual((await pedir("/api/demandas")).json<Board>().trabalho, [
    { ref: "I-206.T3", etapa: "implementar", rodada: "I-206.R2" },
  ]);
});

test("o trabalho ativo e a página marcam `pi_ativo` só quando o pi subiu, não na preparação da worktree", async () => {
  const { pedir, banco } = await cenarioDemandas();
  banco.exec(`INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES ('s', 'I-206', 3, 'autonomo', 'c');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('e', 's', '2026-01-01T00:00:00.000Z', NULL, 0)`);
  // Execução aberta sem o grupo do pi: a preparação da worktree, que é o sistema.
  assert.deepEqual((await pedir("/api/demandas")).json<Board>().trabalho, [
    { ref: "I-206.T3", etapa: "implementar", rodada: "I-206.R2" },
  ]);
  banco.exec("UPDATE processo_do_trabalho SET grupo_processo = 4242 WHERE id = 'e'");
  assert.deepEqual((await pedir("/api/demandas")).json<Board>().trabalho, [
    { ref: "I-206.T3", etapa: "implementar", rodada: "I-206.R2", pi_ativo: true },
  ]);
  const { tickets } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    tickets.filter((t) => t.pi_ativo).map((t) => t.ref),
    ["I-206.T3"],
  );
});

test("o board não mostra a demanda arquivada", async () => {
  const { pedir, banco } = await cenarioDemandas();
  banco.exec("UPDATE processo_demanda SET estado = 'arquivada' WHERE demanda_id = 'I-207'");
  const ids = (await pedir("/api/demandas")).json<Board>().demandas.map((d: { id: string }) => d.id);
  assert.deepEqual(ids, ["I-206"]);
});

test("CA-3 (T-1289): o ticket falho vira Pendência item_bloqueado, a mesma no board e na página", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const bloqueadosNoBoard = async () =>
    (await pedir("/api/demandas")).json<Board>().demandas[0]?.pendencias.filter((p) => p.tipo === "item_bloqueado");
  assert.deepEqual(await bloqueadosNoBoard(), []);
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    tickets: ag.tickets.map((t) => (t.ticket_id === 3 ? { ...t, estado: "falhou" } : t)),
  }));
  const [bloqueado] = (await bloqueadosNoBoard()) ?? [];
  assert.deepEqual([bloqueado?.item, bloqueado?.acao_esperada], ["I-206.T3", "reabrir_com_instrucao"]);
  const daPagina = (await pedir("/api/demandas/I-206")).json<Pagina>().pendencias;
  assert.deepEqual(
    daPagina.filter((p) => p.tipo === "item_bloqueado"),
    [bloqueado],
  );
});

test("a rodada em ajustar_resultado é Pendência do tipo diálogo do agente, no board e na página", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    rodadas: ag.rodadas.map((r) => (r.rodada_id === 2 ? { ...r, estado: "ajustar_resultado" as const } : r)),
  }));
  const doBoard = (await pedir("/api/demandas")).json<Board>().demandas[0]?.pendencias;
  const daPagina = (await pedir("/api/demandas/I-206")).json<Pagina>().pendencias;
  assert.deepEqual(
    doBoard?.filter((p) => p.tipo === "dialogo_do_agente").map((p) => p.item),
    ["I-206.R2"],
  );
  assert.deepEqual(daPagina, doBoard);
});

test("a conversa parada de uma sessão interativa é Pendência de diálogo do agente no ticket dela", async () => {
  const { pedir, banco } = await cenarioDemandas();
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-conversa', 'I-206', 3, 'interativo', 'c');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
      ('e-conversa', 's-conversa', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z', 0)`);
  const doBoard = (await pedir("/api/demandas")).json<Board>().demandas[0]?.pendencias;
  const daPagina = (await pedir("/api/demandas/I-206")).json<Pagina>().pendencias;
  assert.deepEqual(
    daPagina.filter((p) => p.tipo === "dialogo_do_agente").map((p) => [p.tipo, p.item, p.acao_esperada, p.desde]),
    [["dialogo_do_agente", "I-206.T3", "responder", "2026-01-01T00:01:00.000Z"]],
  );
  assert.deepEqual(doBoard, daPagina);
});

test("a demanda terminada não espera o Auditor, mesmo com ticket falho", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "cancelada" },
    tickets: ag.tickets.map((t) => (t.ticket_id === 3 ? { ...t, estado: "falhou" } : t)),
  }));
  assert.deepEqual((await pedir("/api/demandas")).json<Board>().demandas[0]?.pendencias, []);
  assert.deepEqual((await pedir("/api/demandas/I-206")).json<Pagina>().pendencias, []);
});

test("a página traz o tipo e a descrição da demanda, que o Auditor lê na aprovação", async () => {
  const { pedir } = await cenarioDemandas();
  const { demanda } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual([demanda.tipo, demanda.descricao], ["funcionalidade", "d"]);
});

test("a página traz o Uso da demanda já somado e o texto do custo, com ≥ quando uma sessão não trouxe custo", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const { uso: semUso } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual([semUso.modelos, semUso.textoDoCusto], [[], "US$ 0,00"]);
  const agoraIso = new Date().toISOString();
  banco.exec(`INSERT INTO trabalho_agentico VALUES ('s-uso', 'I-206', 1, 'autonomo', 'conv');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('xu1', 's-uso', '${agoraIso}', '${agoraIso}', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('xu1', 'p', 'm', 10, 1, 0, 0, 4.2), ('xu1', 'p', 'n', 5, 1, 0, 0, NULL);`);
  const { uso } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    uso.modelos.map((m) => [m.modelo, m.tokens_entrada]),
    [
      ["p/m", 10],
      ["p/n", 5],
    ],
  );
  assert.equal(uso.textoDoCusto, "≥ US$ 4,20 (1 sessão sem custo)");
});

test("a página mostra o mesmo custo da linha da demanda em Métricas: uma sessão sem custo por execução e o Uso declarado somado", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const agoraIso = new Date().toISOString();
  banco.exec(`INSERT INTO trabalho_agentico VALUES ('s-uso', 'I-206', 1, 'autonomo', 'conv')`);
  for (const [execucao, custo] of [
    ["xu1", "4.2"],
    ["xu2", "NULL"],
    ["xu3", "NULL"],
  ] as const)
    banco.exec(`INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('${execucao}', 's-uso', '${agoraIso}', '${agoraIso}', 0);
      INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES ('${execucao}', 'p', 'm', 10, 1, 0, 0, ${custo})`);
  gravarUsoDeclarado(banco, {
    ferramenta: "claude",
    sessao: "externa",
    demanda_id: "I-206",
    linhas: [
      {
        modelo: "m",
        tokens_entrada: 1,
        tokens_saida: 1,
        tokens_cache_leitura: 0,
        tokens_cache_escrita: 0,
        custo: 3,
        chamadas: 1,
      },
    ],
  });
  const { uso } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  // O Uso declarado entra no mês do registro da demanda, que o cenário fixa no passado.
  const linha = metricasDasDemandasDoPeriodo(origemDe(banco), {
    de: "2000-01",
    ate: agoraIso.slice(0, 7),
  }).demandas.find((d) => d.demanda === "I-206");
  assert.equal(uso.textoDoCusto, "≥ US$ 7,20 (2 sessões sem custo)");
  assert.equal(linha?.textoDoCusto, uso.textoDoCusto);
});

test("CA-6: a página traz cada ticket com o endereço público e a etapa", async () => {
  const { pedir } = await cenarioDemandas();
  const { tickets } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    tickets.map((t) => [t.ref, t.etapa]),
    [
      ["I-206.T1", "implementar"],
      ["I-206.T2", "encerrar_rodada"],
      ["I-206.T3", "implementar"],
      ["I-206.T4", "encerrar_rodada"],
      ["I-206.T5", "planejar"],
    ],
  );
  assert.equal(tickets[2]?.titulo, "implementa");
});

test("a página entrega, em cada rodada, o endereço do ticket atual de cada etapa: o de maior id", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const atuais = async () =>
    (await pedir("/api/demandas/I-206")).json<Pagina>().rodadas.map((r) => r.ticket_atual_por_etapa.implementar);
  assert.deepEqual(await atuais(), ["I-206.T1", "I-206.T3"]);
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    tickets: ag.tickets.flatMap((t) => (t.ticket_id === 3 ? [t, { ...t, ticket_id: 6 }] : [t])),
  }));
  assert.deepEqual(await atuais(), ["I-206.T1", "I-206.T6"]);
});

test("o ticket é elegível só se a seleção o escolheria agora", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const elegiveis = async (id: string) =>
    (await pedir(`/api/demandas/${id}`)).json<Pagina>().tickets.map((t) => [t.ref, t.elegivel]);
  // Estado sem seleção: nenhum ticket da I-206 (R2 aguarda o PR).
  assert.ok((await elegiveis("I-206")).every(([, e]) => e === false));
  // Dois abertos na mesma rodada: só o de menor id.
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    rodadas: ag.rodadas.map((r) => (r.rodada_id === 2 ? { ...r, estado: "implementar" } : r)),
    tickets: ag.tickets.flatMap((t) =>
      t.ticket_id === 3
        ? [
            { ...t, estado: "aberto" as const },
            { ...t, ticket_id: 6, estado: "aberto" as const },
          ]
        : [t],
    ),
  }));
  const execucao = await elegiveis("I-206");
  assert.deepEqual(
    execucao.filter(([, e]) => e).map(([r]) => r),
    ["I-206.T3"],
  );
  assert.deepEqual(
    execucao.find(([r]) => r === "I-206.T6"),
    ["I-206.T6", false],
  );
  // Predecessora pendente bloqueia o planejamento; concluída, libera.
  comDemanda(banco, "I-207", (ag) => ({
    ...ag,
    tickets: [
      {
        demanda_id: "I-207",
        ticket_id: 1,
        etapa: "planejar",
        criado_por: { tipo: "fabriquinha" },
        estado: "aberto",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
      },
    ],
  }));
  assert.deepEqual(await elegiveis("I-207"), [["I-207.T1", false]]);
  banco.exec("UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = 'I-206'");
  assert.deepEqual(await elegiveis("I-207"), [["I-207.T1", true]]);
});

test("CA-16 e CA-17: a página traz a sessão mais recente só nos tickets que têm sessão", async () => {
  const { pedir, banco } = await cenarioDemandas();
  const nova = banco.prepare(
    "INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES (?, 'I-206', 3, 'autonomo', 'c')",
  );
  nova.run("s-antiga");
  nova.run("s-nova");
  // O Aguarda você lê as sessões da demanda, e a sessão sempre tem ao menos uma execução.
  banco.exec(
    "INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('e-1', 's-antiga', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z', 0), ('e-2', 's-nova', '2026-01-01T00:00:00.000Z', '2026-01-01T00:01:00.000Z', 0)",
  );
  const { tickets } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    tickets.map((t) => t.sessao),
    [undefined, undefined, "s-nova", undefined, undefined],
  );
});

test("a página traz o motivo da falha e a instrução do ticket", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    tickets: ag.tickets.map((t) => (t.ticket_id === 1 ? { ...t, estado: "falhou", instrucao: "tente de novo" } : t)),
  }));
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    tentativas: [
      {
        ticket: Endereco.doTicket("I-206", 1),
        numero: 1,
        inicio: "2026-01-01T00:00:00.000Z",
        fim: "2026-01-01T00:01:00.000Z",
        resultado: { tipo: "interrompida", por: { tipo: "fabriquinha" }, motivo: "quebrou" },
      },
    ],
  }));
  const t1 = (await pedir("/api/demandas/I-206")).json<Pagina>().tickets[0];
  assert.deepEqual([t1?.motivo, t1?.instrucao], ["quebrou", "tente de novo"]);
});

test("CA-7: as decisões na ordem em que foram tomadas", async () => {
  const { pedir } = await cenarioDemandas();
  const { decisoes } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    decisoes.map((d) => [d.ticket, d.resultado, d.motivo ?? d.nota, d.por]),
    [
      ["I-206.T5", "reprovado", "refaça", "auditor"],
      ["I-206.T5", "aprovado", 4, "auditor"],
    ],
  );
});

test("CA-8: a evidência com o nome e a classe de cada anexo", async () => {
  const { pedir } = await cenarioDemandas();
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const e = comportamento(evidencias);
  assert.equal(e.ticket, "I-206.T3");
  assert.deepEqual(
    e.anexos.map((a) => [a.nome, a.classe]),
    [
      ["um.txt", "texto"],
      ["dois.html", "html"],
    ],
  );
  assert.deepEqual(evidencias.find((x) => x.tipo === "pr_aberto")?.anexos, []);
});

test("CA-9: o link do anexo devolve o mesmo conteúdo, com os cabeçalhos de segurança", async () => {
  const { pedir, conteudos } = await cenarioDemandas();
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const [um, dois] = comportamento(evidencias).anexos;
  const r = await pedir(um?.link ?? "");
  assert.equal(r.status, 200);
  assert.equal(r.corpo.toString(), conteudos[0]);
  assert.equal(r.headers["content-type"], "text/plain");
  assert.equal(r.headers["content-security-policy"], "sandbox allow-scripts");
  assert.equal(r.headers["content-disposition"], undefined);
  const baixado = await pedir(`${String(dois?.link)}&baixar`);
  assert.equal(baixado.corpo.toString(), conteudos[1]);
  assert.equal(baixado.headers["content-disposition"], "attachment; filename*=UTF-8''dois.html");
});

test("com `medir`, o HTML leva o script do fim da rolagem; o texto, o download e o arquivo guardado ficam como estão", async () => {
  const { pedir, conteudos } = await cenarioDemandas();
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const [um, dois] = comportamento(evidencias).anexos;
  const medido = await pedir(`${String(dois?.link)}&medir`);
  assert.equal(medido.status, 200);
  assert.equal(medido.headers["content-type"], "text/html");
  assert.equal(medido.headers["content-security-policy"], "sandbox allow-scripts");
  const texto = medido.corpo.toString();
  assert.ok(texto.startsWith(String(conteudos[1])));
  assert.match(texto.slice(String(conteudos[1]).length), /^<script>.*postMessage\("fabriquinha:fim-da-rolagem"/);
  assert.equal((await pedir(String(dois?.link))).corpo.toString(), conteudos[1]);
  assert.equal((await pedir(`${String(dois?.link)}&medir&baixar`)).corpo.toString(), conteudos[1]);
  assert.equal((await pedir(`${String(um?.link)}&medir`)).corpo.toString(), conteudos[0]);
});

test("o anexo de dono errado ou sem o tipo é reprovado", async () => {
  const { pedir } = await cenarioDemandas();
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const link = comportamento(evidencias).anexos[0]?.link ?? "";
  assert.equal((await pedir(link.replace("ticket=3", "ticket=4"))).status, 409);
  assert.equal((await pedir(link.slice(0, link.indexOf("?")))).status, 422);
});

test("CA-10: o progresso do encerramento com os passos feitos e o pendente", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "encerrar_demanda" },
    encerramento: {
      demanda_id: "I-206",
      branch: "fabriquinha/I-206",
      base: "main",
      sha_verificado: "abc",
      aguardando_merge_humano: true,
      limpeza_pendente: [],
      falha: { etapa: "integracao", motivo: "conflito" },
    },
    pull_requests: [prFinal],
  }));
  const { encerramento } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(encerramento, {
    passos: [
      { passo: "verificacao", feito: true },
      { passo: "pr", feito: true },
      { passo: "integracao", feito: false },
    ],
    limpeza_pendente: [],
    falha: { etapa: "integracao", motivo: "conflito" },
    pr: { numero: 9, url: "https://pr/9" },
  });
});

test("o PR final à espera do merge humano vem no encerramento e é Pendência de ação externa no quadro", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "encerrar_demanda" },
    rodadas: ag.rodadas.map((r) => ({ ...r, estado: "concluida" as const })),
    tickets: [
      ...ag.tickets.map((t) => ({ ...t, estado: "concluido" as const })),
      {
        demanda_id: "I-206",
        ticket_id: 99,
        etapa: "encerrar_demanda",
        criado_por: { tipo: "fabriquinha" },
        estado: "aberto",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
      },
    ],
    encerramento: {
      demanda_id: "I-206",
      branch: "fabriquinha/I-206",
      base: "main",
      sha_verificado: "abc",
      aguardando_merge_humano: true,
      limpeza_pendente: [],
    },
    pull_requests: [prFinal],
  }));
  const { encerramento, tickets } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(encerramento.aguardando_merge, { url: "https://pr/9", ticket: "I-206.T99" });
  assert.equal(encerramento.passos[0]?.feito, true);
  // A seleção o escolheria, mas ele pede o merge na plataforma, não a execução.
  assert.equal(tickets.find((t) => t.etapa === "encerrar_demanda")?.elegivel, false);
  const { demandas } = (await pedir("/api/demandas")).json<Board>();
  const acoesExternas = (id: string) =>
    demandas.find((d) => d.id === id)?.pendencias.filter((p) => p.tipo === "acao_externa");
  assert.deepEqual(
    acoesExternas("I-206")?.map((p) => [p.item, p.acao_esperada]),
    [["I-206", "integrar_na_plataforma"]],
  );
  assert.deepEqual(acoesExternas("I-207"), []);
});

test("a verificação fica pendente com o SHA gravado e o PR final ainda sem o check_final aprovado", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "encerrar_demanda" },
    encerramento: {
      demanda_id: "I-206",
      branch: "fabriquinha/I-206",
      base: "main",
      sha_verificado: "abc",
      limpeza_pendente: [],
    },
    pull_requests: [prFinal],
  }));
  const { encerramento } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.deepEqual(
    encerramento.passos.map((p) => p.feito),
    [false, true, false],
  );
});

test("sem encerramento, todos os passos estão pendentes", async () => {
  const { pedir } = await cenarioDemandas();
  const { encerramento } = (await pedir("/api/demandas/I-207")).json<Pagina>();
  assert.deepEqual(
    encerramento.passos.map((p) => p.feito),
    [false, false, false],
  );
});

test("CA-11: a I-207 traz a I-206 como dependência, com a situação dela", async () => {
  const { pedir } = await cenarioDemandas();
  const r = (await pedir("/api/demandas/I-207")).json<Pagina>();
  assert.deepEqual(r.dependencias, [{ demanda_id: "I-206", estado: "em_execucao" }]);
  assert.deepEqual(r.rodadas, []);
});

test("CA-27: a I-206 traz a I-207 como dependente que vai junto no cancelamento", async () => {
  const { pedir } = await cenarioDemandas();
  const r = (await pedir("/api/demandas/I-206")).json<Pagina>();
  assert.equal(r.dependentes.length, 1);
  assert.equal(r.dependentes[0]?.demanda_id, "I-207");
  assert.equal(typeof r.dependentes[0].titulo, "string");
  assert.deepEqual((await pedir("/api/demandas/I-207")).json<Pagina>().dependentes, []);
});

test("CA-12: a I-999 não existe, 404 com a mensagem", async () => {
  const { pedir } = await cenarioDemandas();
  const r = await pedir("/api/demandas/I-999");
  assert.equal(r.status, 404);
  assert.match(String(r.json().erro), /I-999 não existe/);
});

test("a classe do anexo pelo mime", async () => {
  const { pedir, banco } = await cenarioDemandas();
  banco.exec(`UPDATE arquivo_evidencia SET mime = 'image/png' WHERE ordem = 1;
    UPDATE arquivo_evidencia SET mime = 'video/mp4' WHERE ordem = 2`);
  const mudar = (mime: string) => banco.prepare("UPDATE arquivo_evidencia SET mime = ? WHERE ordem = 2").run(mime);
  const classes = async () =>
    (await pedir("/api/demandas/I-206")).json<Pagina>().evidencias.flatMap((e) => e.anexos.map((a) => a.classe));
  assert.deepEqual(await classes(), ["imagem", "video"]);
  // O HTML que o F3 grava leva o charset (MIME_HTML).
  mudar("text/html; charset=utf-8");
  assert.equal((await classes())[1], "html");
  mudar("application/json");
  assert.equal((await classes())[1], "texto");
  mudar("application/zip");
  assert.equal((await classes())[1], "outro");
});

test("o anexo de evidência da rodada leva a rodada no link e na evidência", async () => {
  const { pedir, banco } = await cenarioDemandas();
  comDemanda(
    banco,
    "I-206",
    (ag) => ({
      ...ag,
      evidencias: [
        ...ag.evidencias,
        {
          demanda_id: "I-206",
          rodada_id: 2,
          ticket_id: undefined,
          tipo: "comportamento",
          autor: { tipo: "fabriquinha" },
          dados: {},
          em: "2026-01-02T00:00:00.000Z",
        },
      ],
    }),
    () => {
      gravarAnexos(banco, { demanda_id: "I-206", rodada_id: 2, ticket_id: undefined, tipo: "comportamento" }, [
        { caminho: "r.txt", mime: "text/plain", ...guardarBytes(banco, Buffer.from("da rodada")) },
      ]);
    },
  );
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const e = evidencias.find((x) => (x as { rodada?: string }).rodada === "I-206.R2");
  const link = e?.anexos[0]?.link ?? "";
  assert.match(link, /rodada=2/);
  assert.equal((await pedir(link)).corpo.toString(), "da rodada");
});

test("o nome do anexo baixado sai codificado (RFC 5987)", async () => {
  const { pedir, banco } = await cenarioDemandas();
  banco.exec("UPDATE arquivo_evidencia SET caminho = 'a''b (1).txt' WHERE ordem = 1");
  const { evidencias } = (await pedir("/api/demandas/I-206")).json<Pagina>();
  const r = await pedir(`${comportamento(evidencias).anexos[0]?.link ?? ""}&baixar`);
  assert.equal(r.headers["content-disposition"], "attachment; filename*=UTF-8''a%27b%20%281%29.txt");
});
