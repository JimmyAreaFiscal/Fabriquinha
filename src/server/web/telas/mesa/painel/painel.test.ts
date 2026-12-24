import assert from "node:assert/strict";
import { test } from "node:test";
import type { PaginaDaDemanda } from "../../../../system/api/contrato/demanda.ts";
import type { Constelacao, PlanetaDaDemanda } from "../constelacao.ts";
import { type LeituraDaDemanda, painelDaDemanda } from "./painel.ts";

const AGORA = Date.parse("2026-12-14T15:00:00.000Z");

const planeta = (demanda: string, resto: Partial<PlanetaDaDemanda> = {}): PlanetaDaDemanda => ({
  demanda,
  projeto: "loja",
  titulo: `Título de ${demanda}`,
  indiceDaColuna: 4,
  rotuloDaColuna: "Desenvolvimento",
  rotulosDasColunas: ["Desenvolvimento"],
  colunaQueAguardaVoce: undefined,
  etapasEmExecucao: [],
  luasExecutadas: 0,
  luasPorFazer: 0,
  bloqueios: [],
  orbita: undefined,
  nivel: 0,
  ...resto,
});

const constelacaoCom = (...planetas: PlanetaDaDemanda[]): Constelacao => ({
  colunas: [],
  planetas,
  etapasTrabalhando: [],
  entregues: [],
  comAgente: 0,
  aguardamVoce: 0,
  emOrbita: 0,
  entreguesNoMes: 0,
  previsaoDeTudoNoGate: { situacao: "nada_em_andamento" },
});

type Execucao = PaginaDaDemanda["execucoes"][number];

const execucaoIniciadaEm = (inicio: string): Execucao => ({
  id: `execucao-${inicio}`,
  ticket: "I-1.T1",
  inicio,
  falha: false,
  persona: null,
});

const paginaLida = (resto: Partial<PaginaDaDemanda> = {}): LeituraDaDemanda => ({
  situacao: "lida",
  pagina: {
    pendencias: [],
    demanda: {
      id: "I-1",
      projeto: "loja",
      titulo: "Título de I-1",
      tipo: "funcionalidade",
      descricao: "# Problema\n\nA busca **não** acha <b>nada</b>.\n\n# Fora de escopo\n\nO resto.",
      estado: "em_execucao",
      terminal: false,
      arquivavel: false,
    },
    rodadas: [],
    tickets: [],
    tempo_por_etapa: [],
    decisoes: [],
    execucoes: [],
    commits: [],
    respostas_automaticas: [],
    reprocessamentos: [],
    comentarios_do_pr: [],
    problemas: [],
    encerramentos_anteriores: [],
    evidencias: [],
    encerramento: { passos: [], limpeza_pendente: [] },
    dependencias: [],
    dependentes: [],
    uso: {
      modelos: [],
      custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
      textoDoCusto: "US$ 1,50",
    },
    ...resto,
  },
});

const CARREGANDO: LeituraDaDemanda = { situacao: "carregando" };

const secaoDoPainel = (html: string, titulo: string): string | undefined =>
  new RegExp(`<section><h3>${titulo}</h3>(.*?)</section>`, "s").exec(html)?.[1];

test("o cabeçalho do painel abre a demanda em nova aba e diz o tipo, o id, o título escapado e a coluna", () => {
  const html = painelDaDemanda(
    planeta("I-1", { titulo: "Busca <rápida>", rotulosDasColunas: ["Desenvolvimento", "Aprovação do PR"] }),
    constelacaoCom(),
    CARREGANDO,
    AGORA,
  );
  assert.match(
    html,
    /<button type="button" class="btn btn-icone btn-fantasma painel-fechar" data-fechar-painel aria-label="Fechar">×<\/button>/,
  );
  assert.match(
    html,
    /<a class="painel-topo" href="\/demandas\/I-1" target="_blank" rel="noopener" title="Abrir a demanda em nova aba">/,
  );
  assert.match(html, /<span class="painel-tipo">Demanda<\/span><span class="painel-id">I-1 /);
  assert.match(html, /<span class="painel-titulo">Busca &#60;rápida&#62;<\/span>/);
  assert.match(html, /<circle class="planeta-corpo" r="16"\/>/);
  assert.match(html, /<span class="painel-fase">Desenvolvimento e Aprovação do PR<\/span>/);
});

test("o planeta livre sem agente diz onde está parado; com tickets, mostra quantos foram executados e quantos faltam", () => {
  const parado = painelDaDemanda(planeta("I-1"), constelacaoCom(), CARREGANDO, AGORA);
  assert.match(parado, /<span class="pill">Sem agente<\/span>/);
  assert.equal(
    secaoDoPainel(parado, "O que está acontecendo"),
    "<p>Está em Desenvolvimento, sem agente trabalhando agora.</p>",
  );
  const comTickets = painelDaDemanda(
    planeta("I-1", { luasExecutadas: 1, luasPorFazer: 2, etapasEmExecucao: ["implementar"] }),
    constelacaoCom(),
    CARREGANDO,
    AGORA,
  );
  assert.match(comTickets, /<span class="pill pill-rodando">Agente trabalhando<\/span>/);
  assert.equal(
    secaoDoPainel(comTickets, "O que está acontecendo"),
    '<p>O agente trabalha em Desenvolvimento.</p><div class="painel-progresso" aria-hidden="true"><i style="width:33%"></i></div><div class="painel-numeros"><span>1 executado</span><span>2 por fazer</span></div>',
  );
  const doisExecutados = painelDaDemanda(planeta("I-1", { luasExecutadas: 2 }), constelacaoCom(), CARREGANDO, AGORA);
  assert.match(doisExecutados, /<i style="width:100%"><\/i>.*<span>2 executados<\/span><span>0 por fazer<\/span>/);
});

test("a dependente junta as situações: bloqueada por uma ou por várias, e esperando você", () => {
  const html = painelDaDemanda(
    planeta("I-3", {
      nivel: 2,
      orbita: "I-2",
      bloqueios: ["I-2"],
      colunaQueAguardaVoce: "Aprovação da demanda",
      rotulosDasColunas: ["Aprovação da demanda"],
    }),
    constelacaoCom(),
    CARREGANDO,
    AGORA,
  );
  assert.match(html, /<span class="painel-tipo">Demanda dependente · nível 2<\/span>/);
  assert.match(html, /<circle class="planeta-corpo" r="7"\/>/);
  assert.match(
    html,
    /<span class="pill pill-falha">Bloqueada<\/span><span class="pill pill-aguarda">Aguarda você<\/span>/,
  );
  assert.equal(
    secaoDoPainel(html, "Situação"),
    "<p>Espera I-2 ser concluída. Depois segue em Aprovação da demanda. Espera a sua decisão em Aprovação da demanda.</p>",
  );
  const porVarias = painelDaDemanda(
    planeta("I-4", { nivel: 1, orbita: "I-1", bloqueios: ["I-1", "I-2", "I-3"] }),
    constelacaoCom(),
    CARREGANDO,
    AGORA,
  );
  assert.equal(
    secaoDoPainel(porVarias, "Situação"),
    "<p>Espera I-1, I-2 e I-3 serem concluídas. Depois segue em Desenvolvimento.</p>",
  );
});

test("o que a demanda deve fazer é o resumo da descrição; enquanto a página não chega, carregando, e o erro no lugar", () => {
  const umPlaneta = planeta("I-1");
  assert.equal(
    secaoDoPainel(painelDaDemanda(umPlaneta, constelacaoCom(), CARREGANDO, AGORA), "O que deve fazer"),
    '<p class="muted">Carregando…</p>',
  );
  const comErro = painelDaDemanda(umPlaneta, constelacaoCom(), { erro: "a demanda <I-1> não existe" }, AGORA);
  assert.equal(secaoDoPainel(comErro, "O que deve fazer"), '<p class="muted">a demanda &#60;I-1&#62; não existe</p>');
  assert.equal(secaoDoPainel(comErro, "Previsão"), undefined);
  const lida = secaoDoPainel(painelDaDemanda(umPlaneta, constelacaoCom(), paginaLida(), AGORA), "O que deve fazer");
  assert.match(lida ?? "", /^<div class="md painel-descricao">/);
  assert.match(lida ?? "", /A busca <strong>não<\/strong> acha/);
  assert.doesNotMatch(lida ?? "", /<b>nada<\/b>|O resto/);
});

test("de quem depende: a cadeia de órbitas até ela, e as outras que também a bloqueiam, cada uma abrindo em nova aba", () => {
  const principal = planeta("I-1");
  const dependente = planeta("I-2", { nivel: 1, orbita: "I-1", bloqueios: ["I-1"] });
  const daDependente = planeta("I-3", { nivel: 2, orbita: "I-2", bloqueios: ["I-2", "I-9", "I-1"] });
  const constelacao = constelacaoCom(principal, dependente, daDependente);
  assert.equal(secaoDoPainel(painelDaDemanda(principal, constelacao, CARREGANDO, AGORA), "Depende de"), undefined);
  const linkDe = (demanda: string, titulo: string): string =>
    `<a class="painel-demanda" href="/demandas/${demanda}" target="_blank" rel="noopener" title="Abrir a demanda em nova aba"><b>${demanda}</b><span>${titulo}</span><i aria-hidden="true">↗</i></a>`;
  const seta = '<span class="painel-seta" aria-hidden="true">↳</span>';
  assert.equal(
    secaoDoPainel(painelDaDemanda(daDependente, constelacao, CARREGANDO, AGORA), "Depende de"),
    '<ol class="painel-cadeia">' +
      `<li style="--profundidade:0">${linkDe("I-1", "Título de I-1")}</li>` +
      `<li style="--profundidade:1">${seta}${linkDe("I-2", "Título de I-2")}</li>` +
      `<li style="--profundidade:2">${seta}<span class="painel-esta">I-3 (esta)</span></li>` +
      `<li style="--profundidade:0">${linkDe("I-9", "")}</li>` +
      `<li style="--profundidade:0">${linkDe("I-1", "Título de I-1")}</li>` +
      "</ol>",
  );
  const bloqueadaPorQuemNaoEstaNoCeu = planeta("I-5", { bloqueios: ["I-9"] });
  assert.equal(
    secaoDoPainel(
      painelDaDemanda(bloqueadaPorQuemNaoEstaNoCeu, constelacaoCom(bloqueadaPorQuemNaoEstaNoCeu), CARREGANDO, AGORA),
      "Depende de",
    ),
    `<ol class="painel-cadeia"><li style="--profundidade:0">${linkDe("I-9", "")}</li></ol>`,
  );
});

test("quem depende dela vem em árvore, sem seguir de novo a dependência circular", () => {
  const principal = planeta("I-1", { bloqueios: ["I-3"] });
  const dependente = planeta("I-2", { nivel: 1, orbita: "I-1", bloqueios: ["I-1"] });
  const daDependente = planeta("I-3", { nivel: 2, orbita: "I-2", bloqueios: ["I-2"] });
  const outraDependente = planeta("I-4", { nivel: 1, orbita: "I-1", bloqueios: ["I-1"] });
  const constelacao = constelacaoCom(principal, dependente, daDependente, outraDependente);
  const arvore = secaoDoPainel(painelDaDemanda(principal, constelacao, CARREGANDO, AGORA), "Dependem dela") ?? "";
  assert.deepEqual(
    [...arvore.matchAll(/--profundidade:(\d)">.*?<b>(I-\d)<\/b>/g)].map(([, profundidade, demanda]) => [
      profundidade,
      demanda,
    ]),
    [
      ["0", "I-2"],
      ["1", "I-3"],
      ["0", "I-4"],
    ],
  );
  assert.equal(
    secaoDoPainel(painelDaDemanda(outraDependente, constelacao, CARREGANDO, AGORA), "Dependem dela"),
    undefined,
  );
});

test("a previsão da demanda em andamento diz quando começou, quando chega ao seu gate e quanto do caminho já andou", () => {
  const emAndamento = planeta("I-1", { etapasEmExecucao: ["implementar"] });
  const html = painelDaDemanda(
    emAndamento,
    constelacaoCom(),
    paginaLida({
      execucoes: ["2026-12-14T13:00:00.000Z", "2026-12-14T11:00:00.000Z", "2026-12-14T14:00:00.000Z"].map(
        execucaoIniciadaEm,
      ),
      previsao: {
        gate: "Aprovação do PR",
        restante_ms: 14_400_000,
        chega_em: "2026-12-14T19:00:00.000Z",
        fim: { sem_previsao: "sem amostra" },
      },
    }),
    AGORA,
  );
  assert.equal(
    secaoDoPainel(html, "Previsão"),
    '<dl class="painel-tempo"><dt>Começou</dt><dd>seg. 14/12, 08:00<small>há 4 h</small></dd>' +
      "<dt>Chega ao seu gate</dt><dd>seg. 14/12, 16:00<small>em 4 h · Aprovação do PR</small></dd></dl>" +
      '<div class="painel-caminho" aria-hidden="true"><i style="width:50.0%"></i></div>',
  );
  assert.equal(
    secaoDoPainel(painelDaDemanda(emAndamento, constelacaoCom(), CARREGANDO, AGORA), "Previsão"),
    '<p class="muted">Carregando…</p>',
  );
});

test("sem execução e sem previsão, a demanda livre só diz que não há previsão, com o motivo quando a API o dá", () => {
  const livre = planeta("I-1");
  assert.equal(
    secaoDoPainel(painelDaDemanda(livre, constelacaoCom(), paginaLida(), AGORA), "Previsão"),
    '<dl class="painel-tempo"><dt>Chega ao seu gate</dt><dd>Sem previsão<small></small></dd></dl>',
  );
  assert.equal(
    secaoDoPainel(
      painelDaDemanda(livre, constelacaoCom(), paginaLida({ previsao: { sem_previsao: "sem histórico" } }), AGORA),
      "Previsão",
    ),
    '<dl class="painel-tempo"><dt>Chega ao seu gate</dt><dd>Sem previsão<small>sem histórico</small></dd></dl>',
  );
  const comExecucaoSemPrevisao = painelDaDemanda(
    livre,
    constelacaoCom(),
    paginaLida({ execucoes: [execucaoIniciadaEm("2026-12-14T11:00:00.000Z")] }),
    AGORA,
  );
  assert.doesNotMatch(comExecucaoSemPrevisao, /painel-caminho/);
});

test("a demanda que já espera você já chegou ao gate; a bloqueada começa depois da liberação e fica sem data", () => {
  const esperando = planeta("I-1", { colunaQueAguardaVoce: "Aprovação do PR" });
  const previsao = {
    gate: "Aprovação do PR",
    restante_ms: 0,
    chega_em: "2026-12-14T19:00:00.000Z",
    fim: { sem_previsao: "sem amostra" },
  };
  assert.equal(
    secaoDoPainel(painelDaDemanda(esperando, constelacaoCom(), paginaLida({ previsao }), AGORA), "Previsão"),
    '<dl class="painel-tempo"><dt>Chega ao seu gate</dt><dd>Já chegou<small>aguardando você</small></dd></dl>',
  );
  const bloqueada = planeta("I-2", { nivel: 1, orbita: "I-1", bloqueios: ["I-1", "I-5"] });
  assert.equal(
    secaoDoPainel(painelDaDemanda(bloqueada, constelacaoCom(), paginaLida({ previsao }), AGORA), "Previsão"),
    '<dl class="painel-tempo"><dt>Começa</dt><dd>Depois da liberação<small>quando I-1 e I-5 forem concluídas</small></dd>' +
      "<dt>Chega ao seu gate</dt><dd>Sem data<small>só depois de liberada</small></dd></dl>",
  );
  const bloqueadaPorUma = planeta("I-3", { nivel: 1, orbita: "I-1", bloqueios: ["I-1"] });
  assert.match(
    painelDaDemanda(bloqueadaPorUma, constelacaoCom(), paginaLida(), AGORA),
    /<dd>Depois da liberação<small>quando I-1 for concluída<\/small><\/dd>/,
  );
});
