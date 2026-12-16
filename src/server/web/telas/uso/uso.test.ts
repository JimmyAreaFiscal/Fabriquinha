import assert from "node:assert/strict";
import { test } from "node:test";
import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import type { EtapaTicket } from "../../../../modulos/ciclo_de_vida/publico.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import type { InteracaoDoAuditor } from "../../../system/api/contrato/metricas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import { type DadosDoUso, type EstadoDoUso, paginaDoUso } from "./uso.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));
process.env.TZ = "America/Sao_Paulo";

type EtapaDoFluxo = InteracaoDoAuditor["fluxo"][number];
type ArtefatoDaEtapa = EtapaDoFluxo["artefatos"][number];

/** O texto visível do HTML, sem tags e com os espaços juntados. */
const textoVisivel = (html: string) =>
  html
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();

const artefato = (parcial: Partial<ArtefatoDaEtapa> & Pick<ArtefatoDaEtapa, "tipo">): ArtefatoDaEtapa => ({
  produtor: "agente",
  gerados: 0,
  abertos: 0,
  lidosAteOFim: 0,
  taxaDeAbertura: null,
  taxaDeLeituraAteOFim: null,
  tokensEscritos: 0,
  custoDeEscrita: 0,
  escritosSemPreco: 0,
  ...parcial,
});

const etapaDoFluxo = (
  etapa: EtapaTicket,
  custoConhecido: number,
  parcial: Partial<Omit<EtapaDoFluxo, "etapa" | "custo">> & { trabalhosSemCusto?: number } = {},
): EtapaDoFluxo => {
  const { trabalhosSemCusto = 0, ...resto } = parcial;
  return {
    etapa,
    execucoes: 0,
    sessoesExternas: 0,
    custo: { conhecido: custoConhecido, trabalhosSemCusto, trabalhosComCustoEstimado: 0 },
    artefatos: [],
    ...resto,
  };
};

const SEM_MUDANCAS = { reprovacao: 0, ajuste_na_conversa: 0, resposta_fora_da_recomendada: 0, nota_abaixo_de_5: 0 };

const INTERACAO: InteracaoDoAuditor = {
  periodoMedido: { inicio: "2026-12-12T15:00:00.000Z", fim: "2027-01-01T00:00:00.000Z" },
  fluxo: [
    etapaDoFluxo("encerrar_rodada", 20, {
      execucoes: 119,
      artefatos: [
        artefato({
          tipo: "mensagem_pr",
          gerados: 101,
          tokensEscritos: 147_000,
          custoDeEscrita: 1.5,
          escritosSemPreco: 2,
        }),
        artefato({ tipo: "aula_codigo", gerados: 101, tokensEscritos: 106_000, custoDeEscrita: 2.12 }),
        artefato({ tipo: "video_demonstracao" }),
        artefato({ tipo: "pr_aberto", produtor: "fabriquinha", gerados: 100, abertos: 4, lidosAteOFim: 1 }),
        artefato({ tipo: "pr", produtor: "fabriquinha", gerados: 100, abertos: 6, lidosAteOFim: null }),
      ],
    }),
    etapaDoFluxo("entender_e_desenhar", 5, {
      sessoesExternas: 1,
      trabalhosSemCusto: 1,
      artefatos: [
        artefato({ tipo: "criterios_aceite", produtor: "externo", gerados: 62, abertos: 5, lidosAteOFim: 4 }),
        artefato({ tipo: "prototipo", produtor: "externo" }),
      ],
    }),
    etapaDoFluxo("planejar", 8, {
      execucoes: 1,
      artefatos: [
        artefato({
          tipo: "plano",
          gerados: 63,
          abertos: 4,
          lidosAteOFim: 1,
          tokensEscritos: 99_000,
          custoDeEscrita: 0.004,
        }),
      ],
    }),
    etapaDoFluxo("implementar", 180.81, {
      execucoes: 373,
      artefatos: [
        artefato({ tipo: "execucao_testes", produtor: "fabriquinha", gerados: 248, abertos: 2, lidosAteOFim: 2 }),
      ],
    }),
    etapaDoFluxo("revisar_demanda", 144.38, {
      execucoes: 83,
      artefatos: [artefato({ tipo: "testes_estresse", gerados: 74, tokensEscritos: 27_000, custoDeEscrita: 0.27 })],
    }),
    etapaDoFluxo("ajustar_resultado", 0),
  ],
  etapas: [
    { etapa: "implementar", total: 3, recomendadas: 1, percentual: (100 * 1) / 3 },
    { etapa: "planejar", total: 0, recomendadas: 0, percentual: null },
  ],
  gates: [
    { gate: "gate_demanda", total: 62, aprovadoSemMudanca: 100, semMudanca: 62, mudancas: SEM_MUDANCAS },
    {
      gate: "gate_planejamento",
      total: 73,
      aprovadoSemMudanca: (100 * 64) / 73,
      semMudanca: 64,
      mudancas: { ...SEM_MUDANCAS, reprovacao: 9 },
    },
    { gate: "gate_pr", total: 0, aprovadoSemMudanca: null, semMudanca: 0, mudancas: SEM_MUDANCAS },
  ],
  telas: [
    { pagina: "metricas", visitas: 9, cliques: 17, roladas: 6, cliquesPorVisita: 17 / 9, taxaDeRolagemAteOFim: 66.7 },
    {
      pagina: "demanda",
      visitas: 723,
      cliques: 516,
      roladas: 305,
      cliquesPorVisita: 516 / 723,
      taxaDeRolagemAteOFim: 42,
    },
    { pagina: "visualizador", visitas: 0, cliques: 0, roladas: 0, cliquesPorVisita: null, taxaDeRolagemAteOFim: null },
  ],
};

const DADOS: DadosDoUso = { projetos: ["loja", "site <x>"], interacao: INTERACAO, atual: "2026-12" };

const ESTADO: EstadoDoUso = {
  projeto: "",
  de: "2026-01",
  ate: "2026-12",
  ordem: "fluxo",
  etapasAbertas: new Set(),
  detalhes: false,
  aba: "telas",
};

const etapasNaOrdemDaPagina = (html: string): string[] =>
  [...html.matchAll(/<details class="etapa-do-fluxo" data-etapa="([a-z_]+)"/g)].map((capturas) => capturas[1] ?? "");

const linhaDaEtapa = (html: string, etapa: string): string =>
  textoVisivel(new RegExp(`data-etapa="${etapa}"[^>]*>\\s*<summary>(.*?)</summary>`, "s").exec(html)?.[1] ?? "");

const linhaDoArtefato = (html: string, tipo: string): string =>
  textoVisivel(new RegExp(`<tr data-artefato="${tipo}">(.*?)</tr>`, "s").exec(html)?.[1] ?? "");

test("o título traz o período pedido e desde quando os números contam, com os filtros de projeto e de mês", () => {
  const html = paginaDoUso(DADOS, ESTADO);
  assert.match(
    html,
    /<h1>Uso da Fabriquinha<\/h1><span class="resumo">O que você abriu, leu e decidiu · jan\/26 a dez\/26 · contado desde 12\/12\/2026<\/span>/,
  );
  assert.match(html, /<select aria-label="Projeto" data-filtro="projeto"><option value="">Todos os projetos<\/option>/);
  assert.match(html, /<option value="site &#60;x&#62;">site &#60;x&#62;<\/option>/);
  assert.match(html, /<select aria-label="De" data-filtro="de">/);
  assert.doesNotMatch(html, /data-padrao/);
  const deUmMesSo = paginaDoUso(DADOS, { ...ESTADO, de: "2026-12", projeto: "loja" });
  assert.match(deUmMesSo, /decidiu · dez\/26 · contado desde/);
  assert.match(deUmMesSo, /data-padrao/);
  assert.match(deUmMesSo, /<option value="loja" selected>loja<\/option>/);
});

test("os indicadores somam o custo, apontam as três etapas mais caras e o que o Auditor abriu delas", () => {
  const indicadores = textoVisivel(
    /<section class="indicadores-do-uso".*?<\/section>/s.exec(paginaDoUso(DADOS, ESTADO))?.[0] ?? "",
  );
  assert.equal(
    indicadores,
    "Custo do período US$ 358,19 576 execuções " +
      "As três etapas mais caras 96% do custo Implementar, Revisar demanda, Encerrar rodada " +
      "O que você abriu delas 12 de 724 2% dos artefatos que entregaram " +
      "Etapas sem nada aberto 1 de 5 das etapas que entregaram artefato",
  );
  assert.match(
    paginaDoUso(DADOS, ESTADO),
    /<div class="indicador-do-uso indicador-em-destaque"><span class="indicador-rotulo">O que você abriu delas</,
  );
});

test("sem custo nem artefato, os indicadores não inventam percentual", () => {
  const semNada: InteracaoDoAuditor = {
    ...INTERACAO,
    fluxo: [etapaDoFluxo("planejar", 0), etapaDoFluxo("implementar", 0, { execucoes: 2 })],
  };
  const html = paginaDoUso({ ...DADOS, interacao: semNada }, ESTADO);
  assert.equal(
    textoVisivel(/<section class="indicadores-do-uso".*?<\/section>/s.exec(html)?.[0] ?? ""),
    "Custo do período US$ 0,00 2 execuções " +
      "As três etapas mais caras — do custo nenhuma etapa com custo " +
      "O que você abriu delas 0 de 0 nenhum artefato entregue " +
      "Etapas sem nada aberto 0 de 0 das etapas que entregaram artefato",
  );
  assert.equal(
    linhaDaEtapa(html, "planejar"),
    "Planejar aprovação do planejamento sem execução no período · não entregou artefato sem custo nada a abrir",
  );
  assert.match(html, /<p class="sem-artefatos">Esta etapa não entrega artefato para você abrir\.<\/p>/);
  assert.match(
    html,
    /data-etapa="implementar".*?<span class="barra-de-custo"><span class="medidor-trilho"><\/span><span class="medidor-rotulo">US\$ 0,00<\/span>/s,
  );
});

test("as etapas vêm na ordem do fluxo ou da mais cara para a mais barata, com as abertas mantidas", () => {
  const naOrdemDoFluxo = paginaDoUso(DADOS, { ...ESTADO, etapasAbertas: new Set(["planejar"]) });
  assert.deepEqual(etapasNaOrdemDaPagina(naOrdemDoFluxo), [
    "entender_e_desenhar",
    "planejar",
    "implementar",
    "encerrar_rodada",
    "revisar_demanda",
    "ajustar_resultado",
  ]);
  assert.match(naOrdemDoFluxo, /<details class="etapa-do-fluxo" data-etapa="planejar" open>/);
  assert.match(naOrdemDoFluxo, /<details class="etapa-do-fluxo" data-etapa="implementar">/);
  assert.match(naOrdemDoFluxo, /aria-pressed="true" data-ordem-do-fluxo="fluxo">Na ordem do fluxo</);
  const daMaisCara = paginaDoUso(DADOS, { ...ESTADO, ordem: "custo" });
  assert.deepEqual(etapasNaOrdemDaPagina(daMaisCara), [
    "implementar",
    "revisar_demanda",
    "encerrar_rodada",
    "planejar",
    "entender_e_desenhar",
    "ajustar_resultado",
  ]);
  assert.match(daMaisCara, /aria-pressed="true" data-ordem-do-fluxo="custo">Maior custo primeiro</);
});

test("cada etapa mostra quem trabalhou, o que entregou, o custo relativo à mais cara e quanto o Auditor abriu", () => {
  const html = paginaDoUso(DADOS, ESTADO);
  assert.equal(
    linhaDaEtapa(html, "implementar"),
    "Implementar 373 execuções · entregou 1 artefato US$ 180,81 2 de 248",
  );
  assert.equal(
    linhaDaEtapa(html, "encerrar_rodada"),
    "Encerrar rodada aprovação do PR 119 execuções · entregou 4 artefatos US$ 20,00 10 de 402",
  );
  assert.equal(
    linhaDaEtapa(html, "entender_e_desenhar"),
    "Entender e desenhar aprovação da demanda 1 sessão sua · entregou 1 artefato ≥ US$ 5,00 5 de 62",
  );
  const comSessoesSemCustoDeclarado: InteracaoDoAuditor = {
    ...INTERACAO,
    fluxo: [etapaDoFluxo("entender_e_desenhar", 0, { sessoesExternas: 14, trabalhosSemCusto: 14 })],
  };
  assert.equal(
    linhaDaEtapa(paginaDoUso({ ...DADOS, interacao: comSessoesSemCustoDeclarado }, ESTADO), "entender_e_desenhar"),
    "Entender e desenhar aprovação da demanda 14 sessões suas · não entregou artefato não medido nada a abrir",
  );
  assert.equal(
    linhaDaEtapa(html, "planejar"),
    "Planejar aprovação do planejamento 1 execução · entregou 1 artefato US$ 8,00 4 de 63",
  );
  assert.equal(
    linhaDaEtapa(html, "revisar_demanda"),
    "Revisar demanda 83 execuções · entregou 1 artefato US$ 144,38 0 de 74",
  );
  assert.match(html, /data-etapa="implementar".*?<span class="medidor-preenchimento" style="width:100\.0%">/s);
  assert.match(html, /data-etapa="revisar_demanda".*?<span class="medidor-rotulo zerado">0 de 74</s);
  assert.doesNotMatch(/data-etapa="revisar_demanda".*?<\/summary>/s.exec(html)?.[0] ?? "", /gate-da-etapa/);
});

test("os artefatos da etapa vêm do mais caro de escrever ao mais barato, com a abertura, a leitura e o custo de escrita", () => {
  const html = paginaDoUso(DADOS, ESTADO);
  assert.deepEqual(
    [
      ...(/data-etapa="encerrar_rodada".*?<\/details>/s.exec(html)?.[0].matchAll(/<tr data-artefato="([a-z_]+)">/g) ??
        []),
    ].map((capturas) => capturas[1]),
    ["aula_codigo", "mensagem_pr", "pr_aberto", "pr", "video_demonstracao"],
  );
  assert.match(
    html,
    /<th>Artefato<\/th><th class="coluna-do-medidor">Você abriu<\/th><th class="coluna-do-medidor">Leu até o fim<\/th><th class="num custo-de-escrita">Custo de escrita<\/th>/,
  );
  assert.doesNotMatch(html, /Também serve a/);
  assert.match(
    html,
    /<tr data-artefato="aula_codigo">.*?<td class="coluna-do-medidor" data-rotulo="Você abriu">.*?<td class="coluna-do-medidor" data-rotulo="Leu até o fim">/s,
  );
  assert.equal(
    linhaDoArtefato(html, "aula_codigo"),
    "Aula do código escrito pelo agente 0 de 101 nada aberto ≈ US$ 2,12 106,0 mil tokens",
  );
  assert.equal(
    linhaDoArtefato(html, "mensagem_pr"),
    "Mensagem do PR escrito pelo agente 0 de 101 nada aberto ≈ US$ 1,50 147,0 mil tokens · 2 sem preço",
  );
  assert.equal(
    linhaDoArtefato(html, "video_demonstracao"),
    "Vídeo de demonstração escrito pelo agente não gerado nada aberto —",
  );
  const semPrecoNoCatalogo: InteracaoDoAuditor = {
    ...INTERACAO,
    fluxo: [
      etapaDoFluxo("planejar", 8, {
        execucoes: 1,
        artefatos: [artefato({ tipo: "plano", gerados: 2, tokensEscritos: 1_500, escritosSemPreco: 2 })],
      }),
    ],
  };
  assert.equal(
    linhaDoArtefato(paginaDoUso({ ...DADOS, interacao: semPrecoNoCatalogo }, ESTADO), "plano"),
    "Plano escrito pelo agente 0 de 2 nada aberto sem preço 1,5 mil tokens",
  );
  assert.equal(linhaDoArtefato(html, "pr_aberto"), "PR aberto gerado pela Fabriquinha 4 de 100 1 de 4 sem tokens");
  assert.equal(linhaDoArtefato(html, "pr"), "PR na hospedagem gerado pela Fabriquinha 6 de 100 não medido sem tokens");
  assert.equal(
    linhaDoArtefato(html, "criterios_aceite"),
    "Critérios de aceite escrito na sua sessão 5 de 62 4 de 5 não medido",
  );
  assert.equal(
    linhaDoArtefato(html, "plano"),
    "Plano escrito pelo agente 4 de 63 1 de 4 &lt; US$ 0,01 99,0 mil tokens",
  );
  assert.match(
    html,
    /<p class="nota-do-uso">O custo da etapa é o medido nas execuções dela\. O custo de escrita \(≈\) é estimativa/,
  );
});

const abaAberta = (aba: EstadoDoUso["aba"], interacao = INTERACAO): string =>
  paginaDoUso({ ...DADOS, interacao }, { ...ESTADO, detalhes: true, aba });

test("o resto do que foi medido fica atrás de um clique, em três abas", () => {
  const fechado = paginaDoUso(DADOS, ESTADO);
  assert.match(
    fechado,
    /<section class="detalhes-do-uso" aria-label="Tudo o que foi medido"><button type="button" class="btn alternar-detalhes" data-detalhes aria-expanded="false"><svg[^>]*>.*<\/svg>Ver tudo o que foi medido<\/button><\/section>$/,
  );
  assert.doesNotMatch(fechado, /role="tablist"/);
  const aberto = abaAberta("decisoes");
  assert.match(aberto, /data-detalhes aria-expanded="true">.*Esconder os detalhes<\/button>/);
  assert.deepEqual(
    [
      ...aberto.matchAll(
        /role="tab" id="aba-([a-z]+)" aria-controls="painel-do-que-foi-medido" aria-selected="(true|false)" data-aba="\1">([^<]+)</g,
      ),
    ].map((capturas) => [capturas[1], capturas[2], capturas[3]]),
    [
      ["telas", "false", "Telas"],
      ["decisoes", "true", "Decisões"],
      ["perguntas", "false", "Perguntas"],
    ],
  );
  assert.match(aberto, /role="tabpanel" id="painel-do-que-foi-medido" aria-labelledby="aba-decisoes">/);
});

const EXPLICACAO_DAS_TELAS =
  "Cliques por visita: cliques em botão, link, chip e aba sobre as visitas. Rolou até o fim: visitas roladas até o fim, ou em página que coube na janela. As páginas globais só aparecem em todos os projetos.";
const EXPLICACAO_DAS_PERGUNTAS =
  "Recomendada aceita: respostas na opção recomendada sobre as respostas a perguntas que vieram com recomendação.";

test("a aba Telas ordena pelas visitas e mostra cliques por visita e rolagem até o fim", () => {
  const painel = textoVisivel(/<p class="explicacao">.*<\/table>/s.exec(abaAberta("telas"))?.[0] ?? "");
  assert.equal(
    painel,
    `${EXPLICACAO_DAS_TELAS} Tela Visitas Cliques por visita Rolou até o fim ` +
      "Demanda 723 0,7 42% Métricas 9 1,9 67% Visualizador de artefatos 0 — sem visita",
  );
  assert.match(
    abaAberta("telas"),
    /<tr data-tela="demanda">.*?<td class="coluna-do-medidor" data-rotulo="Visitas">.*?style="width:100\.0%".*?<td class="num" data-rotulo="Cliques por visita">0,7<\/td>\s*<td class="coluna-do-medidor" data-rotulo="Rolou até o fim">/s,
  );
  const semVisitas = { ...INTERACAO, telas: INTERACAO.telas.filter((tela) => tela.visitas === 0) };
  assert.match(textoVisivel(abaAberta("telas", semVisitas)), /Visualizador de artefatos 0 — sem visita/);
});

test("a aba Decisões mostra de cada gate o que foi aprovado sem mudança e o que mudou", () => {
  const cartao = (gate: string) =>
    textoVisivel(new RegExp(`data-gate="${gate}">(.*?)</article>`, "s").exec(abaAberta("decisoes"))?.[1] ?? "");
  assert.equal(
    cartao("gate_planejamento"),
    "Aprovação do planejamento 88% aprovadas sem mudança 64 de 73 Decisões suas 73 Reprovação 9 Ajuste na conversa 0 Resposta fora da recomendada 0 Nota abaixo de 5 0",
  );
  assert.match(cartao("gate_demanda"), /^Aprovação da demanda 100% aprovadas sem mudança 62 de 62 /);
  assert.match(cartao("gate_pr"), /^Aprovação do PR sem decisões sem dados Decisões suas 0 /);
});

test("a aba Perguntas mostra por etapa a recomendada aceita, e sem dados onde não houve pergunta", () => {
  const painel = textoVisivel(/<p class="explicacao">.*<\/table>/s.exec(abaAberta("perguntas"))?.[0] ?? "");
  assert.equal(
    painel,
    `${EXPLICACAO_DAS_PERGUNTAS} Etapa Perguntas com recomendação Recomendada aceita Planejar 0 sem dados Implementar 3 1 de 3`,
  );
});
