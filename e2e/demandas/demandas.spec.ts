/**
 * Demandas (T-1289): o quadro do projeto e a página da demanda, com os gates, os tickets, a sessão de ajustes, o
 * cancelamento e o arquivamento; prints a 1440 e 375 px (o último sem rolagem horizontal). O board do Início, que tomou
 * o lugar da lista das demandas, fica em inicio.spec.ts.
 */
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { projeto, expect, test } from "../apoio.ts";
import { aparenciaDe, corDoToken, PENDENCIAS_ESPERADAS, semearPendencias, TOKEN_DA_COR } from "../pendencias-apoio.ts";
import {
  semearDemandaAguardandoMerge,
  semearDemandaConcluida,
  semearDependenciaEntreDemandas,
  semearDemandas,
  semearDemandasDaPrevisao,
  semearGateDaDemanda,
  semearHistoricoDaPrevisao,
  semearPaginaDaDemanda,
  semearPlanejamento,
  semearPlanejamentoComPi,
  semearPrDaRodada,
  registrarCorrecaoDaSessao,
  semearTemposDaDemanda,
  semearTicketAberto,
} from "../demandas-apoio.ts";
import { execucoesAbertas } from "../../apoio-testes/sessoes_de_teste.ts";

test("o quadro do projeto mostra só as demandas dele", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/projects/outro/demandas`);
  await expect(pagina.locator(".dm-cartao")).toHaveCount(0);
  await pagina.goto(`${fabriquinha.base}/projects/loja/demandas`);
  await expect(pagina.locator(".dm-cartao")).toHaveCount(3);
});

test("a página da demanda mostra rodadas, tickets, decisões, evidências e o encerramento, só em leitura", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearPaginaDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-210`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Demanda I-210");

  const r1 = pagina.locator("#I-210\\.R1");
  await expect(r1).toContainText("Aprovação do PR");
  await expect(r1).toHaveAttribute("open");
  await expect(r1).toContainText("nota 4");
  await expect(r1.getByRole("link", { name: "PR #7 ↗", exact: true })).toHaveAttribute(
    "href",
    "https://exemplo.com/pr/7",
  );
  await expect(r1.locator("li", { hasText: "I-210.T1" })).toContainText("Concluído");
  await expect(r1.locator("li", { hasText: "I-210.T2" })).toContainText("falta teste do caminho de erro");
  const r2 = pagina.locator("#I-210\\.R2");
  await expect(r2).toContainText("Sessão de ajustes");
  await expect(r2.locator("li", { hasText: "I-210.T5" })).toContainText("Falhou");
  await expect(r2).toContainText("o teste de erro não passou");
  await expect(pagina.locator("#depois-das-rodadas")).toContainText("I-210.T6");
  await expect(pagina.locator("#depois-das-rodadas")).not.toContainText("I-210.T1");
  await expect(pagina.locator("main")).not.toContainText(/\bT-\d+\b/);

  const dependencias = pagina.locator(".dm-fatos .dm-dependencia");
  await expect(dependencias).toContainText("execução");
  await expect(dependencias.getByRole("link", { name: "I-211" })).toHaveAttribute("href", "/demandas/I-211");

  const encerramento = pagina.getByRole("region", { name: "Encerramento final" });
  await expect(encerramento).toContainText("Integração concluída");
  await expect(encerramento).toContainText("Limpeza falhou");
  await expect(encerramento).not.toContainText(/nada foi integrado/i);

  await expect(pagina.locator("main button:not(.dm-chip, [data-expandir])")).toHaveCount(7);

  await pagina.setViewportSize({ width: 1440, height: 400 });
  const falho = pagina.locator("#I-210\\.T5");
  await falho.evaluate((no) => {
    no.dataset.marca = "antes do clique";
  });
  await pagina
    .getByRole("region", { name: "Aguarda você" })
    .getByRole("link", { name: /Reabrir o ticket I-210\.T5/ })
    .click();
  await expect(falho).toBeInViewport();
  await expect(falho).toHaveAttribute("data-marca", "antes do clique");

  await r1
    .locator("li", { hasText: "I-210.T3" })
    .getByRole("button", { name: /PR aberto/ })
    .click();
  await expect(pagina.locator("dialog[open] [data-caixa-titulo]")).toHaveText("PR aberto");
  await expect(pagina.locator("dialog[open] .caixa-origem")).toHaveText(/^Da rodada R1 · I-210\.T3 · /);
  await expect(pagina.locator("dialog[open] .dm-dados")).toContainText("https://exemplo.com/pr/7");
  await pagina.keyboard.press("Escape");

  await r1.locator("li", { hasText: "I-210.T3" }).getByRole("link", { name: "print.png" }).click();
  await expect(pagina.locator("dialog[open] img")).toBeVisible();
  await pagina.keyboard.press("Escape");

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await info.attach(`demanda-${String(largura)}`, {
      body: await pagina.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  }
});

test("a página da demanda mostra o tempo de cada ticket, da rodada e por etapa, tirado das tentativas", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearTemposDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-224`);
  const rodada = pagina.locator("#I-224\\.R1");
  await expect(rodada).toHaveAttribute("open");
  await expect(rodada.locator(".dm-rodada-tempo")).toHaveText(/^desde \d{2}:\d{2} · /);
  await expect(rodada.locator("#I-224\\.T2 .dm-no-tempo")).toHaveText(/^\d{2}:\d{2} → \d{2}:\d{2} · 1 h 6 min$/);
  await expect(rodada.locator("#I-224\\.T3 .dm-no-tempo")).toHaveText(/^desde \d{2}:\d{2} · /);
  await expect(rodada.locator("#I-224\\.T4 .dm-no-tempo")).toHaveCount(0);
  const tempoPorEtapa = pagina.getByRole("region", { name: "Tempo por etapa" });
  await expect(tempoPorEtapa).toContainText("Planejamento 5 min");
  await expect(tempoPorEtapa).toContainText("Implementação 1 h 6 min");
  await expect(tempoPorEtapa).toContainText("Encerramento da rodada 8 min");

  await pagina.setViewportSize({ width: 1440, height: 900 });
  await pagina.addStyleTag({ content: ".dm-tempo-por-etapa { font-size: 18px; }" });
  const palavrasEmDuasLinhas = await tempoPorEtapa.locator(".dm-etapa-do-tempo").evaluateAll((rotulos) =>
    rotulos.flatMap((rotulo) => {
      const texto = rotulo.firstChild as Text;
      return [...texto.data.matchAll(/\S+/g)]
        .filter((palavra) => {
          const intervalo = document.createRange();
          intervalo.setStart(texto, palavra.index);
          intervalo.setEnd(texto, palavra.index + palavra[0].length);
          return intervalo.getClientRects().length > 1;
        })
        .map((palavra) => palavra[0]);
    }),
  );
  expect(palavrasEmDuasLinhas).toEqual([]);
  const duracoesForaDoItem = await tempoPorEtapa
    .locator(".dm-duracao-da-etapa")
    .evaluateAll(
      (duracoes) =>
        duracoes.filter(
          (duracaoDaEtapa) =>
            duracaoDaEtapa.getBoundingClientRect().right >
            (duracaoDaEtapa.parentElement?.getBoundingClientRect().right ?? 0) + 1,
        ).length,
    );
  expect(duracoesForaDoItem).toBe(0);
  await info.attach("tempo-por-etapa-1440", {
    body: await tempoPorEtapa.screenshot(),
    contentType: "image/png",
  });
});

test("CA-31: a demanda que não existe mostra o aviso e o link ao Início", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-999`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Demanda não encontrada");
  await pagina.getByRole("link", { name: "Ir para o Início" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/home`);
});

const estado = (pagina: import("@playwright/test").Page) => pagina.locator(".dm-cabeca .pill");

test("CA-14 a CA-16: o gate da demanda aprova, recusa sem motivo não envia e recusa com motivo", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearGateDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-214`);
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await expect(pagina.locator("#gate h2")).toHaveText("Aprovação da demanda");
  await info.attach("gate-1440", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });
  await pagina.setViewportSize({ width: 375, height: 900 });
  await expect(pagina.getByRole("button", { name: "Aprovar" })).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Reprovar" })).toBeVisible();
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("gate-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

  await pagina.getByRole("button", { name: "Reprovar" }).click();
  await expect(pagina.locator("#motivo-decisao-erro")).toHaveText("O motivo é obrigatório para reprovar.");
  await expect(estado(pagina)).toHaveText("Aprovação da demanda");

  await pagina.getByLabel(/Motivo/).fill("escopo incompleto");
  await pagina.getByRole("button", { name: "Reprovar" }).click();
  await expect(pagina.getByRole("button", { name: "Reprovar" })).toHaveCount(0);
  await expect(estado(pagina)).not.toHaveText("Aprovação da demanda");
});

test("o gate da demanda mostra a descrição e o resumo do desenho; os indicadores abrem o comportamento, os critérios, o impacto e o desenho na caixa", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearGateDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-214`);
  await expect(pagina.locator(".dm-sobre strong", { hasText: "perde" })).toBeVisible();
  const gate = pagina.locator("#gate");
  await expect(gate).toContainText("Guardar o cupom na sessao");
  const caixa = pagina.locator("dialog[open]");
  const abrirIndicador = async (nome: string) => {
    await gate.locator(".dm-indicador", { hasText: nome }).click();
    await expect(caixa).toBeVisible();
  };
  await abrirIndicador("Comportamento");
  await expect(caixa.locator(".dm-dados")).toContainText("Hoje o cupom some no F5.");
  await pagina.keyboard.press("Escape");
  await abrirIndicador("Critérios");
  await expect(caixa.locator(".dm-dados")).toContainText("um cupom aplicado");
  await expect(caixa.locator(".dm-dados")).toContainText("o cliente recarrega");
  await expect(caixa.locator(".dm-dados")).toContainText("o cupom continua");
  await pagina.keyboard.press("Escape");
  await expect(gate.locator(".dm-indicador", { hasText: "Impacto" })).toContainText("médio");
  await abrirIndicador("Impacto");
  await expect(caixa.locator(".dm-dados")).toContainText("carrinho");
  await pagina.keyboard.press("Escape");

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await info.attach(`gate-conteudo-${String(largura)}`, {
      body: await pagina.screenshot({ fullPage: true }),
      contentType: "image/png",
    });
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await expect(gate.locator(".dm-indicador", { hasText: "Desenho" })).toContainText("1 arquivo");
  await abrirIndicador("Desenho");
  await expect(caixa.locator("[data-caixa-titulo]")).toHaveText("Desenho da solução");
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Desenho do cupom" })).toBeVisible();
  await info.attach("gate-desenho-caixa", { body: await pagina.screenshot(), contentType: "image/png" });
  await caixa.getByRole("button", { name: "Dados" }).click();
  await expect(caixa.getByRole("button", { name: "Dados" })).toHaveAttribute("aria-pressed", "true");
  await expect(caixa.getByRole("row", { name: /src\/carrinho\.ts/ })).toContainText("ler o cupom da sessão");
  await expect(caixa.locator(".dm-dados")).toContainText("cupons expirados");
  await caixa.getByRole("button", { name: "Documento" }).click();
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Desenho do cupom" })).toBeVisible();
});

function registrarDecisoesDoPlano(raiz: string, demanda: string, decisoes: object[]): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco
    .prepare(
      "UPDATE evidencia_demanda SET dados = json_set(dados, '$.decisoes', json(?)) WHERE demanda_id = ? AND tipo = 'plano'",
    )
    .run(JSON.stringify(decisoes), demanda);
  banco.close();
}

test("CA-5: o gate do planejamento lista as Decisões do plano, com o motivo e as alternativas, e diz quando não há", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanejamento(fabriquinha.raiz);
  registrarDecisoesDoPlano(fabriquinha.raiz, "I-212", [
    {
      decisao: "Juntar as rodadas de teste e de tela",
      motivo: "As duas mexem no mesmo módulo",
      alternativas_descartadas: ["Uma rodada por arquivo", "Rodada única"],
    },
    { decisao: "E2E só na última rodada", motivo: "Depende da tela pronta", alternativas_descartadas: [] },
  ]);
  registrarDecisoesDoPlano(fabriquinha.raiz, "I-213", []);

  await pagina.goto(`${fabriquinha.base}/demandas/I-212`);
  const gate = pagina.locator("#gate");
  await expect(gate).toContainText("Aprovação do planejamento");
  const decisoes = gate.locator("div", { has: pagina.locator(".titulo-bloco", { hasText: "Decisões do plano" }) });
  await expect(decisoes.locator("li")).toHaveCount(2);
  const primeira = decisoes.locator("li").first();
  await expect(primeira).toContainText("Juntar as rodadas de teste e de tela");
  await expect(primeira).toContainText("As duas mexem no mesmo módulo");
  await expect(primeira).toContainText("Alternativas descartadas: Uma rodada por arquivo; Rodada única");
  const segunda = decisoes.locator("li").last();
  await expect(segunda).toContainText("E2E só na última rodada");
  await expect(segunda).toContainText("Depende da tela pronta");
  await expect(segunda).not.toContainText("Alternativas descartadas");
  await expect(gate).not.toContainText("O plano não registrou decisões.");

  await pagina.goto(`${fabriquinha.base}/demandas/I-213`);
  await expect(pagina.locator("#gate")).toContainText("Decisões do plano");
  await expect(pagina.locator("#gate")).toContainText("O plano não registrou decisões.");
  await expect(pagina.locator("#gate li", { hasText: "Alternativas descartadas" })).toHaveCount(0);
});

test("CA-6 a CA-8: o gate do planejamento aprova e reprova, e a reprovação pede o motivo", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanejamento(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-212`);
  await pagina.getByRole("button", { name: "Reprovar planejamento" }).click();
  await expect(pagina.locator("#motivo-planejamento-decisao-erro")).toHaveText("O motivo é obrigatório para reprovar.");
  await expect(estado(pagina)).toHaveText("Aprovação do planejamento");
  await pagina.getByLabel(/Motivo/).fill("junte as rodadas 1 e 2");
  await pagina.getByRole("button", { name: "Reprovar planejamento" }).click();
  await expect(pagina.getByRole("button", { name: "Reprovar planejamento" })).toHaveCount(0);
  await expect(estado(pagina)).not.toHaveText("Aprovação do planejamento");

  await pagina.goto(`${fabriquinha.base}/demandas/I-213`);
  await pagina.getByRole("button", { name: "Aprovar planejamento" }).click();
  await expect(pagina.getByRole("button", { name: "Aprovar planejamento" })).toHaveCount(0);
  await expect(estado(pagina)).toHaveText("Execução");
  await expect(pagina.locator("#I-213\\.R1")).toBeVisible();
});

test("CA-30: a página desatualizada mostra a orientação do servidor e o estado atual", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearGateDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-214`);
  await expect(pagina.getByRole("button", { name: "Aprovar" })).toBeVisible();
  await pagina.evaluate(() =>
    fetch("/api/demandas/I-214/decisao", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ resultado: "aprovado" }),
    }),
  );
  await pagina.getByRole("button", { name: "Aprovar" }).click();
  await expect(pagina.locator("[data-aviso]")).not.toBeEmpty();
  await expect(pagina.locator("[data-aviso]")).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Aprovar" })).toHaveCount(0);
  await expect(estado(pagina)).not.toHaveText("Aprovação da demanda");
});

test("CA-14: Aprovar a demanda mostra o estado devolvido e os botões somem", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearGateDaDemanda(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-214`);
  await pagina.getByRole("button", { name: "Aprovar" }).click();
  await expect(pagina.getByRole("button", { name: "Aprovar" })).toHaveCount(0);
  await expect(estado(pagina)).not.toHaveText("Aprovação da demanda");
});

test("CA-20 e CA-21: aprovar o PR pede a nota e, com a nota, mostra-a na rodada", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearPrDaRodada(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await expect(pagina.locator(".dm-painel-decisao")).toHaveCount(1);
  await expect(pagina.locator("#pr-I-215\\.R1 .dm-painel-origem")).toContainText("I-215.R1");
  await info.attach("gate-pr-1440", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });
  await pagina.setViewportSize({ width: 375, height: 900 });
  await expect(pagina.getByRole("button", { name: "Aprovar PR" })).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Pedir ajustes" })).toBeVisible();
  await expect(pagina.locator("#pr-I-215\\.R1").getByLabel(/Motivo/)).toBeVisible();
  await expect(pagina.locator("#pr-I-215\\.R1").getByLabel(/Nota/)).toBeVisible();
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("gate-pr-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

  await pagina.getByRole("button", { name: "Aprovar PR" }).click();
  await expect(pagina.locator("#nota-I-215\\.R1-erro")).toHaveText("Escolha a nota de 1 a 5.");
  await expect(pagina.getByRole("button", { name: "Aprovar PR" })).toBeVisible();

  await pagina.getByLabel(/Nota/).selectOption("4");
  await pagina.getByRole("button", { name: "Aprovar PR" }).click();
  await expect(pagina.getByRole("button", { name: "Aprovar PR" })).toHaveCount(0);
  await expect(pagina.locator("#I-215\\.R1")).toContainText("nota 4");
});

test("CA-22 e CA-23: reprovar o PR pede o motivo e, com ele, abre a sessão de ajustes", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPrDaRodada(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
  await pagina.getByRole("button", { name: "Pedir ajustes" }).click();
  await expect(pagina.locator("#motivo-I-215\\.R1-erro")).toHaveText("O motivo é obrigatório para reprovar.");
  await expect(pagina.getByRole("button", { name: "Pedir ajustes" })).toBeVisible();

  await pagina.getByLabel(/Motivo/).fill("falta teste");
  await pagina.getByRole("button", { name: "Pedir ajustes" }).click();
  await expect(pagina.locator("#ajustes-I-215\\.R1").getByRole("link", { name: "Abrir a sessão →" })).toHaveAttribute(
    "href",
    /^\/sessions\//,
  );
  await expect(pagina.getByRole("button", { name: "Pedir ajustes" })).toHaveCount(0);
});

test("CA-24 e CA-25: reabrir o ticket em falha pede a instrução e, com ela, tira o ticket da falha", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-207`);
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await expect(pagina.locator(".dm-acao-titulo", { hasText: "Reabrir I-207.T1" })).toBeVisible();
  await info.attach("reabrir-1440", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });
  await pagina.setViewportSize({ width: 375, height: 900 });
  await expect(pagina.getByRole("button", { name: "Reabrir" })).toBeVisible();
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("reabrir-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

  await pagina.getByRole("button", { name: "Reabrir" }).click();
  await expect(pagina.locator("[id='instrucao-I-207.T1-erro']")).toHaveText("A instrução é obrigatória para reabrir.");
  await expect(pagina.getByText("Falhou", { exact: true })).toBeVisible();

  await pagina.getByLabel(/Instrução/).fill("refazer o teste do caminho de erro");
  await pagina.getByRole("button", { name: "Reabrir" }).click();
  await expect(pagina.getByRole("button", { name: "Reabrir" })).toHaveCount(0);
  await expect(pagina.getByText("Falhou", { exact: true })).toHaveCount(0);
  await expect(pagina.getByText("refazer o teste do caminho de erro")).toBeVisible();
});

const roteiroDoPiParado: PassoPi[] = [{ termina: "trava" }];

test.describe("CA-26", () => {
  test.use({ roteiroDoPi: roteiroDoPiParado });
  test("CA-26: Executar agora põe o ticket em execução na página e no Rodando do Início", async ({
    pagina,
    fabriquinha,
  }, info) => {
    projeto(fabriquinha.raiz);
    semearTicketAberto(fabriquinha.raiz);
    await pagina.goto(`${fabriquinha.base}/demandas/I-216`);
    await pagina.setViewportSize({ width: 375, height: 900 });
    await expect(pagina.getByRole("button", { name: "Executar agora" })).toHaveCount(1);
    await expect(pagina.locator(".dm-ticket", { hasText: "I-216.T2" }).getByRole("button")).toHaveCount(0);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await info.attach("executar-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

    await pagina.getByRole("button", { name: "Executar agora" }).click();
    await expect(pagina.locator(".dm-ticket", { hasText: "I-216.T1" })).toContainText(
      /Sessão pi ativa|Em execução \(sistema\)/,
    );
    await expect(pagina.getByRole("button", { name: "Executar agora" })).toHaveCount(0);
    await expect
      .poll(
        async () => {
          const { rodando } = (await (await pagina.request.get(`${fabriquinha.base}/api/inicio`)).json()) as {
            rodando: { ticket: string }[];
          };
          return rodando.map(({ ticket }) => ticket);
        },
        { timeout: 15_000 },
      )
      .toContain("I-216.T1");
    await pagina
      .getByRole("navigation", { name: "Páginas" })
      .getByRole("link", { name: /^Para você/ })
      .click();
    await expect(pagina.locator(".rodando-linha")).toContainText("I-216.T1");
  });

  test("Executar agora na página desatualizada mostra a orientação do servidor e recarrega o status atual", async ({
    pagina,
    fabriquinha,
  }) => {
    projeto(fabriquinha.raiz);
    semearTicketAberto(fabriquinha.raiz);
    await pagina.goto(`${fabriquinha.base}/demandas/I-216`);
    await expect(pagina.getByRole("button", { name: "Executar agora" })).toBeVisible();
    await pagina.evaluate(() => fetch("/api/demandas/tickets/I-216.T1/executar", { method: "POST" }));
    await pagina.getByRole("button", { name: "Executar agora" }).click();
    await expect(pagina.locator("[data-aviso]")).not.toBeEmpty();
    await expect(pagina.locator(".dm-ticket", { hasText: "I-216.T1" })).toContainText(
      /Sessão pi ativa|Em execução \(sistema\)/,
    );
    await expect(pagina.getByRole("button", { name: "Executar agora" })).toHaveCount(0);
  });
});

test.describe("I-281 CA-3", () => {
  test.use({ roteiroDoPi: roteiroDoPiParado });
  test("Executar agora com o limite de paralelismo ocupado mostra o motivo da recusa e não cria execução", async ({
    pagina,
    fabriquinha,
  }) => {
    projeto(fabriquinha.raiz, "UPDATE configuracao SET limite_paralelismo = 1");
    semearTicketAberto(fabriquinha.raiz);
    semearPlanejamentoComPi(fabriquinha.raiz, "Exportar pedidos em CSV");
    await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
    await pagina.getByRole("button", { name: "Executar agora" }).click();
    await expect(pagina.locator(".dm-ticket", { hasText: "I-230.T1" })).toContainText(
      /Sessão pi ativa|Em execução \(sistema\)/,
    );

    await pagina.goto(`${fabriquinha.base}/demandas/I-216`);
    const [resposta] = await Promise.all([
      pagina.waitForResponse((r) => r.url().endsWith("/api/demandas/tickets/I-216.T1/executar")),
      pagina.getByRole("button", { name: "Executar agora" }).click(),
    ]);
    expect(await resposta.json()).toEqual({ tipo: "limite_de_paralelismo", em_uso: 1, limite: 1 });
    await expect(pagina.locator("[data-aviso]")).toHaveText("Limite de paralelismo cheio: 1 de 1 em uso");
    await expect(pagina.getByRole("button", { name: "Executar agora" })).toHaveCount(1);
    const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
    expect(
      execucoesAbertas(banco).map((aberta) =>
        "demanda_id" in aberta ? `${aberta.demanda_id}.T${String(aberta.ticket_id)}` : "conversa",
      ),
    ).toEqual(["I-230.T1"]);
    banco.close();
  });
});

test.describe("CA-14: conversar e concluir a sessão de ajustes", () => {
  test("a pergunta do agente chega ao Auditor no chat da sessão; sem correção a sessão continua; com ela, a rodada sai da sessão", async ({
    pagina,
    fabriquinha,
  }, info) => {
    projeto(fabriquinha.raiz);
    semearPrDaRodada(fabriquinha.raiz);
    await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
    await pagina.getByLabel(/Motivo/).fill("pergunte perguntar");
    await pagina.getByRole("button", { name: "Pedir ajustes" }).click();
    const secao = pagina.locator("#ajustes-I-215\\.R1");
    await expect(
      pagina.locator(".dm-ticket", { hasText: "Sessão em aberto" }).getByRole("link", { name: "chat →" }),
    ).toBeVisible();

    await secao.getByRole("link", { name: "Abrir a sessão →" }).click();
    const dialogo = pagina.locator("form.dialogo-ext");
    await expect(pagina.locator("[data-conversa] .pergunta-do-agente").last()).toHaveText(
      "Qual ordem os cupons devem ter?",
    );
    await expect(dialogo.getByRole("button", { name: "Validade mais próxima" })).toBeVisible();
    const chat = pagina.url();

    await pagina.goto(`${fabriquinha.base}/home`);
    await expect(pagina.locator("main")).toContainText("O agente pergunta: Qual ordem os cupons devem ter?");
    await pagina.goto(chat);
    await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
    const conversa = pagina.locator("[data-conversa]");
    await expect(conversa.locator(".msg.agente").last()).toHaveText(
      'Resposta do diálogo: {"value":"Validade mais próxima"}',
    );
    await expect(pagina.locator(".topo-da-sessao .pill")).toHaveText("aguarda você · conversa");
    await pagina.getByRole("textbox", { name: "Mensagem" }).fill("eco: ajustei o teste de login");
    await pagina.getByRole("button", { name: "Enviar" }).click();
    await expect(conversa.locator(".msg.agente").last()).toHaveText("ajustei o teste de login");

    await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
    await secao.getByRole("button", { name: "Concluir a sessão" }).click();
    await expect(pagina.locator("[data-aviso]")).not.toBeEmpty();
    await expect(pagina.locator("#I-215\\.R1")).toContainText("Sessão de ajustes");

    registrarCorrecaoDaSessao(fabriquinha.raiz, "I-215", 1);
    await secao.getByRole("button", { name: "Concluir a sessão" }).click();
    await expect(pagina.locator("#I-215\\.R1")).not.toContainText("Sessão de ajustes");
    for (const largura of [1440, 375]) {
      await pagina.setViewportSize({ width: largura, height: 900 });
      expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await info.attach(`concluir-${String(largura)}`, {
        body: await pagina.screenshot({ fullPage: true }),
        contentType: "image/png",
      });
    }
  });
});

test("CA-27 e CA-28: cancelar pede a confirmação com a dependente e, confirmado, as duas saem do Início", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-206`);
  await pagina.setViewportSize({ width: 375, height: 900 });
  await pagina.getByRole("button", { name: "Cancelar a demanda" }).click();
  const confirmacao = pagina.locator("[data-confirmar-cancelar]");
  await expect(confirmacao).toContainText("I-207");
  await expect(pagina.getByRole("button", { name: "Confirmar o cancelamento" })).toBeVisible();
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("cancelar-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

  await pagina.getByRole("button", { name: "Voltar" }).click();
  await expect(confirmacao).toBeHidden();
  await pagina.getByRole("button", { name: "Cancelar a demanda" }).click();

  await pagina.getByRole("button", { name: "Confirmar o cancelamento" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/home`);
  await expect(pagina.getByText("1 demanda em andamento")).toBeVisible();
  await expect(pagina.locator('.board-etapas .id:text-matches("^I-20[67]")')).toHaveCount(0);
});

test("CA-29: arquivar a demanda concluída a tira das demandas e leva ao Início", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  const demandas = async () =>
    (
      (await (await pagina.request.get(`${fabriquinha.base}/api/demandas`)).json()) as { demandas: { id: string }[] }
    ).demandas.map((d) => d.id);
  expect(await demandas()).toEqual(["I-217"]);
  await pagina.goto(`${fabriquinha.base}/demandas/I-217`);
  await expect(pagina.getByRole("button", { name: "Cancelar a demanda" })).toHaveCount(0);
  await pagina.getByRole("button", { name: "Arquivar" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/home`);
  expect(await demandas()).toEqual([]);
});

test("a integração final espera o merge humano: o passo leva ao PR e o quadro avisa", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearDemandaAguardandoMerge(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/projects/loja/demandas`);
  await expect(pagina.locator(".dm-cartao.aguarda")).toContainText("aguarda você · ação externa · I-218");

  await pagina.goto(`${fabriquinha.base}/demandas/I-218`);
  await pagina.setViewportSize({ width: 1440, height: 900 });
  const integracao = pagina
    .getByRole("region", { name: "Encerramento final" })
    .locator("li", { hasText: "Integração" });
  await expect(integracao).toContainText("Aguardando você");
  await expect(integracao.getByRole("link", { name: /aprove e integre o PR final na plataforma/ })).toHaveAttribute(
    "href",
    "https://exemplo.com/pr/12",
  );
  await expect(integracao.getByRole("button", { name: "Atualizar" })).toHaveCount(1);
  const aguarda = pagina.getByRole("region", { name: "Aguarda você" });
  await expect(
    aguarda.getByRole("link", { name: /Integrar o PR I-218: Integrar o PR final #12 na plataforma/ }),
  ).toHaveAttribute("href", "#titulo-encerramento");
  await expect(aguarda).not.toContainText("Executar");
  await info.attach("merge-humano-1440", {
    body: await pagina.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
  await pagina.setViewportSize({ width: 375, height: 900 });
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("merge-humano-375", {
    body: await pagina.screenshot({ fullPage: true }),
    contentType: "image/png",
  });
});

test("CA-10: Atualizar o PR final sem a hospedagem mostra o erro e a demanda segue aguardando o merge", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaAguardandoMerge(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-218`);
  const encerramento = pagina.getByRole("region", { name: "Encerramento final" });
  await encerramento.getByRole("button", { name: "Atualizar" }).click();
  await expect(pagina.locator("[data-aviso]")).not.toBeEmpty();
  await expect(encerramento.locator("li", { hasText: "Integração" })).toContainText("Aguardando você");
  await expect(encerramento.getByRole("button", { name: "Atualizar" })).toHaveCount(1);
  await expect(pagina.locator(".dm-ticket", { hasText: "Resolução de conflito" })).toHaveCount(0);
});

test("com a base recém-atualizada, a Verificação volta a pendente até os checks do PR final passarem", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaAguardandoMerge(fabriquinha.raiz, false);
  await pagina.goto(`${fabriquinha.base}/demandas/I-218`);
  const encerramento = pagina.getByRole("region", { name: "Encerramento final" });
  await expect(encerramento.locator("li", { hasText: "Verificação" })).toContainText("Pendente");
  await expect(encerramento.getByRole("button", { name: "Atualizar" })).toHaveCount(0);
});

test("o quadro mostra as oito Pendências, cada uma na cor da fase ou do erro, a rodada em ajustes e a dependência", async ({
  pagina,
  fabriquinha,
}) => {
  semearPendencias(fabriquinha.raiz);
  semearDependenciaEntreDemandas(fabriquinha.raiz, "I-302", "I-301");
  await pagina.goto(`${fabriquinha.base}/projects/loja/demandas`);
  const marcas = {
    gate_humano: "gate",
    item_bloqueado: "bloqueado",
    retomada_automatica: "volta sozinho",
    dialogo_do_agente: "diálogo",
    revisao_parada: "revisão parada",
    acao_externa: "ação externa",
    resposta_a_comentario: "comentário do PR",
    despacho_parado: "despacho parado",
  };
  const pendencias = pagina.locator(".dm-cartao .pill", { hasText: "aguarda você" });
  await expect(pendencias).toHaveCount(PENDENCIAS_ESPERADAS.length);
  for (const { item, tipo } of PENDENCIAS_ESPERADAS) {
    const marca = pendencias.filter({ hasText: `aguarda você · ${marcas[tipo]} · ${item}` });
    await expect(marca).toHaveCount(1);
    const esperada = await corDoToken(pagina, TOKEN_DA_COR[aparenciaDe(item).cor]);
    expect(await marca.evaluate((no) => getComputedStyle(no).color), `a cor da marca de ${item}`).toBe(esperada);
  }
  await expect(pagina.locator(".dm-cartao", { hasText: "I-303" }).locator(".dm-rodadas")).toContainText(
    "Sessão de ajustes",
  );
  const bloqueada = pagina.locator(".dm-cartao", { hasText: "Demanda I-302" });
  await expect(bloqueada).toContainText("bloqueada por I-301");
  await expect(pagina.locator(".dm-cartao .pill", { hasText: "bloqueada por" })).toHaveCount(1);
});

test.describe("a previsão até o próximo gate na página da demanda", () => {
  test.beforeEach(({ fabriquinha }) => {
    projeto(fabriquinha.raiz);
    semearHistoricoDaPrevisao(fabriquinha.raiz, {
      planejar: 30,
      implementar: 20,
      revisar_rodada: 10,
      encerrar_rodada: 5,
    });
    semearDemandasDaPrevisao(fabriquinha.raiz);
  });

  test("CA-2: a demanda em planejar com o ticket em execução mostra o gate do planejamento", async ({
    page,
    fabriquinha,
  }) => {
    await page.goto(fabriquinha.link);
    await page.goto(`${fabriquinha.base}/demandas/I-240`);
    await expect(page.locator(".dm-previsao")).toHaveText(
      /^Próximo gate: gate_planejamento em ~(29|30) min · por volta de \d{2}:\d{2}$/,
    );
  });

  test("CA-3: a demanda com duas rodadas em andamento mostra o primeiro gate do PR a ser alcançado", async ({
    page,
    fabriquinha,
  }) => {
    await page.goto(fabriquinha.link);
    await page.goto(`${fabriquinha.base}/demandas/I-241`);
    await expect(page.locator(".dm-previsao")).toHaveText(
      /^Próximo gate: gate_pr em ~(18|19|20) min · por volta de \d{2}:\d{2}$/,
    );
  });

  test("CA-8: a demanda com ticket falho que espera o Auditor aparece sem previsão", async ({ page, fabriquinha }) => {
    await page.goto(fabriquinha.link);
    await page.goto(`${fabriquinha.base}/demandas/I-242`);
    await expect(page.locator(".dm-previsao")).toContainText("sem previsão");
    await expect(page.locator(".dm-previsao")).toContainText("o ticket 1 falhou e espera o Auditor");
  });
});
