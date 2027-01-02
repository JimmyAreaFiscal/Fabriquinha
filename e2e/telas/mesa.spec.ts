/**
 * Mesa de Trabalho: logo abaixo de "Para você" no menu, a constelação das demandas em andamento (um planeta por
 * demanda, com uma lua por ticket, ligado a você quando espera uma decisão e à Etapa que trabalha nele), o céu das
 * entregas e a linha "Agora", que conta o que mudou na leitura seguinte. A demanda que depende de outra gira em volta
 * dela, menor a cada nível, até ser liberada e voltar para a coluna. O céu tem zoom, arraste e tela cheia, e o clique
 * num planeta aproxima a câmera e abre o painel da demanda, cujos links abrem a página dela em nova aba. Os planetas
 * se movem e as luas giram sozinhos até alguém pausar; com movimento reduzido, o céu já abre pausado. Prints a 1440 e
 * 375 px, nos temas escuro e claro.
 */
import type { Locator, Page } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { fotografar, projeto, expect, test } from "../apoio.ts";
import {
  semearDemandaConcluida,
  semearDemandaOciosa,
  semearDemandas,
  semearDependenciaEntreDemandas,
} from "../demandas-apoio.ts";

function sessaoRodandoNoI206(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-i206-t3', 'ticket', 'I-206.T3', 'I-206', 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, grupo_processo) VALUES ('x1', 's-i206-t3', '${new Date().toISOString()}', NULL, 0, 4242);
  `);
  banco.close();
}

function liberarAI207DaI206(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco.exec("DELETE FROM dependencia_demanda WHERE demanda_id = 'I-207' AND depende_demanda_id = 'I-206'");
  banco.close();
}

/** O `viewBox` do céu inteiro: a câmera só chega exatamente a ele quando termina de voltar. */
const CEU_INTEIRO = "0.000 0.000 1200.000 600.000";

const planetaDaDemanda = (pagina: Page, demanda: string): Locator =>
  pagina.locator(`[data-camada="planetas"] [data-chave="planeta:${demanda}"]`);

const posicaoDoPlaneta = (pagina: Page, demanda: string): Promise<string | null> =>
  planetaDaDemanda(pagina, demanda).getAttribute("transform");

const posicaoDaLua = (pagina: Page, chave: string): Promise<string | null> =>
  pagina.locator(`[data-camada="pontos"] [data-chave="lua:${chave}"]`).getAttribute("cx");

const raioDoPlaneta = async (pagina: Page, demanda: string): Promise<number> =>
  Number(await planetaDaDemanda(pagina, demanda).locator(".planeta-corpo").getAttribute("r"));

const nivelDoZoom = async (pagina: Page): Promise<number> =>
  Number.parseInt(await pagina.locator("[data-nivel-do-zoom]").innerText(), 10);

const clicarNoPlaneta = (pagina: Page, demanda: string): Promise<void> =>
  planetaDaDemanda(pagina, demanda).locator(".planeta-alvo").click({ force: true });

function anotarErrosDoNavegador(pagina: Page): string[] {
  const erros: string[] = [];
  pagina.on("console", (mensagem) => {
    if (mensagem.type() === "error") erros.push(mensagem.text());
  });
  pagina.on("pageerror", (erro) => erros.push(erro.message));
  return erros;
}

test("a Mesa de Trabalho mostra a constelação das demandas em andamento, se move e se atualiza sozinha", async ({
  pagina,
  fabriquinha,
}, info) => {
  const erros = anotarErrosDoNavegador(pagina);
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  semearDependenciaEntreDemandas(fabriquinha.raiz, "I-208", "I-207");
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
  await expect(ceu.getByRole("button")).toHaveCount(3);
  await expect(
    ceu.getByRole("button", {
      name: /^I-206 · .* · Desenvolvimento e Aprovação do PR · 2 tickets executados e 1 por fazer · aguarda você em Aprovação do PR$/,
    }),
  ).toBeVisible();
  await expect(
    ceu.getByRole("button", {
      name: /^I-207 · .* · Desenvolvimento · 1 ticket executado · em órbita de I-206 · aguarda você em Desenvolvimento$/,
    }),
  ).toBeVisible();
  await expect(
    ceu.getByRole("button", {
      name: /^I-208 · .* · Aprovação da demanda · 1 ticket por fazer · em órbita de I-207 · aguarda você em Aprovação da demanda$/,
    }),
  ).toBeVisible();
  await expect(pagina.locator(".planeta-dependente")).toHaveCount(2);
  expect(await raioDoPlaneta(pagina, "I-206")).toBe(8);
  expect(await raioDoPlaneta(pagina, "I-207")).toBe(5);
  expect(await raioDoPlaneta(pagina, "I-208")).toBe(3.5);
  await expect(pagina.locator(".orbita-dos-dependentes")).toHaveCount(2);
  await expect(planetaDaDemanda(pagina, "I-206").locator("text")).toHaveText("I-206");
  await expect(planetaDaDemanda(pagina, "I-207").locator("text")).toHaveText("");
  await expect(pagina.locator(".lua")).toHaveCount(3);
  await expect(pagina.locator(".lua-por-fazer")).toHaveCount(1);
  await expect(pagina.locator('[data-chave^="lua:I-206:"]')).toHaveCount(3);
  await expect(pagina.locator("[data-resumo]")).toHaveText(
    /^Sem previsão de chegar ao seu gate1 com agente3 aguardam você2 em órbita de outra\d+ entregues? no mês$/,
  );
  await expect(pagina.locator(".linha-voce")).toHaveCount(3);
  await expect(pagina.locator(".linha-agente")).toHaveCount(1);
  await expect(pagina.locator(".polo-etapa text")).toHaveText(["Implementação"]);
  await expect(pagina.locator(".polo-voce.polo-ativo")).toHaveCount(1);
  await expect(pagina.locator(".linha-bloqueio")).toHaveCount(0);
  await expect(pagina.locator(".ponto-entrega")).toHaveCount(1);
  await expect(pagina.locator(".eixo-gate")).toHaveCount(3);
  await expect(pagina.locator("[data-vazia]")).toBeHidden();
  await expect(pagina.locator("[data-eventos]")).toHaveText("Acompanhando o fluxo");

  const antes = await posicaoDoPlaneta(pagina, "I-206");
  await expect.poll(() => posicaoDoPlaneta(pagina, "I-206"), { timeout: 3000 }).not.toBe(antes);
  const naOrbitaAntes = await posicaoDoPlaneta(pagina, "I-208");
  await expect.poll(() => posicaoDoPlaneta(pagina, "I-208"), { timeout: 3000 }).not.toBe(naOrbitaAntes);
  const luaAntes = await posicaoDaLua(pagina, "I-206:0");
  await expect.poll(() => posicaoDaLua(pagina, "I-206:0"), { timeout: 3000 }).not.toBe(luaAntes);

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    await expect.poll(() => nivelDoZoom(pagina)).toBe(largura === 375 ? 250 : 100);
    await fotografar(pagina, info, `mesa-escuro-${String(largura)}`);
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });
  await expect.poll(() => nivelDoZoom(pagina)).toBe(100);
  await nav.getByRole("button", { name: "Alternar tema claro e escuro" }).click();
  await expect(pagina.locator("html")).toHaveAttribute("data-theme", "light");
  await fotografar(pagina, info, "mesa-claro-1440");
  await nav.getByRole("button", { name: "Alternar tema claro e escuro" }).click();

  semearDemandaOciosa(fabriquinha.raiz);
  await expect(ceu.getByRole("button")).toHaveCount(4, { timeout: 10_000 });
  await expect(pagina.locator("[data-eventos] li").first()).toHaveText("I-209 aguarda você em Aprovação da demanda");
  await expect(pagina.locator("[data-resumo]")).toContainText("4 aguardam você");

  liberarAI207DaI206(fabriquinha.raiz);
  await expect(pagina.locator("[data-eventos] li").first()).toHaveText("I-207 liberada para Desenvolvimento", {
    timeout: 10_000,
  });
  await expect(pagina.locator("[data-resumo]")).toContainText("1 em órbita de outra");
  await expect(planetaDaDemanda(pagina, "I-207")).not.toHaveClass(/planeta-dependente/);
  await expect(planetaDaDemanda(pagina, "I-207").locator("text")).toHaveText("I-207");
  await expect.poll(() => raioDoPlaneta(pagina, "I-207"), { timeout: 8000 }).toBeGreaterThan(7.9);
  await expect.poll(() => raioDoPlaneta(pagina, "I-208"), { timeout: 8000 }).toBeGreaterThan(4.9);
  await expect(pagina.locator('[data-chave^="lua:I-207:"]')).toHaveCount(1);
  await expect(pagina.locator(".orbita-dos-dependentes")).toHaveCount(1);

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
  expect(erros).toEqual([]);
});

test("o céu da Mesa tem zoom pelos botões, pela roda e pelo teclado, arraste e tela cheia", async ({
  pagina,
  fabriquinha,
}, info) => {
  const erros = anotarErrosDoNavegador(pagina);
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/mesa`);
  const svg = pagina.locator("[data-svg]");
  await expect(svg).toHaveAttribute("viewBox", CEU_INTEIRO);
  await expect.poll(() => nivelDoZoom(pagina)).toBe(100);

  await pagina.getByRole("button", { name: "Aproximar" }).click();
  await expect.poll(() => nivelDoZoom(pagina)).toBe(140);
  await pagina.getByRole("button", { name: "Afastar" }).click();
  await pagina.getByRole("button", { name: "Afastar" }).click();
  await expect.poll(() => nivelDoZoom(pagina)).toBe(71);
  await pagina.getByRole("button", { name: "Ver tudo" }).click();
  await expect(svg).toHaveAttribute("viewBox", CEU_INTEIRO);
  await pagina.keyboard.press("+");
  await pagina.keyboard.press("=");
  await expect.poll(() => nivelDoZoom(pagina)).toBe(196);
  await pagina.keyboard.press("-");
  await expect.poll(() => nivelDoZoom(pagina)).toBe(140);
  await pagina.keyboard.press("0");
  await expect.poll(() => nivelDoZoom(pagina)).toBe(100);
  await expect(svg).toHaveAttribute("viewBox", CEU_INTEIRO);

  const caixaDoCeu = await svg.boundingBox();
  if (!caixaDoCeu) throw new Error("o céu da Mesa não está na tela");
  const umQuartoDoCeu = { x: caixaDoCeu.x + caixaDoCeu.width / 4, y: caixaDoCeu.y + caixaDoCeu.height / 2 };
  await pagina.mouse.move(umQuartoDoCeu.x, umQuartoDoCeu.y);
  const rolagemAntes = await pagina.evaluate(() => scrollY);
  await pagina.mouse.wheel(0, -600);
  await expect.poll(() => nivelDoZoom(pagina)).toBeGreaterThan(200);
  expect(await pagina.evaluate(() => scrollY)).toBe(rolagemAntes);
  const [xDaVista, , larguraDaVista] = ((await svg.getAttribute("viewBox")) ?? "").split(" ").map(Number);
  expect((300 - (xDaVista ?? 0)) / (larguraDaVista ?? 1)).toBeCloseTo(0.25, 1);

  const vistaAntesDoArraste = await svg.getAttribute("viewBox");
  await pagina.mouse.down();
  await pagina.mouse.move(umQuartoDoCeu.x + 120, umQuartoDoCeu.y + 40, { steps: 6 });
  await pagina.mouse.up();
  const [xDepoisDoArraste] = ((await svg.getAttribute("viewBox")) ?? "").split(" ").map(Number);
  expect(await svg.getAttribute("viewBox")).not.toBe(vistaAntesDoArraste);
  expect(xDepoisDoArraste).toBeLessThan(xDaVista ?? 0);
  await expect(pagina.locator("[data-painel]")).not.toHaveClass(/mesa-painel-aberto/);
  await pagina.mouse.dblclick(umQuartoDoCeu.x, umQuartoDoCeu.y);
  await expect.poll(() => nivelDoZoom(pagina)).toBeGreaterThan(400);
  await pagina.getByRole("button", { name: "Ver tudo" }).click();
  await expect.poll(() => nivelDoZoom(pagina)).toBe(100);

  await pagina.getByRole("button", { name: "Tela cheia" }).click();
  const sairDaTelaCheia = pagina.getByRole("button", { name: "Sair da tela cheia" });
  await expect(sairDaTelaCheia).toBeVisible();
  const ceuInteiro = pagina.locator("[data-ceu]");
  await expect
    .poll(async () => {
      const caixa = await ceuInteiro.boundingBox();
      return [caixa?.x, caixa?.y, caixa?.width, caixa?.height];
    })
    .toEqual([0, 0, 1440, 900]);
  await expect(pagina.locator("[data-resumo-da-tela-cheia]")).toBeVisible();
  await expect(pagina.locator("[data-resumo-da-tela-cheia]")).toContainText("3 aguardam você");
  expect(await pagina.evaluate(() => document.fullscreenElement?.hasAttribute("data-ceu"))).toBe(true);
  await fotografar(pagina, info, "mesa-tela-cheia");
  await sairDaTelaCheia.click();
  await expect(pagina.getByRole("button", { name: "Tela cheia" })).toBeVisible();
  await expect(pagina.locator("[data-resumo-da-tela-cheia]")).toBeHidden();
  await pagina.keyboard.press("f");
  await expect(sairDaTelaCheia).toBeVisible();
  await pagina.keyboard.press("f");
  await expect(pagina.getByRole("button", { name: "Tela cheia" })).toBeVisible();
  expect(erros).toEqual([]);
});

test("clicar num planeta aproxima a câmera e abre o painel da demanda, que leva à página dela em nova aba", async ({
  pagina,
  fabriquinha,
}, info) => {
  const erros = anotarErrosDoNavegador(pagina);
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  semearDependenciaEntreDemandas(fabriquinha.raiz, "I-208", "I-207");
  sessaoRodandoNoI206(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/mesa`);
  const painel = pagina.getByRole("complementary", { name: "Detalhes da demanda" });
  await expect(pagina.locator("[data-painel]")).not.toHaveClass(/mesa-painel-aberto/);
  await expect(planetaDaDemanda(pagina, "I-206")).toBeVisible();

  await clicarNoPlaneta(pagina, "I-206");
  await expect(pagina).toHaveURL(`${fabriquinha.base}/mesa`);
  await expect(painel).toBeVisible();
  await expect(planetaDaDemanda(pagina, "I-206")).toHaveClass(/planeta-selecionado/);
  await expect(painel.locator(".painel-tipo")).toHaveText("Demanda");
  await expect(painel.locator(".painel-id")).toContainText("I-206");
  await expect(painel.locator(".pill")).toHaveText(["Aguarda você", "Agente trabalhando"]);
  await expect(painel.locator(".painel-fase")).toHaveText("Desenvolvimento e Aprovação do PR");
  await expect(painel.getByRole("heading", { name: "O que está acontecendo" })).toBeVisible();
  await expect(painel).toContainText("Espera a sua decisão em Aprovação do PR.");
  await expect(painel.locator(".painel-numeros")).toHaveText("2 executados1 por fazer");
  await expect(painel.locator(".painel-descricao")).toBeVisible();
  await expect(painel.getByRole("heading", { name: "Depende de" })).toHaveCount(0);
  const dependentes = painel.locator("section", { hasText: "Dependem dela" }).getByRole("link");
  await expect(dependentes).toHaveText([/^I-207/, /^I-208/]);
  await expect(painel.locator("section", { hasText: "Previsão" })).toContainText("Chega ao seu gateJá chegou");
  await expect.poll(() => nivelDoZoom(pagina), { timeout: 8000 }).toBeGreaterThan(400);
  const caixaDoPainel = await painel.boundingBox();
  const caixaDoPalco = await pagina.locator("[data-palco]").boundingBox();
  if (!caixaDoPainel || !caixaDoPalco) throw new Error("a Mesa não está na tela");
  const folgaEntreOPainelEOSistema = 24;
  const meioDaParteLivreDoPalco = (caixaDoPalco.x + caixaDoPainel.x - folgaEntreOPainelEOSistema) / 2;
  const centroDoPlanetaNaTela = async (): Promise<number> => {
    const caixa = await planetaDaDemanda(pagina, "I-206").locator(".planeta-corpo").boundingBox();
    return caixa ? caixa.x + caixa.width / 2 : Number.NaN;
  };
  await expect
    .poll(async () => Math.abs((await centroDoPlanetaNaTela()) - meioDaParteLivreDoPalco), { timeout: 8000 })
    .toBeLessThan(12);
  for (const dependente of ["I-207", "I-208"]) await expect(planetaDaDemanda(pagina, dependente)).toBeInViewport();
  await fotografar(pagina, info, "mesa-painel-da-principal");

  const cabecalho = painel.locator(".painel-topo");
  await expect(cabecalho).toHaveAttribute("href", "/demandas/I-206");
  await expect(cabecalho).toHaveAttribute("target", "_blank");
  const [abaDaDependente] = await Promise.all([pagina.context().waitForEvent("page"), dependentes.first().click()]);
  await expect(abaDaDependente).toHaveURL(`${fabriquinha.base}/demandas/I-207`);
  await expect(abaDaDependente.getByRole("heading", { level: 1 })).toContainText("I-207");
  await abaDaDependente.close();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/mesa`);
  await expect(painel.locator(".painel-id")).toContainText("I-206");

  await clicarNoPlaneta(pagina, "I-208");
  await expect(painel.locator(".painel-tipo")).toHaveText("Demanda dependente · nível 2");
  await expect(painel.locator(".painel-id")).toContainText("I-208");
  await expect(painel.locator(".pill")).toHaveText(["Bloqueada", "Aguarda você"]);
  await expect(painel.getByRole("heading", { name: "Situação" })).toBeVisible();
  await expect(painel).toContainText("Espera I-207 ser concluída. Depois segue em Aprovação da demanda.");
  const cadeia = painel.locator("section", { hasText: "Depende de" }).locator("li");
  await expect(cadeia).toHaveText([/^I-206/, /I-207/, /I-208 \(esta\)$/]);
  await expect(painel.locator("section", { hasText: "Previsão" })).toContainText(
    "ComeçaDepois da liberaçãoquando I-207 for concluída",
  );
  await expect(planetaDaDemanda(pagina, "I-208")).toHaveClass(/planeta-selecionado/);
  await expect(planetaDaDemanda(pagina, "I-206")).not.toHaveClass(/planeta-selecionado/);
  await expect(planetaDaDemanda(pagina, "I-208").locator("text")).toHaveText("I-208");
  await expect.poll(() => nivelDoZoom(pagina), { timeout: 8000 }).toBeGreaterThan(1000);
  await fotografar(pagina, info, "mesa-painel-da-dependente");

  await pagina.keyboard.press("Escape");
  await expect(pagina.locator("[data-painel]")).not.toHaveClass(/mesa-painel-aberto/);
  await expect(pagina.locator(".planeta-selecionado")).toHaveCount(0);
  await expect.poll(() => nivelDoZoom(pagina), { timeout: 8000 }).toBe(100);
  await expect(planetaDaDemanda(pagina, "I-208").locator("text")).toHaveText("");

  await planetaDaDemanda(pagina, "I-207").focus();
  await pagina.keyboard.press("Enter");
  await expect(painel.locator(".painel-id")).toContainText("I-207");
  await expect(painel.locator(".painel-tipo")).toHaveText("Demanda dependente · nível 1");
  await painel.getByRole("button", { name: "Fechar" }).click();
  await expect(pagina.locator("[data-painel]")).not.toHaveClass(/mesa-painel-aberto/);
  await expect(painel).toBeHidden();

  await pagina.setViewportSize({ width: 375, height: 900 });
  await expect.poll(() => nivelDoZoom(pagina), { timeout: 8000 }).toBe(250);
  await pagina.getByRole("button", { name: "Afastar" }).click();
  await pagina.getByRole("button", { name: "Afastar" }).click();
  await pagina.getByRole("button", { name: "Afastar" }).click();
  await planetaDaDemanda(pagina, "I-206").locator(".planeta-alvo").dispatchEvent("click");
  await expect(painel).toBeVisible();
  await expect(painel.locator(".painel-id")).toContainText("I-206");
  await expect.poll(() => nivelDoZoom(pagina), { timeout: 8000 }).toBeGreaterThan(400);
  const palcoEstreito = await pagina.locator("[data-palco]").boundingBox();
  const painelEmbaixo = await painel.boundingBox();
  if (!palcoEstreito || !painelEmbaixo) throw new Error("a Mesa não está na tela");
  expect(painelEmbaixo.y + painelEmbaixo.height).toBeLessThanOrEqual(palcoEstreito.y + palcoEstreito.height);
  expect(painelEmbaixo.y).toBeGreaterThan(palcoEstreito.y + palcoEstreito.height * 0.45);
  await expect
    .poll(
      async () => {
        const rotulo = await planetaDaDemanda(pagina, "I-206").locator("text").boundingBox();
        return rotulo ? rotulo.y + rotulo.height : Number.NaN;
      },
      { timeout: 8000 },
    )
    .toBeLessThan(painelEmbaixo.y);
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  await fotografar(pagina, info, "mesa-painel-375");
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
