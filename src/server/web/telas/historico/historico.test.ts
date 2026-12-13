import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { SessaoDeDemanda } from "../../../system/api/contrato/sessoes/historico.ts";
import { consulta, contagem, dia, listaDoHistorico, paginaDoHistorico } from "./historico.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

process.env.TZ = "America/Sao_Paulo";

const AGORA = Date.parse("2026-10-12T15:00:00.000Z");

const sessaoDeExemplo = (sobrescritos: Partial<SessaoDeDemanda> = {}): SessaoDeDemanda => ({
  sessao: "a1/b2",
  projeto: "loja <api>",
  demanda: "I-37",
  titulo: "Board <por> estado",
  ticket: "I-37.T109",
  etapa: "planejar",
  modo: "autonomo",
  estado: "terminada",
  desde: "2026-10-12T13:34:00.000Z",
  inicio: "2026-10-12T13:00:00.000Z",
  resultado: "concluida",
  ...sobrescritos,
});

test("página: a busca da demanda e os seletores de projeto e etapa com o que o Auditor escolheu, e o lugar da contagem e da lista", () => {
  const html = paginaDoHistorico(["loja", "site <pessoal>"], {
    projeto: "loja",
    demanda: 'I-"2',
    etapa: "revisar_rodada",
  });
  assert.match(
    html,
    /<h1>Histórico<\/h1><span class="muted" data-contagem>sessões terminadas · a mais recente primeiro<\/span>/,
  );
  assert.match(html, /<input data-f="demanda" aria-label="Demanda" value="I-&#34;2" placeholder="Demanda, como I-340"/);
  assert.match(
    html,
    /<span class="seletor-do-historico"><select data-f="projeto" aria-label="Projeto"><option value="">Todos os projetos<\/option><option value="loja" selected>loja<\/option>/,
  );
  assert.match(html, /<option value="site &#60;pessoal&#62;">site &#60;pessoal&#62;<\/option>/);
  assert.match(html, /<select data-f="etapa" aria-label="Etapa"><option value="">Todas as etapas<\/option>/);
  assert.match(html, /<option value="implementar">Implementação<\/option>/);
  assert.match(html, /<option value="revisar_rodada" selected>Revisão da rodada<\/option>/);
  assert.match(html, /<\/select><\/span><\/div><div data-lista><\/div><\/div>$/);
});

test("consulta: só os filtros escolhidos, com a demanda como foi digitada, que a API lê", () => {
  assert.equal(consulta({ projeto: "", demanda: "", etapa: "" }), "escopo=historico");
  assert.equal(
    consulta({ projeto: "loja api", demanda: "I-29", etapa: "planejar" }),
    "escopo=historico&projeto=loja+api&demanda=I-29&etapa=planejar",
  );
  assert.equal(consulta({ projeto: "", demanda: "29", etapa: "" }), "escopo=historico&demanda=29");
  assert.equal(consulta({ projeto: "", demanda: "I-x", etapa: "" }), "escopo=historico&demanda=I-x");
});

test("contagem e dia: o total com milhar e a ordem; Hoje, Ontem, a data e o ano quando não é o de agora", () => {
  assert.deepEqual(
    [contagem(0), contagem(1), contagem(2718)],
    [
      "0 sessões terminadas · a mais recente primeiro",
      "1 sessão terminada · a mais recente primeiro",
      "2.718 sessões terminadas · a mais recente primeiro",
    ],
  );
  assert.equal(dia("2026-10-12T03:00:00.000Z", AGORA), "Hoje");
  assert.equal(dia("2026-10-12T02:59:00.000Z", AGORA), "Ontem");
  assert.equal(dia("2026-10-09T17:40:00.000Z", AGORA), "09/10");
  assert.equal(dia("2025-12-31T12:00:00.000Z", AGORA), "31/12/2025");
});

test("lista: por dia, na ordem em que veio, cada linha um link para a sessão com hora, ticket, título e etapa", () => {
  const html = listaDoHistorico(
    [
      sessaoDeExemplo(),
      sessaoDeExemplo({ sessao: "x", desde: "2026-10-11T21:47:00.000Z", resultado: "falha" }),
      sessaoDeExemplo({ sessao: "y", desde: "2026-10-08T19:58:00.000Z", etapa: "ajustar_resultado" }),
    ],
    AGORA,
  );
  assert.deepEqual(
    [...html.matchAll(/<section class="dia" aria-label="Sessões de ([^"]+)"><h2>([^<]+)<\/h2>/g)].map(
      (capturasDoDia) => [capturasDoDia[1], capturasDoDia[2]],
    ),
    [
      ["Hoje", "Hoje"],
      ["Ontem", "Ontem"],
      ["08/10", "08/10"],
    ],
  );
  assert.ok(
    html.includes(
      '<a class="linha-do-historico" href="/sessions/a1%2Fb2"><span class="hora">10:34</span><span class="id">I-37.T109</span><span class="titulo" title="Board &#60;por&#62; estado">Board &#60;por&#62; estado</span><span class="etapa-da-sessao">Planejamento</span></a>',
    ),
    html,
  );
  assert.match(html, /href="\/sessions\/x"><span class="hora">18:47<\/span>/);
  assert.match(html, /href="\/sessions\/y">.*<span class="etapa-da-sessao">Sessão em aberto<\/span>/);
  assert.equal(listaDoHistorico([], AGORA), '<p class="muted">Nenhuma sessão com esses filtros.</p>');
});
