import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, beforeEach, test } from "node:test";
import { abrirBancoTemporario } from "../../../../../apoio-testes/banco/banco_temporario.ts";
import { instalarPiFalso } from "../../../../../apoio-testes/falsos/pi_falso.ts";
import { setTimeout as dormir } from "node:timers/promises";
import type { DatabaseSync } from "node:sqlite";
import {
  Endereco,
  carregarDemanda,
  esperarPreparacoesDaAprovacao,
  type MotivoDeRecusa,
} from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { registrarCorrecoesSessao } from "../../../../modulos/ciclo_de_vida/processo/nucleo/transicoes/transicoes_rodada.ts";
import { comDemanda } from "../../../../modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import {
  gravarAgregadoPronto,
  montarAgregadoDemanda,
} from "../../../../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { hospedagemFalsa } from "../../../../../apoio-testes/falsos/hospedagem_falsa.ts";
import {
  gravarComentarioDoPR,
  lerComentariosDoPR,
} from "../../../../modulos/ciclo_de_vida/processo/armazenamento/comentarios_do_pr.ts";
import { registrarEsperaDoAvalDoAuditor } from "../../../../modulos/ciclo_de_vida/processo/aplicacao/transicoes/transicoes_pedidas.ts";
import { FABRIQUINHA } from "../../../../modulos/ciclo_de_vida/etapas/publico.ts";
import { relogioDoSistema } from "../../../../shared/nucleo/relogio.ts";
import { raizDo } from "../../../../shared/armazenamento/banco.ts";
import {
  criarRepositorioDeTeste,
  commitarArquivo,
  rodarGit,
} from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { garantirWorktreeDemanda, garantirWorktreeRodada } from "../../../../../apoio-testes/repositorio_de_teste.ts";
import { servir } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import {
  DecisaoDoPR,
  DemandaArquivada,
  DemandaComCanceladas,
  DemandaEmJson,
  PaginaDaDemanda,
  ProblemaRegistrado,
  TicketReaberto,
} from "../contrato/demanda.ts";
import { MotivoDeRecusaEmJson } from "../contrato/despacho.ts";
import { AmbienteHostLocal } from "../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { montarDemandasDoBanco } from "../../banco_da_fabriquinha.ts";
import { motorDoBanco } from "../../../../../apoio-testes/sessoes_de_teste.ts";

const ambiente = new AmbienteHostLocal();

const em = "2026-01-01T00:00:00.000Z";
const temporario = realpathSync(mkdtempSync(join(tmpdir(), "fabriquinha-acoes-web-")));
process.env.PI_CODING_AGENT_DIR = join(temporario, "pi-agent");
delete process.env.FABRIQUINHA_PORTA;
const hospedagem = hospedagemFalsa(temporario);
beforeEach(() => {
  hospedagem.zerar();
});
after(() => {
  rmSync(temporario, { recursive: true, force: true });
});

const DEMANDA = "I-206";
const BRANCH_DEMANDA = "fabriquinha/I-206";
const BRANCH_RODADA = "fabriquinha/I-206-2";
const REF = { demanda_id: DEMANDA, rodada_id: 2 };
const CRITERIOS = ["CA-1", "CA-2"];

const ticket = (ticket_id: number, etapa: string, status: string, extra: object = {}) => ({
  demanda_id: DEMANDA,
  ticket_id,
  etapa,
  estado: status,
  estado_alterado_em: em,
  criado_por: { tipo: "fabriquinha" },
  ...extra,
});
const plano = {
  demanda_id: DEMANDA,
  criterios: CRITERIOS,
  rodadas: [1, 2].map((rodada_id) => ({
    demanda_id: DEMANDA,
    rodada_id,
    titulo: `r${String(rodada_id)}`,
    e2e: false,
    criterios: [CRITERIOS[0]],
    depende: rodada_id === 2 ? [{ demanda_id: DEMANDA, rodada_id: 1 }] : [],
  })),
  tickets: [1, 2].map((n) => ({
    demanda_id: DEMANDA,
    ticket_id: n,
    rodada_id: n,
    titulo: `t${String(n)}`,
    descricao: "d",
  })),
};

/**
 * I-206 num dos três gates: `demanda` (aprovação da demanda), `planejamento` (plano submetido) ou `pr` (R2 com o PR 1
 * aberto, branches no origin e worktrees prontas). A I-207 depende dela e está em planejamento.
 */
async function cenario(gate: "demanda" | "planejamento" | "pr", recusa?: MotivoDeRecusa | (() => Promise<void>)) {
  const c = criarRepositorioDeTeste();
  const { banco } = abrirBancoTemporario(c.raiz);
  banco
    .prepare(
      `INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
       VALUES ('loja', ?, 'integracao', 'github', 'k')`,
    )
    .run(c.repo);
  montarDemandasDoBanco(banco).configurarSdlc({
    nome: "loja",
    harness: "pi",
    branch_base: "integracao",
    chave_sonarqube: "k",
    persona_auditor_automatico: 1,
    raiz_git: c.repo,
    hospedagem: "github",
    etapas: [],
    verificacoes: {
      preparacao: [],
      instalacao: [],
      fitness: [{ nome: "f", comando: "true", descricao: "d" }],
      linguagens: [{ caminho: ".", linguagem: "ts", comando_teste: "true" }],
      e2e: [],
      globs: [],
    },
  });
  const resto: Record<string, unknown> = {
    demanda: { ...montarAgregadoDemanda(DEMANDA, "").demanda, estado: "gate_demanda" },
    tickets: [ticket(1, "entender_e_desenhar", "em_execucao")],
  };
  if (gate === "planejamento") {
    resto.demanda = { ...montarAgregadoDemanda(DEMANDA, "").demanda, estado: "gate_planejamento" };
    resto.tickets = [ticket(1, "planejar", "em_execucao")];
    resto.evidencias = [
      {
        demanda_id: DEMANDA,
        tipo: "criterios_aceite",
        autor: { tipo: "externo", ferramenta: "claude", sessao: "s1" },
        dados: { criterios: CRITERIOS.map((id) => ({ id, dado: "d", quando: "q", entao: "e" })) },
        em,
      },
      {
        demanda_id: DEMANDA,
        ticket_id: 1,
        tipo: "plano",
        autor: { tipo: "agente", trabalho_id: "exec-1" },
        dados: plano,
        em,
      },
    ];
  }
  if (gate === "pr") {
    await garantirWorktreeDemanda(ambiente, c.raiz, c.projeto, DEMANDA, c.log);
    const head = commitarArquivo(await garantirWorktreeRodada(ambiente, c.raiz, c.projeto, REF, c.log), "a.txt", "a\n");
    rodarGit(c.repo, "push", "-q", "origin", BRANCH_DEMANDA, BRANCH_RODADA);
    hospedagem.abrirPr({ head: BRANCH_RODADA, base: BRANCH_DEMANDA, titulo: "t", corpo: "c", estado: "aberto" });
    resto.demanda = { ...montarAgregadoDemanda(DEMANDA, "").demanda, estado: "em_execucao" };
    resto.rodadas = [
      {
        ...REF,
        titulo: "r2",
        estado: "gate_pr",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
        e2e: false,
        branch: BRANCH_RODADA,
      },
      {
        demanda_id: DEMANDA,
        rodada_id: 1,
        titulo: "r1",
        estado: "concluida",
        estado_alterado_em: "2026-01-01T00:00:00.000Z",
        e2e: false,
        branch: "fabriquinha/I-206-1",
      },
    ];
    resto.tickets = [
      ticket(3, "implementar", "concluido", { rodada_id: 2 }),
      ticket(8, "encerrar_rodada", "em_execucao", { rodada_id: 2 }),
    ];
    resto.evidencias = [
      {
        demanda_id: DEMANDA,
        ticket_id: 8,
        tipo: "pr_aberto",
        autor: { tipo: "fabriquinha" },
        dados: { id: "1", url: "https://github.com/org/loja/pull/1", branch: BRANCH_RODADA, head },
        em,
      },
    ];
    resto.pull_requests = [
      { rodada_id: 2, numero: 1, url: "https://github.com/org/loja/pull/1", head, estado: "aberto", atualizado_em: em },
    ];
  }
  const { demanda: cabecalho, ...outros } = resto;
  const ag = montarAgregadoDemanda(DEMANDA, "", outros);
  gravarAgregadoPronto(banco, { ...ag, demanda: cabecalho } as typeof ag);
  gravarAgregadoPronto(banco, montarAgregadoDemanda("I-207", "planejar"));
  banco.exec("INSERT INTO dependencia_demanda (demanda_id, depende_demanda_id) VALUES ('I-207', 'I-206')");

  instalarPiFalso(c.dir).roteirizar([
    {
      resposta: "",
      modelo: { provedor: "anthropic", modelo: "claude-teste" },
      uso: { input: 1, output: 1, totalTokens: 2 },
    },
  ]);
  return {
    c,
    banco,
    ...(await servir(banco, recusa)),
    ag: () => carregarDemanda(banco, DEMANDA),
    estado: (id = DEMANDA) => carregarDemanda(banco, id).demanda.estado,
  };
}

type Cenario = Awaited<ReturnType<typeof cenario>>;
interface OpcoesDeAutenticacao {
  cookie?: boolean;
  headers?: Record<string, string>;
}
const erro = (r: { json: () => Record<string, string> }) => String(r.json().erro);
/** O gate recusa a entrada inválida (D03) como qualquer erro de regra. */
const STATUS_DA_ENTRADA_INVALIDA = 409;

test("CA-13: aprovar a demanda avança de estado e a resposta traz a demanda atualizada", async () => {
  const { pedir, estado } = await cenario("demanda");
  const r = await pedir("/api/demandas/I-206/decisao", { metodo: "POST", corpo: { resultado: "aprovado" } });
  assert.equal(r.status, 200);
  const { demanda, canceladas } = DemandaComCanceladas.parse(r.json());
  assert.equal(demanda.demanda.estado, "planejar");
  assert.deepEqual(canceladas, []);
  assert.equal(estado(), "planejar");
});

test("CA-14: reprovar a demanda sem motivo ou com motivo em branco pede o motivo e a demanda continua aguardando", async () => {
  const { pedir, estado } = await cenario("demanda");
  for (const corpo of [{ resultado: "reprovado" }, { resultado: "reprovado", motivo: "  " }]) {
    const r = await pedir("/api/demandas/I-206/decisao", { metodo: "POST", corpo });
    assert.equal(r.status, STATUS_DA_ENTRADA_INVALIDA);
    assert.match(erro(r), /informe o motivo da reprovação/);
  }
  assert.equal(estado(), "gate_demanda");
});

test("a nota fora de 1 a 5 é rejeitada pelas três rotas de decisão e nada muda", async () => {
  const demanda = await cenario("demanda");
  const planejamento = await cenario("planejamento");
  const pr = await cenario("pr");
  const rotas = [
    [demanda, "/api/demandas/I-206/decisao"],
    [planejamento, "/api/demandas/I-206/planejamento/decisao"],
    [pr, PR],
  ] as const;
  for (const [c, rota] of rotas) {
    for (const nota of [0, 6, 2.5]) {
      const r = await c.pedir(rota, { metodo: "POST", corpo: { resultado: "aprovado", nota } });
      assert.equal(r.status, STATUS_DA_ENTRADA_INVALIDA);
      assert.match(erro(r), /a nota vai de 1 a 5/);
    }
  }
  assert.deepEqual(
    [demanda.estado(), planejamento.estado(), rodada(pr)?.estado],
    ["gate_demanda", "gate_planejamento", "gate_pr"],
  );
});

test("CA-15: reprovar com motivo cancela a I-206 e a I-207 que depende dela", async () => {
  const { pedir, estado } = await cenario("demanda");
  const r = await pedir("/api/demandas/I-206/decisao", {
    metodo: "POST",
    corpo: { resultado: "reprovado", motivo: "escopo grande demais" },
  });
  assert.equal(r.status, 200);
  assert.deepEqual(DemandaComCanceladas.parse(r.json()).canceladas, ["I-206", "I-207"]);
  assert.deepEqual([estado("I-206"), estado("I-207")], ["cancelada", "cancelada"]);
});

test("CA-16: aprovar de novo devolve a orientação do serviço e a demanda não muda", async () => {
  const { pedir, estado } = await cenario("demanda");
  await pedir("/api/demandas/I-206/decisao", { metodo: "POST", corpo: { resultado: "aprovado" } });
  const r = await pedir("/api/demandas/I-206/decisao", { metodo: "POST", corpo: { resultado: "aprovado" } });
  assert.equal(r.status, 409);
  assert.match(erro(r), /não espera decisão/);
  assert.equal(estado(), "planejar");
});

test("CA-17: aprovar o planejamento avança de estado e cria a worktree de cada rodada independente", async () => {
  const { pedir, estado, c } = await cenario("planejamento");
  const r = await pedir("/api/demandas/I-206/planejamento/decisao", {
    metodo: "POST",
    corpo: { resultado: "aprovado", nota: 4 },
  });
  assert.equal(r.status, 200);
  assert.equal(DemandaEmJson.parse(r.json()).demanda.estado, "em_execucao");
  assert.equal(estado(), "em_execucao");
  await esperarPreparacoesDaAprovacao();
  assert.ok(existsSync(join(c.raiz, "worktrees", "loja", DEMANDA, "rodadas", "1")));
  assert.equal(existsSync(join(c.raiz, "worktrees", "loja", DEMANDA, "rodadas", "2")), false);
});

test("CA-18: reprovar o planejamento sem motivo ou com motivo em branco pede o motivo e ele continua aguardando", async () => {
  const { pedir, estado } = await cenario("planejamento");
  for (const corpo of [{ resultado: "reprovado" }, { resultado: "reprovado", motivo: " " }]) {
    const r = await pedir("/api/demandas/I-206/planejamento/decisao", { metodo: "POST", corpo });
    assert.equal(r.status, STATUS_DA_ENTRADA_INVALIDA);
    assert.match(erro(r), /informe o motivo da reprovação/);
  }
  assert.equal(estado(), "gate_planejamento");
});

test("CA-19: reprovar o planejamento com motivo volta a demanda ao planejamento com o motivo registrado", async () => {
  const { pedir, estado, ag } = await cenario("planejamento");
  const r = await pedir("/api/demandas/I-206/planejamento/decisao", {
    metodo: "POST",
    corpo: { resultado: "reprovado", motivo: "falta cobrir o erro de rede" },
  });
  assert.equal(r.status, 200);
  assert.equal(r.json<{ demanda: { estado: string } }>().demanda.estado, "planejar");
  assert.equal(estado(), "planejar");
  assert.deepEqual(
    ag().decisoes.map((d) => [d.resultado, d.motivo]),
    [["reprovado", "falta cobrir o erro de rede"]],
  );
});

const PR = "/api/demandas/rodadas/I-206.R2/pr";
const rodada = (c: Cenario) => c.ag().rodadas.find((r) => r.rodada_id === 2);

test("CA-20: aprovar o PR com nota 4 conclui a rodada e grava a nota", async () => {
  const c = await cenario("pr");
  const r = await c.pedir(PR, { metodo: "POST", corpo: { resultado: "aprovado", nota: 4 } });
  assert.equal(r.status, 200);
  const decisao = DecisaoDoPR.parse(r.json());
  assert.ok("rodadas" in decisao);
  assert.equal(decisao.rodadas.find((x) => x.rodada_id === 2)?.estado, "concluida");
  assert.equal(rodada(c)?.estado, "concluida");
  assert.equal(c.ag().decisoes.find((d) => d.resultado === "aprovado")?.nota, 4);
});

test("CA-21: aprovar o PR com nota 6 diz que a nota vai de 1 a 5 e sem nota diz que ela é exigida, e a rodada não muda", async () => {
  const c = await cenario("pr");
  const comNota6 = await c.pedir(PR, { metodo: "POST", corpo: { resultado: "aprovado", nota: 6 } });
  assert.equal(comNota6.status, STATUS_DA_ENTRADA_INVALIDA);
  assert.match(erro(comNota6), /a nota vai de 1 a 5/);
  const semNota = await c.pedir(PR, { metodo: "POST", corpo: { resultado: "aprovado" } });
  assert.equal(semNota.status, STATUS_DA_ENTRADA_INVALIDA);
  assert.match(erro(semNota), /aprovar o PR exige a nota/);
  assert.equal(rodada(c)?.estado, "gate_pr");
});

/** Registra a correção como o agente da sessão e conclui pela rota: encerra o pi do teste. */
async function concluirSessao({ pedir, banco }: Cenario, ticket_id: number) {
  comDemanda(banco, DEMANDA, (a) =>
    registrarCorrecoesSessao(
      a,
      {
        ...REF,
        ticket_id,
        correcoes: [{ demanda_id: DEMANDA, rodada_id: 2, ticket_id: 1, titulo: "Corrigir", descricao: "Corrigir" }],
      },
      { tipo: "agente", trabalho_id: "exec-1" },
      { agora: em },
    ),
  );
  return pedir("/api/demandas/rodadas/I-206.R2/ajustes/concluir", { metodo: "POST" });
}

/** A sessão de ajustes aberta pela reprovação do PR; o ticket dela é o 9. `execucao` é a execução que a abriu. */
async function comSessao(autenticacaoDe: (banco: DatabaseSync) => OpcoesDeAutenticacao = () => ({})) {
  const c = await cenario("pr");
  const r = await c.pedir(PR, {
    metodo: "POST",
    corpo: { resultado: "reprovado", motivo: "cobertura abaixo do combinado" },
    ...autenticacaoDe(c.banco),
  });
  assert.equal(r.status, 200);
  assert.deepEqual(Object.keys(DecisaoDoPR.parse(r.json())), ["sessao"]);
  const { id: sessao } = c.banco.prepare("SELECT id FROM trabalho_agentico WHERE dono_id LIKE '%.T9'").get() as {
    id: string;
  };
  await ate(async () => (await chat(c, sessao)).sessao.pendencia?.tipo === "dialogo_do_agente");
  return { ...c, execucao: r.json<{ sessao: string }>().sessao, sessao };
}

interface Entrada {
  message?: { role?: string; content: unknown };
  fabriquinha?: true;
}
const chat = async ({ pedir }: Cenario, sessao: string) =>
  (await pedir(`/api/sessoes/${sessao}`)).json<{ sessao: { pendencia?: { tipo: string } }; conversa: Entrada[] }>();
const conversa = async (c: Cenario, sessao: string) => JSON.stringify((await chat(c, sessao)).conversa);
async function ate(condicao: () => Promise<boolean>): Promise<void> {
  for (let i = 0; i < 500 && !(await condicao()); i++) await dormir(20);
  assert.ok(await condicao(), "a condição não se cumpriu a tempo");
}

test("CA-22: reprovar o PR com motivo e sem nota abre a sessão de ajustes na hora, com o motivo", async () => {
  const c = await comSessao();
  assert.ok(c.sessao);
  assert.equal(rodada(c)?.estado, "ajustar_resultado");
  assert.deepEqual(
    c.ag().decisoes.map((d) => [d.resultado, d.motivo, d.nota]),
    [["reprovado", "cobertura abaixo do combinado", undefined]],
  );
  await concluirSessao(c, 9);
});

const autenticacaoDaFerramenta = (banco: DatabaseSync): OpcoesDeAutenticacao => {
  const url = new URL(readFileSync(join(raizDo(banco), "web.url"), "utf8"));
  return {
    cookie: false,
    headers: {
      authorization: `Bearer ${String(url.searchParams.get("token"))}`,
      "sec-fetch-site": "cross-site",
      "x-fabriquinha-ferramenta": "claude",
      "x-fabriquinha-sessao": "s1",
    },
  };
};

test("I-453 CA-7: a ferramenta reprova o PR por Bearer e a rodada passa a ajustar_resultado", async () => {
  const c = await comSessao(autenticacaoDaFerramenta);
  assert.equal(rodada(c)?.estado, "ajustar_resultado");
  await concluirSessao(c, 9);
});

test("CA-23: reprovar o PR sem motivo pede o motivo e a sessão não abre", async () => {
  const c = await cenario("pr");
  for (const corpo of [{ resultado: "reprovado" }, { resultado: "reprovado", motivo: "  " }]) {
    const r = await c.pedir(PR, { metodo: "POST", corpo });
    assert.equal(r.status, STATUS_DA_ENTRADA_INVALIDA);
    assert.match(erro(r), /informe o motivo da reprovação/);
  }
  assert.equal(rodada(c)?.estado, "gate_pr");
});

test("CA-24: reprovar o PR com motivo e nota diz que a reprovação não leva nota e a rodada não muda", async () => {
  const c = await cenario("pr");
  const r = await c.pedir(PR, { metodo: "POST", corpo: { resultado: "reprovado", motivo: "m", nota: 3 } });
  assert.equal(r.status, STATUS_DA_ENTRADA_INVALIDA);
  assert.match(erro(r), /a reprovação do PR não leva nota/);
  assert.equal(rodada(c)?.estado, "gate_pr");
});

const execucoesAbertas = ({ banco }: Cenario) =>
  (banco.prepare("SELECT count(*) AS n FROM processo_do_trabalho WHERE fim IS NULL").get() as { n: number }).n;

test("CA-25: a sessão de ajustes conversa pelo chat da sessão, com o pi vivo e com ele parado", async () => {
  const c = await comSessao();
  const mensagens = `/api/sessoes/${c.sessao}/mensagens`;
  const abertura = (await chat(c, c.sessao)).conversa.find((e) => e.message?.role === "user");
  assert.equal(abertura?.fabriquinha, true);
  assert.match(String(abertura.message?.content), /Motivo: cobertura abaixo do combinado/);

  assert.equal(
    (await c.pedir(mensagens, { metodo: "POST", corpo: { texto: "com o pi vivo", modo: "prompt" } })).status,
    204,
  );
  await ate(async () => (await conversa(c, c.sessao)).includes("com o pi vivo"));

  motorDoBanco(c.banco).encerrar(c.execucao);
  await ate(() => Promise.resolve(execucoesAbertas(c) === 0));
  assert.equal(
    (await c.pedir(mensagens, { metodo: "POST", corpo: { texto: "com o pi parado", modo: "prompt" } })).status,
    204,
  );
  await ate(async () => (await conversa(c, c.sessao)).includes("com o pi parado"));
  const retomada = c.banco
    .prepare("SELECT id FROM processo_do_trabalho WHERE trabalho_id = ? ORDER BY inicio DESC LIMIT 1")
    .get(c.sessao) as { id: string };
  await ate(() => Promise.resolve(motorDoBanco(c.banco).situacao(c.sessao) !== undefined));
  motorDoBanco(c.banco).encerrar(retomada.id);
  await ate(() => Promise.resolve(execucoesAbertas(c) === 0));
  assert.equal(c.ag().tickets.find((t) => t.ticket_id === 9)?.estado, "aberto");
  assert.equal(rodada(c)?.estado, "ajustar_resultado");
  const lista = (await chat(c, c.sessao)).conversa;
  assert.equal(lista.find((e) => e.message?.content === "com o pi parado")?.fabriquinha, undefined);
  assert.equal(lista.filter((e) => e.fabriquinha).length, 1);
  await concluirSessao(c, 9);
});

test("CA-27: concluir a sessão a deixa concluída e ela não aceita mais mensagens", async () => {
  const c = await comSessao();
  const r = await concluirSessao(c, 9);
  assert.equal(r.status, 200);
  DemandaEmJson.parse(r.json());
  assert.equal(rodada(c)?.estado, "implementar");
  assert.equal(c.ag().tickets.find((t) => t.ticket_id === 9)?.estado, "concluido");
  const depois = await c.pedir(`/api/sessoes/${c.sessao}/mensagens`, {
    metodo: "POST",
    corpo: { texto: "mais uma", modo: "prompt" },
  });
  assert.equal(depois.status, 409);
});

test("a rodada sem sessão de ajustes não conclui e o endereço precisa ser de rodada", async () => {
  const c = await cenario("pr");
  const sem = await c.pedir("/api/demandas/rodadas/I-206.R2/ajustes/concluir", { metodo: "POST" });
  assert.equal(sem.status, 409);
  assert.match(erro(sem), /I-206\.R2 não tem sessão de ajustes/);
  const ticket = await c.pedir("/api/demandas/rodadas/I-206.T3/pr", {
    metodo: "POST",
    corpo: { resultado: "aprovado", nota: 4 },
  });
  assert.equal(ticket.status, 409);
  assert.match(erro(ticket), /I-206\.T3 não é uma rodada/);
});

test("CA-36: decisão de outra origem recebe 403 e a demanda não muda", async () => {
  const { pedir, estado } = await cenario("demanda");
  const r = await pedir("/api/demandas/I-206/decisao", {
    metodo: "POST",
    corpo: { resultado: "aprovado" },
    headers: { "sec-fetch-site": "cross-site" },
  });
  assert.equal(r.status, 403);
  assert.equal(estado(), "gate_demanda");
});

const POST = { metodo: "POST" };
const prFinal = {
  numero: 1,
  url: "https://pr/1",
  head: "abc",
  estado: "aberto" as const,
  atualizado_em: "2026-01-01T00:00:00.000Z",
};
const encerramentoIntegrado = (demanda_id: string) => ({
  demanda_id,
  branch: `fabriquinha/${demanda_id}`,
  base: "main",
  sha_verificado: "abc",
  limpeza_pendente: [],
  integracao: { sha: "def" },
});

test("CA-28: reabrir o ticket falho grava a instrução e o ticket volta a aberto", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  banco.exec("UPDATE ticket_demanda SET estado = 'falhou' WHERE ticket_id = 1");
  const r = await pedir("/api/demandas/tickets/I-206.T1/reabrir", {
    ...POST,
    corpo: { instrucao: "trate a lista vazia" },
  });
  assert.equal(r.status, 200);
  const t = ag().tickets[0];
  assert.deepEqual([t?.estado, t?.instrucao], ["aberto", "trate a lista vazia"]);
  assert.equal(TicketReaberto.parse(r.json()).ticket.instrucao, "trate a lista vazia");
});

test("CA-29: reabrir sem instrução pede a instrução e o ticket continua falho", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  banco.exec("UPDATE ticket_demanda SET estado = 'falhou' WHERE ticket_id = 1");
  const r = await pedir("/api/demandas/tickets/I-206.T1/reabrir", { ...POST, corpo: { instrucao: " " } });
  assert.equal(r.status, 422);
  assert.match(erro(r), /informe o motivo da reabertura/);
  assert.equal(ag().tickets[0]?.estado, "falhou");
  const rodada = await pedir("/api/demandas/tickets/I-206.R1/reabrir", { ...POST, corpo: { instrucao: "x" } });
  assert.match(erro(rodada), /I-206\.R1 não é um ticket/);
});

test("CA-30: Executar agora entrega o ticket ao agendador e responde 204", async () => {
  const { pedir, executados } = await cenario("demanda");
  const r = await pedir("/api/demandas/tickets/I-206.T1/executar", POST);
  assert.equal(r.status, 204);
  assert.deepEqual(executados, [{ demanda_id: "I-206", ticket_id: 1 }]);
});

test("Executar agora recusado pelo Despacho responde 200 com o MotivoDeRecusa", async () => {
  const recusa = { tipo: "limite_de_paralelismo", em_uso: 3, limite: 3 } as const;
  const { pedir } = await cenario("demanda", recusa);
  const r = await pedir("/api/demandas/tickets/I-206.T1/executar", POST);
  assert.equal(r.status, 200);
  assert.deepEqual(MotivoDeRecusaEmJson.parse(r.json()), recusa);
});

test("Executar agora recusado por dependência responde os endereços em texto", async () => {
  const { pedir } = await cenario("demanda", {
    tipo: "dependencia_pendente",
    aguarda: [Endereco.doTicket("I-206", 2)],
  });
  const r = await pedir("/api/demandas/tickets/I-206.T1/executar", POST);
  assert.deepEqual(r.json(), { tipo: "dependencia_pendente", aguarda: ["I-206.T2"] });
});

test("CA-10: o Atualizar do encerramento responde o erro da hospedagem e a demanda continua aguardando o merge", async () => {
  const { pedir, banco, ag } = await cenario("demanda", () => Promise.reject(new Error("hospedagem fora do ar")));
  comDemanda(banco, "I-206", (agregado) => ({
    ...agregado,
    demanda: { ...agregado.demanda, estado: "encerrar_demanda" },
    tickets: [
      {
        demanda_id: "I-206",
        ticket_id: 9,
        etapa: "encerrar_demanda",
        criado_por: { tipo: "fabriquinha" },
        estado: "aberto",
        estado_alterado_em: em,
      },
    ],
    encerramento: { ...encerramentoIntegrado("I-206"), integracao: undefined, aguardando_merge_humano: true as const },
    pull_requests: [prFinal],
  }));
  const r = await pedir("/api/demandas/tickets/I-206.T9/executar", POST);
  assert.equal(r.status, 500);
  assert.match(erro(r), /hospedagem fora do ar/);
  assert.equal(ag().encerramento?.aguardando_merge_humano, true);
});

const emEncerramento = (banco: Cenario["banco"], integrado = false) => {
  hospedagem.abrirPr({ head: BRANCH_DEMANDA, base: "integracao", titulo: "final", corpo: "c", estado: "aberto" });
  return comDemanda(banco, "I-206", (agregado) => ({
    ...agregado,
    demanda: { ...agregado.demanda, estado: "encerrar_demanda" },
    tickets: [
      {
        demanda_id: "I-206",
        ticket_id: 9,
        etapa: "encerrar_demanda",
        criado_por: { tipo: "fabriquinha" },
        estado: "aberto",
        estado_alterado_em: em,
      },
    ],
    encerramento: {
      ...encerramentoIntegrado("I-206"),
      integracao: integrado ? { sha: "def" } : undefined,
      aguardando_merge_humano: true as const,
    },
    pull_requests: [prFinal],
  }));
};

test("CA-6: o Auditor registra o problema e a demanda volta à revisão com a descrição no ticket novo", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  emEncerramento(banco);
  const r = await pedir("/api/demandas/I-206/problemas", {
    ...POST,
    corpo: { descricao: "  o merge quebrou o login  " },
  });
  assert.equal(r.status, 200);
  const { problema } = ProblemaRegistrado.parse(r.json());
  assert.deepEqual(
    [problema.origem, problema.passo, problema.descricao],
    ["auditor", "manual", "o merge quebrou o login"],
  );
  const revisao = ag().tickets.find((t) => t.ticket_id === problema.ticket_id);
  assert.deepEqual(
    [ag().demanda.estado, revisao?.etapa, revisao?.descricao],
    ["revisar_demanda", "revisar_demanda", "o merge quebrou o login"],
  );
});

test("CA-7: registrar o problema sem descrição pede a descrição e a demanda não muda", async () => {
  const { pedir, banco, estado } = await cenario("demanda");
  emEncerramento(banco);
  for (const corpo of [{}, { descricao: " " }]) {
    const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo });
    assert.equal(r.status, 422);
    assert.match(erro(r), /descreva o problema/);
  }
  assert.equal(estado(), "encerrar_demanda");
});

test("CA-9: registrar o problema com a demanda em execução é recusado e nada muda", async () => {
  const { pedir, banco, estado, ag } = await cenario("demanda");
  banco.exec("UPDATE processo_demanda SET estado = 'em_execucao' WHERE demanda_id = 'I-206'");
  const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo: { descricao: "x" } });
  assert.equal(r.status, 409);
  assert.match(erro(r), /o problema só se registra com a demanda em encerramento/);
  assert.deepEqual([estado(), ag().problemas], ["em_execucao", []]);
});

test("CA-10: registrar o problema com o PR final integrado é recusado e nada muda", async () => {
  const { pedir, banco, estado, ag } = await cenario("demanda");
  emEncerramento(banco, true);
  const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo: { descricao: "x" } });
  assert.equal(r.status, 409);
  assert.match(erro(r), /o PR final já foi integrado/);
  assert.deepEqual([estado(), ag().problemas], ["encerrar_demanda", []]);
});

test("CA-10: registrar o problema com o PR final mergeado na plataforma, antes da integração gravada, é recusado e nada muda", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  emEncerramento(banco);
  hospedagem.mudar(1, { estado: "mergeado" });
  const antes = ag();
  const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo: { descricao: "x" } });
  assert.equal(r.status, 409);
  assert.match(erro(r), /o PR final já foi integrado/);
  assert.deepEqual(ag(), antes);
});

const RESPOSTA_PROPOSTA = "Corrigido no commit abc1234";
const URL_DA_THREAD = "https://pr/1#t1";

function esperandoOAuditor(banco: Cenario["banco"]) {
  emEncerramento(banco);
  comDemanda(banco, DEMANDA, (agregado) => ({
    ...agregado,
    encerramento: { ...encerramentoIntegrado(DEMANDA), integracao: undefined },
    problemas: [
      {
        demanda_id: DEMANDA,
        numero: 1,
        origem: "fabriquinha" as const,
        passo: "check_final" as const,
        descricao: "comentário aberto",
        registrado_em: em,
        ticket_id: 9,
      },
    ],
  }));
  gravarComentarioDoPR(banco, {
    demanda_id: DEMANDA,
    pr: 1,
    thread: "t1",
    autor: "revisora",
    texto: "falta o caso vazio",
    arquivo: "src/app.py",
    linha: 12,
    url: URL_DA_THREAD,
    problema: 1,
    resposta: RESPOSTA_PROPOSTA,
    desfecho: "corrigido",
    estado: "proposta",
  });
  registrarEsperaDoAvalDoAuditor(banco, DEMANDA, { demanda_id: DEMANDA }, FABRIQUINHA, relogioDoSistema);
  const acao = (nome: string) => `/api/demandas/${DEMANDA}/comentarios/1/t1/${nome}`;
  return { acao, comentario: () => lerComentariosDoPR(banco, DEMANDA, 1)[0] };
}

test("concordar aceita só a resposta que o Auditor viu e que ainda espera o aval", async () => {
  const { pedir, banco, estado } = await cenario("demanda");
  const { acao, comentario } = esperandoOAuditor(banco);

  const velha = await pedir(acao("concordar"), { ...POST, corpo: { resposta: "texto antigo" } });
  assert.equal(velha.status, 409);
  assert.match(erro(velha), /a resposta mudou/);
  assert.equal(comentario()?.estado, "proposta");

  const aceita = await pedir(acao("concordar"), { ...POST, corpo: { resposta: RESPOSTA_PROPOSTA } });
  assert.equal(aceita.status, 204);
  assert.deepEqual([comentario()?.estado, estado()], ["aceita", "encerrar_demanda"]);

  const repetida = await pedir(acao("concordar"), { ...POST, corpo: { resposta: RESPOSTA_PROPOSTA } });
  assert.equal(repetida.status, 409);
  assert.match(erro(repetida), /não tem resposta esperando o Auditor/);
});

test("CA-6: reescrever guarda a indicação e devolve o comentário a aberto, sem problema novo", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  const { acao, comentario } = esperandoOAuditor(banco);

  const r = await pedir(acao("reescrever"), { ...POST, corpo: { indicacao: " cite o teste " } });

  assert.equal(r.status, 204);
  assert.deepEqual([comentario()?.estado, comentario()?.indicacao], ["aberto", "cite o teste"]);
  assert.deepEqual([ag().demanda.estado, ag().problemas.length], ["encerrar_demanda", 1]);
});

test("CA-7: reprovar volta à revisão com um problema do Auditor que traz o motivo e o comentário", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  const { acao, comentario } = esperandoOAuditor(banco);

  const r = await pedir(acao("reprovar"), { ...POST, corpo: { motivo: "a correção não cobre lista vazia" } });

  assert.equal(r.status, 200);
  const { problema } = ProblemaRegistrado.parse(r.json());
  assert.deepEqual([problema.origem, ag().demanda.estado], ["auditor", "revisar_demanda"]);
  for (const trecho of ["a correção não cobre lista vazia", "falta o caso vazio", "src/app.py:12", URL_DA_THREAD]) {
    assert.ok(problema.descricao.includes(trecho), trecho);
  }
  assert.deepEqual(
    [comentario()?.estado, comentario()?.resposta, comentario()?.desfecho],
    ["aberto", undefined, undefined],
  );
  assert.notEqual(comentario()?.problema, problema.numero);
});

test("I-443 CA-5: reprovar a resposta de um comentário da rodada volta a rodada a implementar sem reabrir a demanda", async () => {
  const { pedir, banco, ag } = await cenario("pr");
  comDemanda(banco, DEMANDA, (agregado) => ({
    ...agregado,
    rodadas: agregado.rodadas.map((r) => (r.rodada_id === 2 ? { ...r, estado: "encerrar_rodada" } : r)),
    tickets: agregado.tickets.map((t) => (t.ticket_id === 8 ? { ...t, estado: "aberto" } : t)),
  }));
  gravarComentarioDoPR(banco, {
    demanda_id: DEMANDA,
    pr: 1,
    thread: "t1",
    autor: "revisora",
    texto: "falta o caso vazio",
    arquivo: "src/app.py",
    linha: 12,
    url: URL_DA_THREAD,
    rodada_id: 2,
    ticket_id: 3,
    resposta: RESPOSTA_PROPOSTA,
    desfecho: "corrigido",
    estado: "proposta",
  });

  const r = await pedir(`/api/demandas/${DEMANDA}/comentarios/1/t1/reprovar`, {
    ...POST,
    corpo: { motivo: "falta o teste do caso vazio" },
  });

  assert.equal(r.status, 204);
  assert.deepEqual([ag().demanda.estado, ag().problemas.length], ["em_execucao", 0]);
  assert.equal(ag().rodadas.find((rodada) => rodada.rodada_id === 2)?.estado, "implementar");
  const correcao = ag().tickets.at(-1);
  assert.deepEqual([correcao?.etapa, correcao?.rodada_id, correcao?.estado], ["implementar", 2, "aberto"]);
  for (const trecho of ["falta o teste do caso vazio", "falta o caso vazio", "src/app.py:12", URL_DA_THREAD]) {
    assert.ok(correcao?.descricao?.includes(trecho), trecho);
  }
  const comentario = lerComentariosDoPR(banco, DEMANDA, 1)[0];
  assert.deepEqual(
    [comentario?.estado, comentario?.resposta, comentario?.desfecho, comentario?.ticket_id],
    ["aberto", undefined, undefined, 3],
  );
});

test("CA-8: reescrever ou reprovar sem indicação pede a indicação e a resposta continua esperando", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  const { acao, comentario } = esperandoOAuditor(banco);
  const antes = [ag(), comentario()];

  for (const [nome, corpo] of [
    ["reescrever", {}],
    ["reescrever", { indicacao: " " }],
    ["reprovar", {}],
    ["reprovar", { motivo: "" }],
  ] as const) {
    const r = await pedir(acao(nome), { ...POST, corpo });
    assert.equal(r.status, 422);
    assert.match(erro(r), /a indicação é obrigatória/);
  }
  const longa = await pedir(acao("reprovar"), { ...POST, corpo: { motivo: "x".repeat(2001) } });
  assert.equal(longa.status, 422);
  assert.deepEqual([ag(), comentario()], antes);
});

const emConcluida = (banco: Cenario["banco"]) => {
  banco.exec("UPDATE demanda SET situacao = 'concluido' WHERE id = 'I-206'");
  return comDemanda(banco, "I-206", (agregado) => ({
    ...agregado,
    demanda: { ...agregado.demanda, estado: "concluida" },
    tickets: [],
    encerramento: encerramentoIntegrado("I-206"),
    pull_requests: [{ ...prFinal, estado: "integrado" as const }],
  }));
};

test("CA-1: o Auditor registra o problema da demanda concluída e ela volta à revisão com o PR final guardado", async () => {
  const { pedir, banco, ag } = await cenario("demanda");
  emConcluida(banco);
  const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo: { descricao: "o login quebrou" } });
  assert.equal(r.status, 200);
  const { problema } = ProblemaRegistrado.parse(r.json());
  const revisao = ag().tickets.find((t) => t.ticket_id === problema.ticket_id);
  assert.deepEqual(
    [ag().demanda.estado, revisao?.etapa, revisao?.descricao],
    ["revisar_demanda", "revisar_demanda", "o login quebrou"],
  );
  assert.deepEqual(
    ag().encerramentos_anteriores.map(({ pr, integracao }) => [pr.numero, integracao.sha]),
    [[1, "def"]],
  );
  assert.equal(montarDemandasDoBanco(banco).pedido("I-206").situacao, "enviado");
  const { encerramentos_anteriores } = PaginaDaDemanda.parse((await pedir("/api/demandas/I-206")).json());
  assert.deepEqual(encerramentos_anteriores, [{ pr: 1, url: "https://pr/1", sha: "def" }]);
});

test("CA-7: registrar o problema da demanda arquivada ou cancelada é recusado e nada muda", async () => {
  for (const estadoFinal of ["arquivada", "cancelada"]) {
    const { pedir, banco, ag } = await cenario("demanda");
    banco.exec(`UPDATE processo_demanda SET estado = '${estadoFinal}' WHERE demanda_id = 'I-206'`);
    const antes = ag();
    const r = await pedir("/api/demandas/I-206/problemas", { ...POST, corpo: { descricao: "x" } });
    assert.equal(r.status, 409);
    assert.match(erro(r), /o problema só se registra com a demanda em encerramento ou concluída/);
    assert.deepEqual(ag(), antes);
  }
});

test("CA-32: cancelar leva a dependente e o histórico fica", async () => {
  const { pedir, estado, ag } = await cenario("demanda");
  const r = await pedir("/api/demandas/I-206/cancelar", POST);
  assert.equal(r.status, 200);
  assert.deepEqual(DemandaComCanceladas.parse(r.json()).canceladas, ["I-206", "I-207"]);
  assert.deepEqual([estado("I-206"), estado("I-207")], ["cancelada", "cancelada"]);
  assert.equal(ag().tickets.length, 1);
});

test("CA-33: cancelar depois da integração confirmada é reprovado e a demanda não muda", async () => {
  const { pedir, banco, estado } = await cenario("demanda");
  comDemanda(banco, "I-206", (ag) => ({
    ...ag,
    demanda: { ...ag.demanda, estado: "encerrar_demanda" },
    encerramento: encerramentoIntegrado("I-206"),
    pull_requests: [prFinal],
  }));
  const r = await pedir("/api/demandas/I-206/cancelar", POST);
  assert.equal(r.status, 409);
  assert.match(erro(r), /integração confirmada/);
  assert.equal(estado(), "encerrar_demanda");
});

test("CA-34 e CA-35: arquivar só a concluída", async () => {
  const { pedir, banco, estado } = await cenario("demanda");
  const recusa = await pedir("/api/demandas/I-206/arquivar", POST);
  assert.equal(recusa.status, 409);
  assert.match(erro(recusa), /só no estado concluida/);
  assert.equal(estado(), "gate_demanda");
  banco.exec("UPDATE processo_demanda SET estado = 'concluida' WHERE demanda_id = 'I-206'");
  const r = await pedir("/api/demandas/I-206/arquivar", POST);
  assert.equal(r.status, 200);
  assert.equal(DemandaArquivada.parse(r.json()).demanda.demanda.estado, "arquivada");
  assert.equal(estado(), "arquivada");
});

function pedidoDaFerramenta(banco: DatabaseSync, corpo?: unknown, headers: Record<string, string> = {}) {
  const autenticacao = autenticacaoDaFerramenta(banco);
  return {
    ...POST,
    corpo,
    cookie: false,
    headers: {
      ...autenticacao.headers,
      "x-fabriquinha-ferramenta": "claude-code",
      "x-fabriquinha-sessao": "S1",
      "x-fabriquinha-confirmar": "sim",
      ...headers,
    },
  };
}

const paginaDe = async ({ pedir }: Cenario, id = DEMANDA) =>
  PaginaDaDemanda.parse((await pedir(`/api/demandas/${id}`)).json());

const acoesDe = async (c: Cenario, id = DEMANDA) =>
  (await paginaDe(c, id)).acoes_externas?.map(({ em: instante, ...acao }) => {
    assert.ok(instante);
    return acao;
  });

const VIA = { ferramenta: "claude-code", sessao: "S1" };

test("I-454 CA-1: a decisão do planejamento enviada por Bearer traz a ferramenta e a sessão", async () => {
  const c = await cenario("planejamento");
  const r = await c.pedir(
    "/api/demandas/I-206/planejamento/decisao",
    pedidoDaFerramenta(c.banco, { resultado: "aprovado" }),
  );
  assert.equal(r.status, 200);
  const [decisao] = (await paginaDe(c)).decisoes;
  assert.deepEqual([decisao?.por, decisao?.via], ["auditor", VIA]);
});

test("I-454 CA-2: a decisão do planejamento pela tela fica sem ferramenta", async () => {
  const c = await cenario("planejamento");
  const r = await c.pedir("/api/demandas/I-206/planejamento/decisao", { ...POST, corpo: { resultado: "aprovado" } });
  assert.equal(r.status, 200);
  const [decisao] = (await paginaDe(c)).decisoes;
  assert.deepEqual([decisao?.por, decisao?.via], ["auditor", undefined]);
});

test("I-454 CA-3: o cancelamento por Bearer aparece com a mesma origem na demanda e na dependente", async () => {
  const c = await cenario("demanda");
  const r = await c.pedir("/api/demandas/I-206/cancelar", pedidoDaFerramenta(c.banco));
  assert.equal(r.status, 200);
  assert.deepEqual(await acoesDe(c), [{ acao: "cancelar", ...VIA }]);
  assert.deepEqual(await acoesDe(c, "I-207"), [{ acao: "cancelar", ...VIA }]);
});

test("I-454: reprovar a demanda por Bearer grava a origem na decisão e no cancelamento", async () => {
  const c = await cenario("demanda");
  const r = await c.pedir(
    "/api/demandas/I-206/decisao",
    pedidoDaFerramenta(c.banco, { resultado: "reprovado", motivo: "escopo grande demais" }),
  );
  assert.equal(r.status, 200);
  assert.deepEqual((await paginaDe(c)).decisoes[0]?.via, VIA);
  assert.deepEqual(await acoesDe(c, "I-207"), [{ acao: "cancelar", ...VIA }]);
});

test("I-454 CA-4 e CA-6: só a reabertura aceita por Bearer entra no histórico, com o ticket", async () => {
  const c = await cenario("demanda");
  const reabrir = () =>
    c.pedir("/api/demandas/tickets/I-206.T1/reabrir", pedidoDaFerramenta(c.banco, { instrucao: "trate o vazio" }));
  assert.equal((await reabrir()).status, 409);
  assert.equal(await acoesDe(c), undefined);
  c.banco.exec("UPDATE ticket_demanda SET estado = 'falhou' WHERE ticket_id = 1");
  assert.equal((await reabrir()).status, 200);
  assert.deepEqual(await acoesDe(c), [{ acao: "reabrir", ticket: "I-206.T1", ...VIA }]);
});

test("I-454 CA-5: o arquivamento por Bearer entra no histórico", async () => {
  const c = await cenario("demanda");
  emConcluida(c.banco);
  const r = await c.pedir("/api/demandas/I-206/arquivar", pedidoDaFerramenta(c.banco));
  assert.equal(r.status, 200);
  assert.deepEqual(await acoesDe(c), [{ acao: "arquivar", ...VIA }]);
});

test("I-454: a ferramenta fora do formato recebe 422 e nada é gravado", async () => {
  const c = await cenario("demanda");
  const antes = c.ag();
  const r = await c.pedir(
    "/api/demandas/I-206/cancelar",
    pedidoDaFerramenta(c.banco, undefined, { "x-fabriquinha-ferramenta": "Claude Code" }),
  );
  assert.equal(r.status, 422);
  assert.match(erro(r), /ferramenta/);
  assert.deepEqual(c.ag(), antes);
});
