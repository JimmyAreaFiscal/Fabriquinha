import type { Page } from "@playwright/test";
import { expect } from "./apoio.ts";

/** Na página de Métricas, abre os detalhes do mês, se ainda fechados, e escolhe a aba do recorte. */
export async function abrirAbaDosDetalhesDoMes(pagina: Page, aba: string): Promise<void> {
  const botaoDosDetalhes = pagina.locator("[data-detalhes]");
  if ((await botaoDosDetalhes.getAttribute("aria-expanded")) === "false") await botaoDosDetalhes.click();
  await pagina.getByRole("tab", { name: aba }).click();
  await expect(pagina.getByRole("tab", { name: aba })).toHaveAttribute("aria-selected", "true");
}
