import type { Page } from "@playwright/test";
import type { EventoDeVisitaMedido } from "../../src/server/web/compartilhado/medicao.ts";
import { expect, projeto, test } from "../apoio.ts";
import { abrirAbaDoQueFoiMedidoNoUso } from "../metricas-apoio.ts";

const ALTURA_QUE_CABE_AS_PAGINAS = 4000;

const linhaDaTela = (pagina: Page, paginaVisitada: string) => pagina.locator(`tr[data-tela="${paginaVisitada}"]`);

async function abrirTelasVisitadas(pagina: Page): Promise<void> {
  await expect(pagina.getByRole("region", { name: "Fluxo por etapa" })).toBeVisible();
  await abrirAbaDoQueFoiMedidoNoUso(pagina, "Telas");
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

  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Para você");
  await menu.getByRole("link", { name: "loja" }).click();
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("loja");
  const abas = pagina.getByRole("navigation", { name: "Abas do projeto" });
  await abas.getByRole("link", { name: "Heatmap" }).click();
  await expect(pagina).toHaveURL(/\/projects\/loja\/heatmap$/);
  await expect(abas.getByRole("link", { name: "Heatmap" })).toHaveAttribute("aria-current", "page");
  await expect.poll(() => visitasComFim(eventos)).toContain(visitaDaPagina(eventos, "heatmap"));
  await pagina.goBack();
  await expect(pagina).toHaveURL(/\/projects\/loja$/);
  await expect(abas.getByRole("link", { name: "Demandas" })).toHaveAttribute("aria-current", "page");
  await menu.getByRole("link", { name: "Uso da Fabriquinha" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/uso`);
  await abrirTelasVisitadas(pagina);

  await expect(async () => {
    await pagina.reload();
    await abrirTelasVisitadas(pagina);
    await expect(linhaDaTela(pagina, "inicio")).toHaveText(/Para você\s*1\s*1\s*100%/);
    await expect(linhaDaTela(pagina, "projeto")).toHaveText(/Projetos\s*2\s*1\s*100%/);
    await expect(linhaDaTela(pagina, "heatmap")).toHaveText(/Heatmap\s*1\s*0\s*100%/);
    await expect(linhaDaTela(pagina, "uso")).toHaveText(/Uso da Fabriquinha\s*[1-9]/);
  }).toPass();

  await expect(linhaDaTela(pagina, "historico")).toHaveText(/Histórico\s*0\s*—\s*sem visita/);
  await expect(pagina.getByRole("tabpanel")).not.toContainText(/limiar|sugest/i);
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
