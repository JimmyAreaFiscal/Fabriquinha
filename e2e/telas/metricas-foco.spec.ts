import type { Locator } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, SECOES_DE_ETAPA, test } from "../apoio.ts";

/**
 * Métricas (F7 §4.4, item 2): o mês em foco escolhido com um clique no gráfico continua o mesmo ao trocar só o
 * projeto, e volta ao último mês quando o período novo não o contém mais; a aba Por etapa acompanha o mês em foco.
 */
test("trocar o projeto mantém o mês em foco; um período que não o contém leva o foco ao último mês", async ({
  page,
  pagina,
  fabriquinha,
}) => {
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.exec(
    ["loja", "site"]
      .map(
        (nome) => `INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
          VALUES ('${nome}', '/nao/existe/${nome}', 'main', 'github', '${nome}');`,
      )
      .join("\n"),
  );
  banco.close();
  await pagina.goto(`${fabriquinha.base}/metrics`);
  const meses = page.getByRole("group", { name: "Mês em foco" }).getByRole("button");
  await expect(meses).toHaveCount(12);
  const focado = page.locator('.coluna-do-mes[aria-pressed="true"]');
  await expect(focado).toHaveAttribute("data-mes", String(await meses.last().getAttribute("data-mes")));
  await page.getByRole("button", { name: "Ver os detalhes do mês" }).click();
  await expect(page.getByRole("tab", { name: "Por etapa" })).toHaveAttribute("aria-selected", "true");

  const etapas = page.locator("section.etapa-metricas");
  const descricaoDasEtapas = page.locator(".descricao-do-recorte p");
  const rotuloDoMesEmFoco = page.locator(".meses-do-grafico .foco");
  const confereAsEtapas = async (rotuloDoMes: Locator) => {
    await expect(etapas).toHaveCount(SECOES_DE_ETAPA.length);
    await expect(etapas.getByRole("heading", { level: 3 })).toHaveText(SECOES_DE_ETAPA.map(([titulo]) => titulo));
    for (const [titulo, rotulos] of SECOES_DE_ETAPA)
      await expect(page.getByRole("region", { name: titulo, exact: true }).locator(".rotulo")).toHaveText(rotulos);
    await expect(descricaoDasEtapas).toContainText(
      `${(await rotuloDoMes.innerText()).trim()} · as Métricas de Sucesso`,
    );
  };
  await confereAsEtapas(rotuloDoMesEmFoco);

  const escolhido = String(await meses.nth(8).getAttribute("data-mes"));
  await meses.nth(8).click();
  await expect(focado).toHaveAttribute("data-mes", escolhido);
  await confereAsEtapas(rotuloDoMesEmFoco);

  await page.locator(".grafico-mensal").evaluate((graficoMensal) => {
    graficoMensal.setAttribute("data-antes", "");
  });
  await page.getByLabel("Projeto").selectOption("site");
  await expect(page.locator(".grafico-mensal[data-antes]")).toHaveCount(0);
  await expect(page.getByLabel("Projeto")).toHaveValue("site");
  await expect(focado).toHaveAttribute("data-mes", escolhido);
  await confereAsEtapas(rotuloDoMesEmFoco);

  const ate = String(await meses.nth(5).getAttribute("data-mes"));
  await page.getByLabel("Até").selectOption(ate);
  await expect(meses).toHaveCount(6);
  await expect(focado).toHaveAttribute("data-mes", ate);
  await confereAsEtapas(rotuloDoMesEmFoco);
});
