import type { Locator, Page } from "@playwright/test";
import { expect } from "./apoio.ts";

/** Abre a página Uso da Fabriquinha e espera o fluxo por Etapa aparecer. */
export async function abrirUsoDaFabriquinha(pagina: Page, base: string): Promise<void> {
  await pagina.goto(`${base}/uso`);
  await expect(pagina.getByRole("region", { name: "Fluxo por etapa" })).toBeVisible();
}

/** No Uso da Fabriquinha, mostra os artefatos da Etapa, se ainda fechados, e devolve a linha do tipo pedido. */
export async function linhaDoArtefatoNoUso(pagina: Page, etapa: string, tipoDeArtefato: string): Promise<Locator> {
  const etapaDoFluxo = pagina.locator(`details[data-etapa="${etapa}"]`);
  if ((await etapaDoFluxo.getAttribute("open")) === null) await etapaDoFluxo.locator("summary").click();
  return etapaDoFluxo.locator(`tr[data-artefato="${tipoDeArtefato}"]`);
}

/** No Uso da Fabriquinha, abre "tudo o que foi medido", se ainda fechado, escolhe a aba e devolve o painel dela. */
export async function abrirAbaDoQueFoiMedidoNoUso(pagina: Page, aba: string): Promise<Locator> {
  const botaoDosDetalhes = pagina.locator("[data-detalhes]");
  if ((await botaoDosDetalhes.getAttribute("aria-expanded")) === "false") await botaoDosDetalhes.click();
  await pagina.getByRole("tab", { name: aba }).click();
  await expect(pagina.getByRole("tab", { name: aba })).toHaveAttribute("aria-selected", "true");
  return pagina.getByRole("tabpanel");
}

/** Na página de Métricas, abre os detalhes do mês, se ainda fechados, e escolhe a aba do recorte. */
export async function abrirAbaDosDetalhesDoMes(pagina: Page, aba: string): Promise<void> {
  const botaoDosDetalhes = pagina.locator("[data-detalhes]");
  if ((await botaoDosDetalhes.getAttribute("aria-expanded")) === "false") await botaoDosDetalhes.click();
  await pagina.getByRole("tab", { name: aba }).click();
  await expect(pagina.getByRole("tab", { name: aba })).toHaveAttribute("aria-selected", "true");
}
