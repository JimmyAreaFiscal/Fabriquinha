import type { Page } from "@playwright/test";
import type { EventoDeVisitaMedido } from "../../src/server/web/compartilhado/medicao.ts";
import { expect, projeto, test } from "../apoio.ts";

const ALTURA_QUE_CABE_AS_PAGINAS = 4000;

const linhaDaTela = (pagina: Page, inicio: RegExp) =>
  pagina.getByRole("region", { name: "Telas visitadas" }).getByRole("row").filter({ hasText: inicio });

async function abrirTelasVisitadas(pagina: Page): Promise<void> {
  await pagina.getByRole("button", { name: "Ver os detalhes do mês" }).click();
  await pagina.getByRole("tab", { name: "Interação do Auditor" }).click();
  await expect(pagina.getByRole("region", { name: "Telas visitadas" })).toBeVisible();
}

const visitaDaPagina = (eventos: EventoDeVisitaMedido[], pagina: string) =>
  eventos.find((evento) => evento.tipo === "visita_de_tela" && evento.pagina === pagina)?.visita;

const visitasComFim = (eventos: EventoDeVisitaMedido[]) =>
  eventos.filter((evento) => evento.tipo === "fim_da_visita").map((evento) => evento.visita);

async function registrarEventosDeVisitaEnviados(pagina: Page): Promise<EventoDeVisitaMedido[]> {
  const eventos: EventoDeVisitaMedido[] = [];
  await pagina.route("**/api/interacao/eventos", async (rota) => {
    eventos.push(JSON.parse(rota.request().postData() ?? "null") as EventoDeVisitaMedido);
    await rota.continue();
  });
  return eventos;
}

test("CA-1, CA-2, CA-3, CA-9: navegar, trocar de aba e voltar grava as visitas e os cliques que a tabela de telas mostra", async ({
  page: pagina,
  fabriquinha,
}) => {
  const eventos = await registrarEventosDeVisitaEnviados(pagina);
  projeto(fabriquinha.raiz);
  await pagina.goto(fabriquinha.link);
  await pagina.setViewportSize({ width: 1440, height: ALTURA_QUE_CABE_AS_PAGINAS });
  const menu = pagina.getByRole("navigation", { name: "Páginas" });

  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Início");
  await menu.getByRole("link", { name: "loja" }).click();
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Projeto");
  const abas = pagina.getByRole("navigation", { name: "Abas do projeto" });
  await abas.getByRole("link", { name: "Heatmap" }).click();
  await expect(pagina).toHaveURL(/\/projects\/loja\/heatmap$/);
  await expect(abas.getByRole("link", { name: "Heatmap" })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => visitasComFim(eventos)).toContain(visitaDaPagina(eventos, "heatmap"));
  await pagina.goBack();
  await expect(pagina).toHaveURL(/\/projects\/loja$/);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Projeto");
  await menu.getByRole("link", { name: "Métricas" }).click();
  await abrirTelasVisitadas(pagina);

  await expect(async () => {
    await pagina.reload();
    await abrirTelasVisitadas(pagina);
    await expect(linhaDaTela(pagina, /^inicio/)).toHaveText(/inicio\s*1\s*1\s*100% \(1 de 1\)/);
    await expect(linhaDaTela(pagina, /^projeto/)).toHaveText(/projeto\s*2\s*1\s*100% \(2 de 2\)/);
    await expect(linhaDaTela(pagina, /^heatmap/)).toHaveText(/heatmap\s*1\s*0\s*100% \(1 de 1\)/);
    await expect(linhaDaTela(pagina, /^metricas/)).toHaveText(/metricas\s*[1-9]/);
  }).toPass();

  await expect(linhaDaTela(pagina, /^historico/)).toHaveText(/historico\s*0\s*sem dados\s*sem dados/);
  await expect(pagina.getByRole("region", { name: "Telas visitadas" })).not.toContainText(/limiar|sugest/i);
});

test("CA-5: a visita só é marcada como rolada até o fim quando o Auditor chega ao fim da página", async ({
  pagina,
  fabriquinha,
}) => {
  const eventos = await registrarEventosDeVisitaEnviados(pagina);
  await pagina.setViewportSize({ width: 1440, height: 200 });
  await pagina.goto(`${fabriquinha.base}/config`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Configuração");
  await expect.poll(() => visitaDaPagina(eventos, "configuracao")).toBeDefined();
  const visita = visitaDaPagina(eventos, "configuracao");
  expect(visitasComFim(eventos)).not.toContain(visita);

  await pagina.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight);
  });

  await expect.poll(() => visitasComFim(eventos)).toContain(visita);
});

test("CA-6: a página que cabe inteira na janela já fica marcada como rolada até o fim ao terminar de desenhar", async ({
  pagina,
  fabriquinha,
}) => {
  const eventos = await registrarEventosDeVisitaEnviados(pagina);
  await pagina.setViewportSize({ width: 1440, height: ALTURA_QUE_CABE_AS_PAGINAS });
  await pagina.goto(`${fabriquinha.base}/history`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Histórico");

  await expect.poll(() => visitaDaPagina(eventos, "historico")).toBeDefined();
  const visita = visitaDaPagina(eventos, "historico");
  await expect.poll(() => visitasComFim(eventos)).toContain(visita);
});

test("CA-10: com a rota de eventos respondendo erro, as páginas abrem e os botões agem sem mensagem de erro", async ({
  pagina,
  fabriquinha,
}) => {
  let eventosRecusados = 0;
  await pagina.route("**/api/interacao/eventos", async (rota) => {
    eventosRecusados += 1;
    await rota.fulfill({ status: 500, json: { erro: "sem gravar" } });
  });
  const menu = pagina.getByRole("navigation", { name: "Páginas" });
  const botaoDoTema = pagina.getByRole("button", { name: "Alternar tema claro e escuro" });
  const temaDaPagina = () => pagina.evaluate(() => document.documentElement.dataset.theme);

  await pagina.goto(`${fabriquinha.base}/home`);
  const paginas = [
    ["Histórico", "/history"],
    ["Configuração", "/config"],
    ["Métricas", "/metrics"],
  ] as const;
  for (const [item, caminho] of paginas) {
    await menu.getByRole("link", { name: item }).click();
    await expect(pagina).toHaveURL(`${fabriquinha.base}${caminho}`);
    await expect(pagina.getByRole("heading", { level: 1 })).toHaveText(item);
    const temaAntes = await temaDaPagina();
    await botaoDoTema.click();
    expect(await temaDaPagina()).not.toBe(temaAntes);
    await expect(pagina.getByRole("alert")).toBeHidden();
  }
  expect(eventosRecusados).toBeGreaterThan(0);
});
