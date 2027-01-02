import { CATALOGO_DO_CICLO_DE_VIDA } from "../../../../../apoio-testes/ciclo_de_vida/ciclo_de_vida_de_teste.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import type { MetricasDoMes } from "../../../system/api/contrato/metricas.ts";
import type { TipoPendencia } from "../../../../modulos/ciclo_de_vida/publico.ts";
import type { PendenciaDoInicio } from "../../../system/api/contrato/demanda.ts";
import type { CartaoDoBoard, DadosDoInicio, SessaoRodando } from "../../../system/api/contrato/inicio.ts";
import type { MotivoDeRecusaEmJson } from "../../../system/api/contrato/despacho.ts";
import {
  corDaPendencia,
  inicio,
  ROTULO_DO_TIPO_DE_PENDENCIA,
  textoDaRetomada,
  textoDoMotivoDeRecusa,
} from "./inicio.ts";
import { descreverEtapasDoSdlc } from "../../../system/api/configuracao/consulta_etapas.ts";
import { definirEtapasDoSdlc } from "../../apresentacao/etapas.ts";
import { hora } from "../../apresentacao/render.ts";

definirEtapasDoSdlc(descreverEtapasDoSdlc(CATALOGO_DO_CICLO_DE_VIDA));

const agora = Date.parse("2026-10-28T12:00:00.000Z");
const mes = {
  mes: "2026-10",
  projeto: null,
  total: {
    execucoes: 1,
    falhas: 0,
    duracaoMs: 0,
    tokens: { entrada: 0, saida: 0, cacheLeitura: 0, cacheEscrita: 0, total: 0 },
    custo: { conhecido: 0, trabalhosSemCusto: 0, trabalhosComCustoEstimado: 0 },
    textoDoCusto: "US$ 0,00",
    modelos: [],
  },
  demandas: { registradas: 0, concluidas: 0 },
  tickets: { criados: 0, concluidos: 0 },
  prs: { abertos: 0, mergeados: 0 },
} as unknown as MetricasDoMes;

const dados = (resto: Partial<DadosDoInicio> = {}): DadosDoInicio => ({
  mes,
  aguarda: [],
  rodando: [],
  quantidadeEmAndamento: 0,
  board: [],
  previsao: { calculada_em: "2026-01-01T00:00:00.000Z", demandas: [] },
  problemasPosEncerramento: [],
  ...resto,
});

const pendencia = (tipo: TipoPendencia, resto: Partial<PendenciaDoInicio> = {}): PendenciaDoInicio => ({
  tipo,
  item: "I-206",
  motivo: `motivo de ${tipo}`,
  acao_esperada: "decidir_gate",
  fase: "desenvolvimento",
  demanda: "I-206",
  projeto: "loja",
  titulo: "Busca <rápida>",
  desde: "2026-10-28T11:15:00.000Z",
  destrava: 0,
  ...resto,
});

const sessao = (resto: Partial<SessaoRodando> = {}): SessaoRodando => ({
  sessao: "s1",
  projeto: "loja",
  demanda: "I-206",
  titulo: "Busca",
  rodada: "I-206.R2",
  ticket: "I-206.T3",
  etapa: "implementar",
  modo: "autonomo",
  estado: "rodando",
  desde: "2026-10-28T11:59:30.000Z",
  inicio: "2026-10-28T11:00:00.000Z",
  resultado: "concluida",
  ...resto,
});

const cartao = (resto: Partial<CartaoDoBoard> = {}): CartaoDoBoard => ({
  coluna: "implementar",
  ref: "I-206.R2",
  demanda: "I-206",
  projeto: "loja",
  titulo: "Busca",
  outros: 0,
  bloqueios: [],
  ...resto,
});

/** O HTML de uma coluna do board, pelo nome dela. */
const coluna = (html: string, nome: string): string =>
  html.split(/<div class="coluna(?: coluna-gate)?">/).find((c) => c.includes(`coluna-cabeca">${nome} <`)) ?? "";

test("sem nada em andamento: o mês numa linha, nada aguarda, nada roda e o board recolhido com as 11 colunas vazias", () => {
  const html = inicio(dados(), agora, []);
  assert.match(html, /<h1>Para você<\/h1><p class="inicio-espera">Nada aguarda você agora\.<\/p>/);
  assert.doesNotMatch(html, /Itens que esperam você/);
  assert.match(
    html,
    /<a class="inicio-mes" href="\/metrics" title="Ver as Métricas">Outubro · US\$ 0,00 · 0 demandas concluídas<\/a>/,
  );
  assert.match(
    html,
    /Agentes trabalhando<\/h2><span class="muted">0 em andamento<\/span>[\s\S]*Nenhuma sessão rodando\./,
  );
  assert.match(
    html,
    /<details data-board>\s*<summary>.*<h2 id="titulo-board">Board<\/h2><span class="muted">0 demandas em andamento<\/span>/,
  );
  assert.deepEqual(
    [...html.matchAll(/<div class="etapa" style="grid-column: span (\d+)">(\w+)<\/div>/g)].map(
      (m) => `${String(m[2])}:${String(m[1])}`,
    ),
    ["Registrar:2", "Planejar:2", "Implementar:1", "Revisar:1", "Encerrar:5"],
  );
  assert.deepEqual(
    [
      ...html.matchAll(/<div class="coluna-cabeca">([^<]+) <span class="n">0<\/span>( <span class="tag tag-gate">)?/g),
    ].map((m) => `${String(m[1])}${m[2] ? " (gate)" : ""}`),
    [
      "Registro",
      "Aprovação da demanda (gate)",
      "Planejamento",
      "Aprovação do planejamento (gate)",
      "Desenvolvimento",
      "Revisão da rodada",
      "Encerramento da rodada",
      "Aprovação do PR (gate)",
      "Ajustes do PR",
      "Revisão da demanda",
      "Encerramento da demanda",
    ],
  );
  assert.equal(html.match(/coluna-vazia">vazia/g)?.length, 11);
  assert.equal(html.match(/class="coluna coluna-gate"/g)?.length, 3);
});

test("problemas pós-encerramento: a reaberta com o passo, a travada com o motivo escapado e com o link da demanda (CA-6, CA-7)", () => {
  const identificacao = { projeto: "loja", titulo: "Busca <rápida>" };
  const html = inicio(
    dados({
      problemasPosEncerramento: [
        { ...identificacao, demanda: "I-206", situacao: "reaberta", passo: "check_final" },
        { ...identificacao, demanda: "I-207", situacao: "travada_no_encerramento", motivo: "merge <falhou>" },
        { ...identificacao, demanda: "I-208", situacao: "travada_no_encerramento" },
      ],
    }),
    agora,
    [],
  );
  const bloco = html.split('<section class="inicio-problemas"')[1]?.split("</section>")[0] ?? "";
  assert.match(
    bloco,
    /<h2 id="titulo-problemas">Problemas pós-encerramento<\/h2><span class="muted">3 demandas<\/span>/,
  );
  const [reaberta, travada, semMotivo] = bloco.split('<a class="rodando-linha problema-linha"').slice(1);
  assert.match(
    reaberta ?? "",
    /href="\/demandas\/I-206"[\s\S]*Busca &#60;rápida&#62;<\/span>\s*<span class="problema-detalhe muted">problema no passo check final<\/span>[\s\S]*>reaberta</,
  );
  assert.match(
    travada ?? "",
    /href="\/demandas\/I-207"[\s\S]*<span class="problema-detalhe muted">merge &#60;falhou&#62;<\/span>[\s\S]*>travada no encerramento</,
  );
  assert.doesNotMatch(semMotivo ?? "", /problema-detalhe/);
  assert.match(semMotivo ?? "", />travada no encerramento</);
});

test("problemas pós-encerramento: o rótulo de cada passo do problema", () => {
  const html = inicio(
    dados({
      problemasPosEncerramento: (["check_final", "integracao", "limpeza", "manual"] as const).map((passo, i) => ({
        demanda: `I-${String(i + 1)}`,
        projeto: "loja",
        titulo: "t",
        situacao: "reaberta",
        passo,
      })),
    }),
    agora,
    [],
  );
  assert.deepEqual(
    [...html.matchAll(/problema no passo ([^<]+)</g)].map((m) => m[1]),
    ["check final", "integração", "limpeza", "registro manual"],
  );
});

test("problemas pós-encerramento: sem demanda reaberta nem travada, o bloco não aparece (CA-8)", () => {
  const html = inicio(dados(), agora, []);
  assert.doesNotMatch(html, /inicio-problemas|Problemas pós-encerramento/);
});

test("o board fica aberto quando o redesenho pede, e o mês diz uma demanda concluída no singular", () => {
  const umaConcluida = { ...mes, mes: "2026-12", demandas: { registradas: 1, concluidas: 1 } };
  const html = inicio(dados({ mes: umaConcluida }), agora, [], true);
  assert.match(html, /<details data-board open>/);
  assert.match(html, />Dezembro · US\$ 0,00 · 1 demanda concluída<\/a>/);
});

test("para você: uma linha por Pendência, na ordem que veio, com o item, o título, o contexto e o que falta fazer", () => {
  const html = inicio(
    dados({
      aguarda: [
        pendencia("gate_humano", { fase: "demanda", destrava: 2 }),
        pendencia("gate_humano", { item: "I-206.R1", rodada: "I-206.R1", fase: "planejamento" }),
        pendencia("gate_humano", { item: "I-206.R2", rodada: "I-206.R2", desde: "2026-10-28T09:30:00.000Z" }),
        pendencia("gate_humano", { fase: "encerramento" }),
        pendencia("item_bloqueado", { item: "I-206.T3", rodada: "I-206.R2", motivo: "serviço <reiniciado>" }),
        pendencia("dialogo_do_agente", { item: "I-206.T4", sessao: "s/1", motivo: "O agente pergunta: Qual ordem?" }),
        pendencia("revisao_parada", { motivo: "A revisão integral foi rejeitada", desde: "2026-10-27T11:00:00.000Z" }),
        pendencia("acao_externa", { motivo: "Integrar o PR final #9 na plataforma", fase: "encerramento" }),
        pendencia("acao_externa", {
          motivo: "Integrar o PR final na plataforma",
          fase: "encerramento",
          desde: "2026-10-28T11:59:30.000Z",
        }),
        pendencia("despacho_parado", { item: "I-206.T5", desde: "2026-10-25T11:00:00.000Z" }),
      ],
    }),
    agora,
    [],
  );
  assert.match(html, /<p class="inicio-espera">10 itens · o mais antigo espera há 3 dias<\/p>/);
  assert.match(html, /<section class="lista-de-linhas inicio-pendencias" aria-label="Itens que esperam você">/);
  const linhas = html.split('<a class="linha-da-lista pendencia').slice(1);
  const parte = (linha: string, classe: string) => new RegExp(`class="${classe}">([^<]*)<`).exec(linha)?.[1];
  assert.deepEqual(
    linhas.map((linhaDaPendencia) => parte(linhaDaPendencia, "pendencia-acao")),
    [
      "Aprovar demanda",
      "Aprovar planejamento",
      "Decidir rodada",
      "Decidir encerramento",
      "Reabrir o ticket",
      "Responder",
      "Ver a demanda",
      "Integrar PR #9",
      "Integrar o PR",
      "Executar",
    ],
  );
  assert.deepEqual(
    linhas.map((linhaDaPendencia) => parte(linhaDaPendencia, "id pendencia-item")),
    ["I-206", "I-206.R1", "I-206.R2", "I-206", "I-206.T3", "I-206.T4", "I-206", "I-206", "I-206", "I-206.T5"],
  );
  assert.deepEqual(
    linhas.map((linhaDaPendencia) => parte(linhaDaPendencia, "pendencia-contexto")),
    [
      "loja · destrava 2 · há 45 min",
      "loja · há 45 min",
      "loja · há 2 h",
      "loja · há 45 min",
      "loja · serviço &#60;reiniciado&#62; · há 45 min",
      "loja · O agente pergunta: Qual ordem? · há 45 min",
      "loja · A revisão integral foi rejeitada · há 1 dia",
      "loja · há 45 min",
      "loja · agora",
      "loja · há 3 dias",
    ],
  );
  assert.deepEqual(
    linhas.map((linhaDaPendencia) => /^ (\w+)" href="([^"]+)"/.exec(linhaDaPendencia)?.slice(1).join(" ")),
    [
      "verde /demandas/I-206",
      "verde /demandas/I-206",
      "amarela /demandas/I-206",
      "vermelha /demandas/I-206",
      "vermelha /demandas/I-206",
      "amarela /sessions/s%2F1",
      "vermelha /demandas/I-206",
      "vermelha /demandas/I-206",
      "vermelha /demandas/I-206",
      "vermelha /demandas/I-206",
    ],
  );
  assert.equal(parte(String(linhas[0]), "pendencia-titulo"), "Busca &#60;rápida&#62;");
  assert.doesNotMatch(html, /<button/);
});

test("para você: um item só, no singular, que acabou de chegar", () => {
  const html = inicio(dados({ aguarda: [pendencia("gate_humano", { desde: "2026-10-28T11:59:30.000Z" })] }), agora, []);
  assert.match(html, /<p class="inicio-espera">1 item · o mais antigo chegou agora<\/p>/);
});

test("a cor da Pendência segue a fase; erros e o encerramento da demanda ficam em vermelho", () => {
  const cor = (tipo: TipoPendencia, fase: PendenciaDoInicio["fase"]) => corDaPendencia(pendencia(tipo, { fase }));
  assert.equal(cor("gate_humano", "demanda"), "verde");
  assert.equal(cor("gate_humano", "planejamento"), "verde");
  assert.equal(cor("gate_humano", "desenvolvimento"), "amarela");
  assert.equal(cor("dialogo_do_agente", "desenvolvimento"), "amarela");
  assert.equal(cor("acao_externa", "encerramento"), "vermelha");
  for (const tipo of ["item_bloqueado", "revisao_parada", "despacho_parado"] as const) {
    for (const fase of ["demanda", "planejamento", "desenvolvimento", "encerramento"] as const) {
      assert.equal(cor(tipo, fase), "vermelha");
    }
  }
});

test("os rótulos cobrem os oito tipos de Pendência, sem repetir título", () => {
  const rotulos = Object.values(ROTULO_DO_TIPO_DE_PENDENCIA);
  assert.equal(rotulos.length, 8);
  assert.equal(new Set(rotulos.map((r) => r.titulo)).size, 8);
});

test("o texto da retomada diz o horário ou a condição", () => {
  const voltaEm = "2026-10-28T14:32:00.000Z";
  assert.equal(textoDaRetomada({ volta_em: voltaEm }), `Volta sozinho às ${hora(voltaEm)}`);
  assert.deepEqual(
    (["proximo_ciclo", "proximo_ciclo_com_outro_provedor", "conjunto_do_docker", "despacho_religado"] as const).map(
      (condicao) => textoDaRetomada({ condicao }),
    ),
    [
      "Volta sozinho no próximo ciclo",
      "Volta sozinho no próximo ciclo, com outro provedor",
      "Volta sozinho quando o conjunto do Docker for conferido",
      "Volta sozinho quando o despacho for religado",
    ],
  );
});

test("a linha de quem volta sozinho mostra quando e o motivo, sem vermelho nem Bloqueado", () => {
  const html = inicio(
    dados({
      aguarda: [
        pendencia("retomada_automatica", {
          item: "I-206.T3",
          motivo: "serviço <fora>",
          condicao: "proximo_ciclo",
        }),
      ],
    }),
    agora,
    [],
  );
  assert.match(html, /class="linha-da-lista pendencia amarela"/);
  assert.match(html, /loja · Volta sozinho no próximo ciclo · serviço &#60;fora&#62; · há 45 min</);
  assert.match(html, /class="pendencia-acao">Reabrir o ticket</);
  assert.doesNotMatch(html, /Bloqueado|vermelha/);
  for (const [fase, cor] of [
    ["demanda", "verde"],
    ["planejamento", "verde"],
    ["desenvolvimento", "amarela"],
    ["encerramento", "amarela"],
  ] as const) {
    assert.equal(corDaPendencia(pendencia("retomada_automatica", { fase })), cor);
  }
});

test("agentes trabalhando: a linha da sessão com o ticket, o título, a etapa e o que o agente faz no title", () => {
  const html = inicio(
    dados({
      rodando: [
        sessao({ fazendo: "lendo src/<a>.ts", titulo: "Busca <rápida>" }),
        sessao({ sessao: "s2", ticket: "I-206.T4", etapa: "entender_e_desenhar" }),
      ],
    }),
    agora,
    [],
  );
  assert.match(html, /Agentes trabalhando<\/h2><span class="muted">2 em andamento<\/span>/);
  assert.match(html, /<div class="agentes-grade">/);
  const [primeira, segunda] = html.split('<a class="rodando-linha"').slice(1);
  assert.match(String(primeira), /^ href="\/sessions\/s1" title="lendo src\/&#60;a&#62;\.ts">/);
  assert.match(
    String(primeira),
    /<span class="id">I-206\.T3<\/span>\s*<span class="rodando-titulo">Busca &#60;rápida&#62;<\/span>\s*<span class="rodando-etapa">implementação<\/span>/,
  );
  assert.match(String(segunda), /^ href="\/sessions\/s2">/);
  assert.match(String(segunda), /<span class="id">I-206\.T4<\/span>[\s\S]*rodando-etapa">demanda</);
});

const MOTIVOS_E_TEXTOS: [MotivoDeRecusaEmJson, string][] = [
  [{ tipo: "limite_de_paralelismo", em_uso: 4, limite: 4 }, "Limite de paralelismo cheio: 4 de 4 em uso"],
  [{ tipo: "dependencia_pendente", aguarda: ["I-1.T1", "I-2.R1"] }, "Aguarda I-1.T1, I-2.R1"],
  [{ tipo: "aguarda_merge_da_predecessora", aguarda: ["I-1", "I-3"] }, "Aguarda o merge do PR final da I-1, I-3"],
  [{ tipo: "gate_aguardando", gate: "gate_pr" }, "Aguarda a aprovação do PR"],
  [{ tipo: "ocupado", por: "I-3.T2" }, "Ocupado por I-3.T2"],
  [{ tipo: "bloqueado", motivo: "Tentativas esgotadas" }, "Bloqueado: Tentativas esgotadas"],
  [{ tipo: "aguarda_acao_externa" }, "Aguarda o merge do PR na plataforma"],
  [
    { tipo: "retomada_automatica", condicao: "despacho_religado", motivo: "serviço fora do ar" },
    "Volta sozinho quando o despacho for religado · serviço fora do ar",
  ],
  [{ tipo: "retomada_automatica", condicao: "proximo_ciclo" }, "Volta sozinho no próximo ciclo"],
  [{ tipo: "aguarda_sandbox_livre", posicao_na_fila: 1 }, "Aguarda sandbox livre: 1.º na fila"],
  [{ tipo: "gate_aguardando", gate: "gate_demanda" }, "Aguarda a aprovação da demanda"],
  [{ tipo: "gate_aguardando", gate: "gate_planejamento" }, "Aguarda a aprovação do planejamento"],
  [{ tipo: "gate_aguardando", gate: "gate_revisao_rodada" }, "Aguarda a revisão da rodada"],
  [{ tipo: "gate_aguardando", gate: "gate_revisao_demanda" }, "Aguarda a revisão da demanda"],
];

test("o texto de cada motivo de recusa", () => {
  assert.deepEqual(
    MOTIVOS_E_TEXTOS.map(([motivo]) => textoDoMotivoDeRecusa(motivo)),
    MOTIVOS_E_TEXTOS.map(([, texto]) => texto),
  );
});

test("agentes trabalhando: cada item parado mostra o ticket e o motivo, escapado, e leva à demanda", () => {
  const html = inicio(dados(), agora, [
    { item: "I-206.T5", motivo: { tipo: "limite_de_paralelismo", em_uso: 2, limite: 2 } },
    { item: "I-207.T1", motivo: { tipo: "bloqueado", motivo: "falhou <b>" } },
  ]);
  assert.match(html, /0 em andamento · 2 parados<\/span>/);
  assert.doesNotMatch(html, /Nenhuma sessão rodando/);
  const [limite, bloqueado] = html.split('<a class="rodando-linha parado"').slice(1);
  assert.match(String(limite), /^ href="\/demandas\/I-206">/);
  assert.match(
    String(limite),
    /<span class="id">I-206\.T5<\/span>\s*<span class="rodando-titulo">Limite de paralelismo cheio: 2 de 2 em uso<\/span>\s*<span class="rodando-etapa">parado<\/span>/,
  );
  assert.match(String(bloqueado), /href="\/demandas\/I-207"/);
  assert.match(String(bloqueado), /rodando-titulo">Bloqueado: falhou &#60;b&#62;<\/span>/);
});

test("agentes trabalhando: o encerrar_demanda parado pelo merge da predecessora mostra o PR final que aguarda", () => {
  const html = inicio(dados(), agora, [
    { item: "I-2.T7", motivo: { tipo: "aguarda_merge_da_predecessora", aguarda: ["I-1"] } },
  ]);
  assert.match(html, /0 em andamento · 1 parado<\/span>/);
  assert.match(html, /rodando-titulo">Aguarda o merge do PR final da I-1<\/span>/);
});

test("agentes trabalhando: o item na fila de sandbox livre, sem ticket, leva à demanda do Espaço", () => {
  const html = inicio(dados(), agora, [
    { item: "I-206.R1", motivo: { tipo: "aguarda_sandbox_livre", posicao_na_fila: 1 } },
  ]);
  assert.match(
    html,
    /<a class="rodando-linha parado" href="\/demandas\/I-206">\s*<span class="rodando-ponto" aria-hidden="true"><\/span>\s*<span class="id">I-206\.R1<\/span>/,
  );
  assert.match(html, /rodando-titulo">Aguarda sandbox livre: 1\.º na fila<\/span>/);
});

test("board: o cartão na coluna do estado, com o ticket em curso e as marcas de execução, espera e bloqueio", () => {
  const html = inicio(
    dados({
      quantidadeEmAndamento: 2,
      aguarda: [
        pendencia("item_bloqueado", { item: "I-206.T3", rodada: "I-206.R2" }),
        pendencia("gate_humano", { item: "I-206.R1", rodada: "I-206.R1" }),
        pendencia("revisao_parada", { item: "I-209", demanda: "I-209", fase: "encerramento" }),
      ],
      rodando: [sessao()],
      board: [
        cartao({
          ticket: { ref: "I-206.T3", etapa: "implementar", estado: "em_execucao", modo: "autonomo", pi_ativo: true },
          outros: 1,
        }),
        cartao({ coluna: "gate_pr", ref: "I-206.R1" }),
        cartao({
          coluna: "gate_demanda",
          ref: "I-207",
          demanda: "I-207",
          titulo: "Cache",
          ticket: { ref: "I-207.T1", etapa: "entender_e_desenhar", estado: "aberto" },
          bloqueios: ["I-206", "I-205"],
        }),
        cartao({ coluna: "revisar_demanda", ref: "I-209", demanda: "I-209" }),
      ],
    }),
    agora,
    [],
  );
  assert.match(html, /2 demandas em andamento/);
  const desenvolvimento = coluna(html, "Desenvolvimento");
  assert.match(desenvolvimento, /<span class="n">1<\/span>/);
  assert.match(desenvolvimento, /<a class="cartao rodando aguarda" href="\/demandas\/I-206">/);
  assert.match(desenvolvimento, /<span class="id">I-206\.R2<\/span><span class="tag">loja<\/span>/);
  assert.match(
    desenvolvimento,
    /<div class="cartao-ticket"><span class="mono">I-206\.T3<\/span> implementação · autônoma · sessão pi ativa \(\+1\)<\/div>/,
  );
  assert.match(
    desenvolvimento,
    /<span class="pill pill-rodando"><span>em execução · menos de 1\u00a0min<\/span><\/span><span class="pill pill-vermelha"><span>aguarda você · bloqueado<\/span>/,
  );
  const pr = coluna(html, "Aprovação do PR");
  assert.match(pr, /<a class="cartao aguarda"/);
  assert.match(pr, /<span class="pill pill-amarela"><span>aguarda você · gate<\/span>/);
  assert.doesNotMatch(pr, /cartao-ticket/);
  const gate = coluna(html, "Aprovação da demanda");
  assert.match(gate, /<a class="cartao bloqueada" href="\/demandas\/I-207">/);
  assert.match(gate, /I-207\.T1<\/span> demanda · aberto<\/div>/);
  assert.match(
    gate,
    /<span class="pill pill-neutro"><span>bloqueada por <span class="mono">I-206<\/span>, <span class="mono">I-205<\/span><\/span>/,
  );
  assert.match(
    inicio(dados({ board: [cartao({ titulo: "Corrigir I-206.R1 & I-7" })] }), agora, []),
    /cartao-titulo">Corrigir <span class="endereco">I-206\.R1<\/span> &#38; <span class="endereco">I-7<\/span><\/div>/,
  );
  const revisao = coluna(html, "Revisão da demanda");
  assert.match(revisao, /<a class="cartao aguarda" href="\/demandas\/I-209">/);
  assert.match(revisao, /<span class="pill pill-vermelha"><span>aguarda você · revisão parada<\/span>/);
  assert.equal(html.match(/coluna-vazia/g)?.length, 7);
});

test("previsão: o total, o gate e o horário de cada demanda, e «sem previsão» com o motivo", () => {
  const chegaEm = "2026-10-28T16:40:00.000Z";
  const html = inicio(
    dados({
      previsao: {
        calculada_em: "2026-10-28T11:50:00.000Z",
        total: { restante_ms: 130 * 60_000, chega_em: chegaEm },
        demandas: [
          {
            demanda: "I-1",
            projeto: "loja",
            titulo: "Busca <rápida>",
            previsao: {
              gate: "gate_planejamento",
              restante_ms: 0,
              chega_em: "2026-10-28T12:00:00.000Z",
              fim: { sem_previsao: "falta espera do gate_pr" },
            },
          },
          {
            demanda: "I-2",
            projeto: "loja",
            titulo: "Carrinho",
            previsao: {
              gate: "gate_pr",
              restante_ms: 130 * 60_000,
              inicia_em: "2026-10-28T14:00:00.000Z",
              chega_em: chegaEm,
              fim: { restante_ms: 250 * 60_000, chega_em: "2026-10-28T18:40:00.000Z" },
            },
          },
          { demanda: "I-3", projeto: "loja", titulo: "Falha", previsao: { sem_previsao: "ticket falho <exige você>" } },
        ],
      },
    }),
    agora,
    [],
  );
  assert.match(html, new RegExp(`todas nos gates em ~2 h 10 min · por volta de ${hora(chegaEm)}`));
  assert.match(
    html,
    new RegExp(`<span class="muted previsao-calculada">calculada às ${hora("2026-10-28T11:50:00.000Z")}</span>`),
  );
  assert.match(html, /gate_planejamento<\/span> ~0 min · por volta de/);
  assert.match(html, /começa em \d{2}:\d{2} · <span class="tag tag-gate">gate_pr<\/span> ~2 h 10 min · por volta de/);
  assert.match(html, /encerra ~4 h 10 min · por volta de/);
  assert.match(html, /encerra <strong>sem previsão<\/strong> <span class="muted">falta espera do gate_pr<\/span>/);
  assert.match(html, /<strong>sem previsão<\/strong> <span class="muted">ticket falho &#60;exige você&#62;<\/span>/);
  assert.match(html, /Busca &#60;rápida&#62;/);
  assert.match(html, /href="[^"]*I-2"/);
});

test("previsão: sem demanda prevista, o Início diz que não há trabalho até os gates", () => {
  const html = inicio(dados(), agora, []);
  assert.match(html, /nenhum trabalho em andamento até os gates/);
  assert.match(html, /previsao-calculada">calculada às \d{2}:\d{2}</);
  assert.doesNotMatch(html, /todas nos gates em/);
});
