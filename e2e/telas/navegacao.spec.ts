import type { TestInfo } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";

const SESSAO = "0b7c5a52-3f0e-4c1e-9d3a-6f1f2b9e8a10";

test("entra pelo link de web.url e navega entre as páginas pela navegação fixa, sem recarregar", async ({
  page,
  fabriquinha,
}) => {
  await page.goto(fabriquinha.link);
  await expect(page).toHaveURL(`${fabriquinha.base}/home`);
  await expect(page).toHaveTitle("Para você · Fabriquinha");
  const nav = page.getByRole("navigation", { name: "Páginas" });
  await expect(nav.getByRole("link", { name: "Para você" })).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Para você");
  await expect(page.getByText("Nada aguarda você agora.")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();

  await page.evaluate(() => {
    Object.assign(window, { semRecarregar: true });
  });
  const paginas = [
    ["Personas", "/personas", "Personas"],
    ["Skills", "/skills", "Skills"],
    ["Métricas", "/metrics", "Métricas"],
    ["Uso da Fabriquinha", "/uso", "Uso da Fabriquinha"],
    ["Histórico", "/history", "Histórico"],
    ["Ambientes", "/ambientes", "Ambientes"],
    ["Configuração", "/config", "Configuração"],
    ["Para você", "/home", "Para você"],
  ] as const;
  for (const [item, caminho, titulo] of paginas) {
    await nav.getByRole("link", { name: item }).click();
    await expect(page).toHaveURL(`${fabriquinha.base}${caminho}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(titulo);
    await expect(nav.getByRole("link", { name: item })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    await expect(page).toHaveTitle(`${titulo} · Fabriquinha`);
  }
  expect(await page.evaluate(() => "semRecarregar" in window)).toBe(true);

  await page.goBack();
  await expect(page).toHaveURL(`${fabriquinha.base}/config`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Configuração");
  await page.goForward();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Para você");
  expect(await page.evaluate(() => "semRecarregar" in window)).toBe(true);
});

test("/, /entrar e /demandas levam a /home; o menu com Para você e a Mesa de Trabalho, sem Demandas, abre cada página sem erro no console, a 1440 e 375 px", async ({
  page,
  fabriquinha,
}, info: TestInfo) => {
  const erros: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") erros.push(m.text());
  });
  page.on("pageerror", (e) => erros.push(e.message));
  await page.goto(fabriquinha.link);
  await expect(page).toHaveURL(`${fabriquinha.base}/home`);
  await page.goto(`${fabriquinha.base}/`);
  await expect(page).toHaveURL(`${fabriquinha.base}/home`);
  await page.goto(`${fabriquinha.base}/demandas`);
  await expect(page).toHaveURL(`${fabriquinha.base}/home`);
  const nav = page.getByRole("navigation", { name: "Páginas" });
  await expect(nav.getByRole("link")).toHaveText([
    "Para você",
    "Mesa de Trabalho",
    "Personas",
    "Skills",
    "Métricas",
    "Uso da Fabriquinha",
    "Histórico",
    "Ambientes",
    "Configuração",
  ]);
  for (const caminho of ["/simulation", "/simulation/loja", "/evaluations", "/evaluations/a"]) {
    await page.goto(`${fabriquinha.base}${caminho}`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
  }
  for (const largura of [1440, 375]) {
    await page.setViewportSize({ width: largura, height: 900 });
    for (const rotuloDoMenu of [
      "Para você",
      "Mesa de Trabalho",
      "Métricas",
      "Uso da Fabriquinha",
      "Histórico",
      "Ambientes",
      "Personas",
      "Skills",
      "Configuração",
    ]) {
      await nav.getByRole("link", { name: rotuloDoMenu }).click();
      await expect(nav.getByRole("link", { name: rotuloDoMenu })).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), rotuloDoMenu).toBe(true);
    }
    await nav.getByRole("link", { name: "Para você" }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Para você");
    await fotografar(page, info, `navegacao-inicio-${String(largura)}`);
  }
  expect(erros).toEqual([]);
});

test("os links são de verdade: qualquer página abre direto numa aba nova", async ({ pagina, fabriquinha }) => {
  const aba = await pagina.context().newPage();
  await aba.goto(`${fabriquinha.base}/metrics`);
  await expect(aba.getByRole("heading", { level: 1 })).toHaveText("Métricas");
  await expect(aba.getByRole("link", { name: "Métricas" })).toHaveAttribute("aria-current", "page");

  await aba.goto(`${fabriquinha.base}/sessions/${SESSAO}`);
  await expect(aba).toHaveTitle("Chat · Fabriquinha");
  await expect(aba.getByRole("alert")).toHaveText(`a sessão ${SESSAO} não existe (confira o endereço do chat)`);
  await expect(aba.locator('[aria-current="page"]')).toHaveCount(0);

  await aba.goto(`${fabriquinha.base}/`);
  await expect(aba).toHaveURL(`${fabriquinha.base}/home`);

  for (const legado of ["/nada/aqui", "/projects/loja/issues/I-1", "/audits/abc"]) {
    await aba.goto(`${fabriquinha.base}${legado}`);
    await expect(aba.getByRole("heading", { level: 1 })).toHaveText("Página não encontrada");
  }
  await aba.getByRole("link", { name: "Ir para o Início" }).click();
  await expect(aba).toHaveURL(`${fabriquinha.base}/home`);
});

/**
 * Duas sessões de demanda cujo ticket falhou: a da I-1, em execução, aguarda o Auditor; a da I-2, migrada de uma demanda
 * já concluída, terminou.
 */
function sessaoDeDemandaAguardando(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco.exec(`
    INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
      VALUES ('loja', '/nao/existe', 'main', 'github', 'loja');
    INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES
      ('I-1', 'loja', 'Busca', 'problema', 'd', 'em_execucao', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-1'),
      ('I-2', 'loja', 'Cache', 'problema', 'd', 'concluida', '2026-10-11T12:00:00.000Z', 'f', 's', 1, 'fabriquinha/I-2');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
    INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES
      ('I-1', 1, 'implementar', 'falhou', '2026-10-11T12:05:00.000Z'),
      ('I-2', 1, 'implementar', 'falhou', '2026-10-11T12:05:00.000Z');
    INSERT INTO tentativa (demanda_id, ticket_id, numero, processo_id, inicio, fim, resultado_tipo, causa, motivo) VALUES
      ('I-1', 1, 1, 'x1', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 'interrompida', 'fabriquinha', 'testes falharam'),
      ('I-2', 1, 1, 'x2', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 'interrompida', 'fabriquinha', 'testes falharam');
    INSERT INTO trabalho_agentico VALUES ('${SESSAO}', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'c1'), ('s-i2', 'ticket', 'I-2.T1', 'I-2', 'autonomo', 'c2');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
      ('x1', '${SESSAO}', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 1),
      ('x2', 's-i2', '2026-10-11T12:00:00.000Z', '2026-10-11T12:05:00.000Z', 1);
  `);
  banco.close();
}

test("o Início da navegação conta o que aguarda o Auditor nas demandas em andamento", async ({
  pagina,
  fabriquinha,
}) => {
  const inicio = pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: /^Para você/ });
  await expect(inicio.locator(".contador")).toHaveCount(0);
  sessaoDeDemandaAguardando(fabriquinha.raiz);
  await pagina.getByRole("link", { name: "Métricas", exact: true }).click();
  await expect(inicio.locator(".contador")).toHaveText("1");
  await expect(inicio.locator(".contador")).toHaveAttribute("title", "o que aguarda você");
});

test("o contador do menu tem rota própria, e o Início faz uma única chamada por atualização", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const pedidos: string[] = [];
  pagina.on("request", (pedido) => pedidos.push(new URL(pedido.url()).pathname));
  const quantos = (caminho: string) => pedidos.filter((p) => p === caminho).length;
  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  const contador = nav.getByRole("link", { name: /^Para você/ }).locator(".contador");
  sessaoDeDemandaAguardando(fabriquinha.raiz);

  await nav.getByRole("link", { name: "Métricas", exact: true }).click();
  await expect(contador).toHaveText("1");
  await fotografar(pagina, info, "menu-com-contador-1440");
  pedidos.length = 0;
  await pagina.waitForResponse("**/api/pendencias/quantidade");
  expect([quantos("/api/inicio"), quantos("/api/pendencias/quantidade")]).toEqual([0, 1]);

  pedidos.length = 0;
  await nav.getByRole("link", { name: "Para você" }).click();
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Para você");
  await expect(contador).toHaveText("1");
  expect([quantos("/api/inicio"), quantos("/api/pendencias/quantidade")]).toEqual([1, 0]);
  pedidos.length = 0;
  await pagina.waitForResponse("**/api/inicio");
  await expect(contador).toHaveText("1");
  expect([quantos("/api/inicio"), quantos("/api/pendencias/quantidade")]).toEqual([1, 0]);
});

test("só o chat baixa o componente React da conversa", async ({ pagina, fabriquinha }) => {
  const pedidos: string[] = [];
  pagina.on("request", (pedido) => pedidos.push(new URL(pedido.url()).pathname));
  const conversa = "/static/telas/chat/chat-conversa.tsx";
  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  for (const [item, titulo] of [
    ["Para você", "Para você"],
    ["Histórico", "Histórico"],
    ["Configuração", "Configuração"],
  ] as const) {
    await nav.getByRole("link", { name: item }).click();
    await expect(pagina.getByRole("heading", { level: 1 })).toHaveText(titulo);
  }
  expect(pedidos).not.toContain(conversa);

  sessaoDeDemandaAguardando(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/sessions/${SESSAO}`);
  await expect(pagina.getByRole("link", { name: "Abrir a demanda" })).toBeVisible();
  expect(pedidos).toContain(conversa);
});

test("sem entrar, a página abre e o aviso manda rodar fabriquinha abrir", async ({ page, fabriquinha }) => {
  await page.goto(`${fabriquinha.base}/metrics`);
  await expect(page).toHaveTitle("Métricas · Fabriquinha");
  await expect(page.getByRole("alert")).toHaveText("o navegador não entrou nesta Fabriquinha (rode fabriquinha abrir)");

  await page.goto(`${fabriquinha.base}/entrar?token=antigo`);
  await expect(page).toHaveURL(`${fabriquinha.base}/home`);
  await expect(page.getByRole("alert")).toContainText("rode fabriquinha abrir");

  await page.goto(fabriquinha.link);
  await expect(page.getByText("Nada aguarda você agora.")).toBeVisible();
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a caixa abre sobre a página e fecha com Esc, com o ✕ e clicando fora", async ({ pagina }) => {
  const abrirCaixa = () =>
    pagina.evaluate(async () => {
      const modulo = "/static/dom.ts";
      const dom = (await import(modulo)) as typeof import("../../src/server/web/dom.ts");
      dom.abrirCaixa({
        titulo: "Desenho da solução",
        meta: "desenho_solucao · desenho · T-109",
        corpo: "<pre>conteúdo</pre>",
        aba: "/arquivos/abc",
      });
    });
  const caixa = pagina.getByRole("dialog", { name: "Desenho da solução" });

  await abrirCaixa();
  await expect(caixa).toBeVisible();
  await expect(caixa.getByText("desenho_solucao · desenho · T-109")).toBeVisible();
  await expect(caixa.getByRole("link", { name: "Abrir em nova aba" })).toHaveAttribute("href", "/arquivos/abc");
  await expect(caixa.getByRole("link", { name: "Baixar" })).toBeHidden();
  await pagina.keyboard.press("Escape");
  await expect(caixa).toBeHidden();

  await abrirCaixa();
  await caixa.getByRole("button", { name: "Fechar" }).click();
  await expect(caixa).toBeHidden();

  await abrirCaixa();
  await expect(caixa).toBeVisible();
  await pagina.mouse.click(10, 10);
  await expect(caixa).toBeHidden();
});

test("o menu lista os projetos cadastrados e marca o aberto, também quando /projects escolhe o projeto", async ({
  pagina,
  fabriquinha,
}) => {
  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  await expect(nav.getByText("Projetos", { exact: true })).toHaveCount(0);
  projeto(fabriquinha.raiz);
  await nav.getByRole("link", { name: "Métricas" }).click();
  const loja = nav.getByRole("link", { name: "loja" });
  await expect(loja).toHaveAttribute("href", "/projects/loja");
  await expect(nav.getByText("Projetos", { exact: true })).toBeVisible();
  await loja.click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja`);
  await expect(loja).toHaveAttribute("aria-current", "page");
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
  await nav.getByRole("link", { name: "Histórico" }).click();
  await expect(loja).not.toHaveAttribute("aria-current", "page");
  await pagina.goto(`${fabriquinha.base}/projects`);
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja`);
  await expect(loja).toHaveAttribute("aria-current", "page");
});

test("o botão do tema troca o tema, o ícone, o logo e o favicon, e a escolha vale depois de recarregar", async ({
  pagina,
}) => {
  const html = pagina.locator("html");
  const botao = pagina.getByRole("button", { name: "Alternar tema claro e escuro" });
  const favicon = pagina.locator("link[rel=icon]");
  const logo = pagina.locator(".menu-marca img");
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(favicon).toHaveAttribute("href", "/static/marca/fabriquinha-icone-escuro.svg");
  await expect(logo).toHaveAttribute("src", "/static/marca/fabriquinha-icone-escuro.svg");
  expect(
    (await pagina.request.get(new URL("/static/marca/fabriquinha-icone-escuro.svg", pagina.url()).href)).headers()[
      "content-type"
    ],
  ).toBe("image/svg+xml");

  await botao.click();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(botao).toBeFocused();
  await expect(favicon).toHaveAttribute("href", /\/static\/marca\/fabriquinha-icone-claro\.svg$/);
  await expect(logo).toHaveAttribute("src", "/static/marca/fabriquinha-icone-claro.svg");
  await expect(botao.locator('circle[r="4"]')).toHaveCount(1);

  await pagina.reload();
  await expect(html).toHaveAttribute("data-theme", "light");
  await expect(favicon).toHaveAttribute("href", "/static/marca/fabriquinha-icone-claro.svg");
  await botao.click();
  await expect(html).toHaveAttribute("data-theme", "dark");
  await expect(botao.locator('circle[r="4"]')).toHaveCount(0);
});
