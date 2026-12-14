/**
 * Mesa de Trabalho: logo abaixo de "Para você" no menu, a constelação das demandas em andamento (um planeta por
 * demanda, com uma lua por ticket, ligado a você quando espera uma decisão e à Etapa que trabalha nele), o céu das
 * entregas e a linha "Agora", que conta o que mudou na leitura seguinte. Os planetas se movem e as luas giram sozinhos
 * até alguém pausar; com movimento reduzido, o céu já abre pausado. Prints a 1440 e 375 px, nos temas escuro e claro.
 */
import type { Page } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { fotografar, projeto, expect, test } from "../apoio.ts";
import { semearDemandaConcluida, semearDemandaOciosa, semearDemandas } from "../demandas-apoio.ts";

function sessaoRodandoNoI206(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-i206-t3', 'I-206', 3, 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, grupo_processo) VALUES ('x1', 's-i206-t3', '${new Date().toISOString()}', NULL, 0, 4242);
  `);
  banco.close();
}

const posicaoDoPlaneta = (pagina: Page, demanda: string): Promise<string | null> =>
  pagina.locator(`[data-camada="planetas"] [data-chave="planeta:${demanda}"]`).getAttribute("transform");

const posicaoDaLua = (pagina: Page, chave: string): Promise<string | null> =>
  pagina.locator(`[data-camada="pontos"] [data-chave="lua:${chave}"]`).getAttribute("cx");

test("a Mesa de Trabalho mostra a constelação das demandas em andamento, se move e se atualiza sozinha", async ({
  pagina,
  fabriquinha,
}, info) => {
  const erros: string[] = [];
  pagina.on("console", (mensagem) => {
    if (mensagem.type() === "error") erros.push(mensagem.text());
  });
  pagina.on("pageerror", (erro) => erros.push(erro.message));
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  sessaoRodandoNoI206(fabriquinha.raiz);

  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  const itensDoMenu = await nav
    .locator("a.menu-item")
    .evaluateAll((links) => links.slice(0, 2).map((link) => link.textContent.trim()));
  expect(itensDoMenu).toEqual([expect.stringMatching(/^Para você/), "Mesa de Trabalho"]);
  await nav.getByRole("link", { name: "Mesa de Trabalho" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/mesa`);
  await expect(pagina).toHaveTitle("Mesa de Trabalho · Fabriquinha");
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Mesa de Trabalho");
  await expect(nav.getByRole("link", { name: "Mesa de Trabalho" })).toHaveAttribute("aria-current", "page");

  const ceu = pagina.getByRole("group", { name: "Constelação das demandas em andamento" });
  await expect(ceu.getByRole("link")).toHaveCount(3);
  await expect(
    ceu.getByRole("link", {
      name: /^I-206 · .* · Desenvolvimento e Aprovação do PR · 2 tickets executados e 1 por fazer · aguarda você em Aprovação do PR$/,
    }),
  ).toBeVisible();
  await expect(
    ceu.getByRole("link", {
      name: /^I-207 · .* · Desenvolvimento · 1 ticket executado · aguarda você em Desenvolvimento$/,
    }),
  ).toBeVisible();
  await expect(
    ceu.getByRole("link", {
      name: /^I-208 · .* · Aprovação da demanda · 1 ticket por fazer · aguarda você em Aprovação da demanda$/,
    }),
  ).toBeVisible();
  await expect(pagina.locator(".lua")).toHaveCount(5);
  await expect(pagina.locator(".lua-por-fazer")).toHaveCount(2);
  await expect(pagina.locator('[data-chave^="lua:I-206:"]')).toHaveCount(3);
  await expect(pagina.locator("[data-resumo]")).toHaveText(/^1 com agente3 aguardam você\d+ entregues? no mês$/);
  await expect(pagina.locator(".linha-voce")).toHaveCount(3);
  await expect(pagina.locator(".linha-agente")).toHaveCount(1);
  await expect(pagina.locator(".polo-etapa text")).toHaveText(["Implementação"]);
  await expect(pagina.locator(".polo-voce.polo-ativo")).toHaveCount(1);
  await expect(pagina.locator(".linha-bloqueio")).toHaveCount(1);
  await expect(pagina.locator(".ponto-entrega")).toHaveCount(1);
  await expect(pagina.locator(".eixo-gate")).toHaveCount(3);
  await expect(pagina.locator("[data-vazia]")).toBeHidden();
  await expect(pagina.locator("[data-eventos]")).toHaveText("Acompanhando o fluxo");

  const antes = await posicaoDoPlaneta(pagina, "I-208");
  await expect.poll(() => posicaoDoPlaneta(pagina, "I-208"), { timeout: 3000 }).not.toBe(antes);
  const luaAntes = await posicaoDaLua(pagina, "I-206:0");
  await expect.poll(() => posicaoDaLua(pagina, "I-206:0"), { timeout: 3000 }).not.toBe(luaAntes);

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await fotografar(pagina, info, `mesa-escuro-${String(largura)}`);
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await nav.getByRole("button", { name: "Alternar tema claro e escuro" }).click();
  await expect(pagina.locator("html")).toHaveAttribute("data-theme", "light");
  await fotografar(pagina, info, "mesa-claro-1440");
  await nav.getByRole("button", { name: "Alternar tema claro e escuro" }).click();

  semearDemandaOciosa(fabriquinha.raiz);
  await expect(ceu.getByRole("link")).toHaveCount(4, { timeout: 10_000 });
  await expect(pagina.locator("[data-eventos] li").first()).toHaveText("I-209 aguarda você em Aprovação da demanda");
  await expect(pagina.locator("[data-resumo]")).toContainText("4 aguardam você");

  const pausar = pagina.getByRole("button", { name: "Pausar" });
  await pausar.click();
  const retomar = pagina.getByRole("button", { name: "Retomar" });
  await expect(retomar).toHaveAttribute("aria-pressed", "true");
  const pausada = await posicaoDoPlaneta(pagina, "I-208");
  const luaPausada = await posicaoDaLua(pagina, "I-206:0");
  await pagina.waitForTimeout(600);
  expect(await posicaoDoPlaneta(pagina, "I-208")).toBe(pausada);
  expect(await posicaoDaLua(pagina, "I-206:0")).toBe(luaPausada);
  await retomar.click();
  await expect(pagina.getByRole("button", { name: "Pausar" })).toHaveAttribute("aria-pressed", "false");

  await ceu
    .getByRole("link", { name: /^I-208 · / })
    .locator("circle")
    .click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-208`);
  await expect(nav.getByRole("link", { name: /^Para você/ })).toHaveAttribute("aria-current", "page");
  expect(erros).toEqual([]);
});

test("com movimento reduzido, a Mesa abre pausada; sem nada em andamento, diz que o céu está vazio", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  await pagina.emulateMedia({ reducedMotion: "reduce" });
  await pagina.goto(`${fabriquinha.base}/mesa`);
  await expect(pagina.getByRole("button", { name: "Retomar" })).toHaveAttribute("aria-pressed", "true");
  await expect(pagina.locator("[data-vazia]")).toHaveText("Nenhuma demanda em andamento.");
  await expect(pagina.locator("[data-vazia]")).toBeVisible();
  await expect(pagina.locator(".ponto-entrega")).toHaveCount(1);
  await expect(pagina.locator("[data-resumo]")).toContainText("0 com agente");
});
