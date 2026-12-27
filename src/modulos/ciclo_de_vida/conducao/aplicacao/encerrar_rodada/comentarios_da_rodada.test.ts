import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BRANCH_DEMANDA,
  BRANCH_RODADA,
  cenario,
  DEMANDA,
  hospedagem,
  MARCA,
  REF,
} from "../../../../../../apoio-testes/cenarios/cenario_de_encerramento_rodada.ts";
import { reservadoPeloDespacho } from "../../../../../../apoio-testes/reserva_do_despacho.ts";
import { modulosDoCicloDeTeste } from "../../../../../../apoio-testes/falsos/ambiente_falso.ts";
import { rodarGit } from "../../../../../../apoio-testes/repositorio_de_teste.ts";
import { PULAR_CONSULTA_DO_PI_NO_WINDOWS } from "../../../../../../apoio-testes/falsos/pi_falso.ts";
import { carregarSessoesDoContexto } from "../../../../../../apoio-testes/sessoes_de_teste.ts";
import {
  carregarDemanda,
  comentarioEsperandoOAuditor,
  concordarComAResposta,
  devolverRodadaPelaRespostaReprovada,
  lerComentariosDoPR,
  pedirReescritaDaResposta,
  reabrir,
} from "../../../processo/publico.ts";
import { AUDITOR, Endereco } from "../../../etapas/publico.ts";
import { anotar } from "../../../../../shared/infra/registro.ts";
import { relogioFixo } from "../../../../../shared/nucleo/relogio.ts";
import { corrigeComentarioDaRodada, gravarComentarioDaRodada } from "./comentarios_da_rodada.ts";
import { ConducaoDeEncerrarRodada } from "./conducao_de_encerrar_rodada.ts";

const relogio = relogioFixo("2026-01-01T00:00:00.000Z");
const URL_DA_THREAD = "https://github.com/org/loja/pull/1#discussion_r1";
const THREAD = { autor: "revisora", texto: "falta o caso vazio", arquivo: "b.txt", linha: 1 };

async function cenarioComThreadTratada(...outrasThreads: { autor: string; texto: string }[]) {
  const base = await cenario({ statusEncerrar: "aberto" });
  hospedagem.abrirPr({
    head: BRANCH_RODADA,
    base: BRANCH_DEMANDA,
    titulo: "velho",
    corpo: `${MARCA}\nvelho`,
    estado: "aberto",
    comentarios: [THREAD, ...outrasThreads],
  });
  const sha = rodarGit(base.rodada, "rev-parse", "HEAD");
  gravarComentarioDaRodada(base.banco, { ...REF, pr: 1, ticket_id: 4 }, { ...THREAD, id: "T1", url: URL_DA_THREAD });
  const resposta = (texto: string) => ({ chamadaUnica: { saida: `CORRIGIDO ${sha.slice(0, 7)}\n${texto}` } });
  base.piFalso.roteirizar([{}, resposta("cobri o caso vazio")]);
  const conduzir = () =>
    new ConducaoDeEncerrarRodada({
      ...modulosDoCicloDeTeste(base.banco),
      relogio,
      registro: anotar,
    }).conduzir(reservadoPeloDespacho(base.banco, Endereco.doTicket(DEMANDA, 8)));
  const gravados = () => lerComentariosDoPR(base.banco, DEMANDA, 1);
  return {
    ...base,
    sha,
    resposta,
    conduzir,
    gravados,
    aceitar: () => {
      concordarComAResposta(base.banco, DEMANDA, 1, "T1", String(gravados()[0]?.resposta));
    },
    execucoesDoAgente: () => carregarSessoesDoContexto(base.banco, { demanda_id: DEMANDA, ticket_id: 8 }).execucoes,
    threads: () => hospedagem.prs()[0]?.comentarios ?? [],
  };
}

const opcoes = { skip: PULAR_CONSULTA_DO_PI_NO_WINDOWS };

test("CA-3: a thread tratada ganha resposta proposta e o PR da rodada não vai ao gate", opcoes, async () => {
  const c = await cenarioComThreadTratada();

  await c.conduzir();

  const [proposto] = c.gravados();
  assert.equal(proposto?.resposta, `Corrigido no commit ${c.sha.slice(0, 7)}. cobri o caso vazio`);
  assert.equal(proposto.estado, "proposta");
  assert.equal(c.estado(), "encerrar_rodada");
  assert.equal(c.ticket()?.estado, "aberto");
  const pedidosAoModelo = JSON.stringify(c.piFalso.registro().filter((entrada) => entrada.evento === "chamada_unica"));
  assert.match(pedidosAoModelo, /\+b\.txt/);
  assert.doesNotMatch(pedidosAoModelo, /\+a\.txt/);
  assert.equal(c.ag().tickets.filter((t) => t.ticket_id > 8).length, 0);
  assert.equal(comentarioEsperandoOAuditor(c.banco, DEMANDA, 1, "T1").rodada_id, 2);
});

test("o redespacho na espera não sobe o pi nem fala com a plataforma", opcoes, async () => {
  const c = await cenarioComThreadTratada();
  await c.conduzir();
  const chamadas = hospedagem.chamadas().length;
  const prompts = c.piFalso.prompts().length;

  await c.conduzir();
  await c.conduzir();

  assert.equal(hospedagem.chamadas().length, chamadas);
  assert.equal(c.piFalso.prompts().length, prompts);
  assert.equal(c.execucoesDoAgente().length, 1);
  assert.equal(c.ticket()?.estado, "aberto");
});

test("CA-4: com a resposta aceita, posta, resolve e o PR vai ao gate sem subir o pi", opcoes, async () => {
  const c = await cenarioComThreadTratada();
  await c.conduzir();
  c.aceitar();

  await c.conduzir();

  assert.equal(c.estado(), "gate_pr");
  assert.equal(c.gravados()[0]?.estado, "postada");
  assert.match(c.threads()[0]?.resposta ?? "", /cobri o caso vazio/);
  assert.equal(c.threads()[0]?.status, "resolvida");
  assert.equal(c.execucoesDoAgente().length, 1);
});

test("reescrever regera a resposta sem subir o pi e volta a esperar", opcoes, async () => {
  const c = await cenarioComThreadTratada();
  await c.conduzir();
  pedirReescritaDaResposta(c.banco, DEMANDA, 1, "T1", "cite o teste");
  c.piFalso.roteirizar([c.resposta("o teste do caso vazio está em c.txt")]);

  await c.conduzir();

  assert.match(c.gravados()[0]?.resposta ?? "", /o teste do caso vazio está em c\.txt/);
  assert.equal(c.gravados()[0]?.estado, "proposta");
  assert.equal(c.execucoesDoAgente().length, 1);
  assert.equal(c.ticket()?.estado, "aberto");
});

test("falhar: o erro da conferência sem o agente falha o ticket e, reaberto, confere de novo", opcoes, async () => {
  const c = await cenarioComThreadTratada();
  await c.conduzir();
  c.aceitar();
  hospedagem.falhar("api graphql", "GraphQL: sem permissão");

  await c.conduzir();

  assert.equal(c.ticket()?.estado, "falhou");
  assert.equal(c.estado(), "encerrar_rodada");

  hospedagem.voltarAAceitarTudo();
  reabrir(c.banco, DEMANDA, { ticket_id: 8, instrucao: "de novo" }, AUDITOR, relogio);
  await c.conduzir();

  assert.equal(c.estado(), "gate_pr");
  assert.equal(c.execucoesDoAgente().length, 1);
});

test(
  "falhar: a resposta que o modelo não decidiu é pedida de novo ao reabrir, com outra já proposta",
  opcoes,
  async () => {
    const c = await cenarioComThreadTratada({ autor: "bia", texto: "renomeie" });
    gravarComentarioDaRodada(
      c.banco,
      { ...REF, pr: 1, ticket_id: 4 },
      { id: "T2", autor: "bia", texto: "renomeie", url: URL_DA_THREAD },
    );
    c.piFalso.roteirizar([{}, c.resposta("cobri"), { chamadaUnica: { saida: "não sei" } }]);

    await c.conduzir();

    assert.equal(c.ticket()?.estado, "falhou");
    reabrir(c.banco, DEMANDA, { ticket_id: 8, instrucao: "de novo" }, AUDITOR, relogio);
    c.piFalso.roteirizar([c.resposta("renomeei")]);
    await c.conduzir();

    assert.deepEqual(
      c.gravados().map((g) => g.estado),
      ["proposta", "proposta"],
    );
    assert.equal(c.ticket()?.estado, "aberto");
    const chamadas = hospedagem.chamadas().length;

    await c.conduzir();

    assert.equal(hospedagem.chamadas().length, chamadas);
  },
);

test(
  "com a resolução recusada depois da resposta, o ticket reaberto só resolve: uma única resposta",
  opcoes,
  async () => {
    const c = await cenarioComThreadTratada();
    await c.conduzir();
    c.aceitar();
    const respostasPostadas = () =>
      hospedagem.chamadas().filter((x) => x.args.some((a) => a.includes("addPullRequestReviewThreadReply"))).length;
    hospedagem.falhar("api graphql resolveReviewThread", "HTTP 500");

    await c.conduzir();

    assert.equal(c.ticket()?.estado, "falhou");
    assert.equal(c.gravados()[0]?.estado, "respondida");

    hospedagem.voltarAAceitarTudo();
    reabrir(c.banco, DEMANDA, { ticket_id: 8, instrucao: "de novo" }, AUDITOR, relogio);
    await c.conduzir();

    assert.equal(respostasPostadas(), 1);
    assert.equal(c.threads()[0]?.status, "resolvida");
    assert.equal(c.estado(), "gate_pr");
  },
);

test(
  "corrige comentário o implementar que o comentário criou e o da reprovação da resposta, e nenhum outro",
  opcoes,
  async () => {
    const c = await cenarioComThreadTratada();
    await c.conduzir();
    const [proposta] = c.gravados();
    assert.ok(proposta);

    devolverRodadaPelaRespostaReprovada(c.banco, proposta, "falta o teste", relogio);

    const ag = carregarDemanda(c.banco, DEMANDA);
    const corrige = (ticket_id: number) => corrigeComentarioDaRodada(c.banco, ag, { ...REF, ticket_id });
    assert.deepEqual([corrige(4), corrige(9), corrige(8)], [true, true, false]);
  },
);

test("thread nova junto de uma aceita: só a nova vira correção e a aceita ainda não é postada", opcoes, async () => {
  const c = await cenarioComThreadTratada();
  await c.conduzir();
  c.aceitar();
  hospedagem.mudar(1, { comentarios: [...c.threads(), { autor: "bia", texto: "renomeie" }] });

  await c.conduzir();

  assert.equal(c.estado(), "implementar");
  assert.deepEqual(
    c
      .ag()
      .tickets.filter((t) => t.ticket_id > 8)
      .map((t) => t.titulo),
    ["Corrigir o comentário de bia no PR da I-206.R2"],
  );
  assert.equal(c.gravados()[0]?.estado, "aceita");
  assert.equal(c.threads()[0]?.resposta, undefined);
});

test("a thread resolvida fora não é postada nem faz conferir de novo a cada ciclo", opcoes, async () => {
  const c = await cenarioComThreadTratada({ autor: "bia", texto: "renomeie" });
  gravarComentarioDaRodada(
    c.banco,
    { ...REF, pr: 1, ticket_id: 4 },
    { id: "T2", autor: "bia", texto: "renomeie", url: URL_DA_THREAD },
  );
  c.piFalso.roteirizar([{}, c.resposta("cobri"), c.resposta("renomeei")]);
  await c.conduzir();
  const [primeira, segunda] = c.threads();
  assert.ok(primeira && segunda);
  hospedagem.mudar(1, { comentarios: [{ ...primeira, resolvido: true }, segunda] });
  pedirReescritaDaResposta(c.banco, DEMANDA, 1, "T2", "seja direto");
  c.piFalso.roteirizar([c.resposta("renomeado")]);
  await c.conduzir();
  const chamadas = hospedagem.chamadas().length;

  await c.conduzir();

  assert.equal(hospedagem.chamadas().length, chamadas);
  assert.deepEqual(
    c.gravados().map((g) => [g.estado, g.resposta === undefined]),
    [
      ["aberto", true],
      ["proposta", false],
    ],
  );
  concordarComAResposta(c.banco, DEMANDA, 1, "T2", String(c.gravados()[1]?.resposta));
  await c.conduzir();
  assert.equal(c.estado(), "gate_pr");
  assert.equal(c.threads()[0]?.resposta, undefined);
});
