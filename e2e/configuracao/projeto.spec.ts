import type { Page, TestInfo } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { semearDemandaConcluida, semearDemandaOciosa, semearDemandas } from "../demandas-apoio.ts";
import { PENDENCIAS_ESPERADAS, semearPendencias } from "../pendencias-apoio.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";

const filtro = (pagina: Page) => pagina.getByRole("group", { name: "Filtrar demandas" });
const linhas = (pagina: Page) => pagina.locator("[data-demanda]");

test("a aba Demandas: a lista enxuta com a situação de cada demanda, o filtro lembrado e o Arquivar concluídas", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  const erros: string[] = [];
  pagina.on("console", (m) => {
    if (m.type() === "error") erros.push(m.text());
  });
  pagina.on("pageerror", (e) => erros.push(e.message));

  await pagina.reload();
  await pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "loja" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("loja");
  await expect(pagina.locator(".titulo-do-projeto p")).toHaveText(
    /^[A-ZÇ][a-zç]+ · US\$ [\d,.]+ · \d+ PRs? mergeados?$/,
  );
  await expect(pagina.getByRole("link", { name: "Configurar" })).toHaveAttribute("href", "/config?projeto=loja");
  const abas = pagina.getByRole("navigation", { name: "Abas do projeto" });
  await expect(abas.getByRole("link")).toHaveText(["Demandas", "Etapas e agentes", "Heatmap"]);
  await expect(abas.getByRole("link", { name: "Demandas" })).toHaveAttribute("aria-current", "page");
  await expect(filtro(pagina).getByRole("button")).toHaveText(["Em andamento · 3", "Concluídas · 1", "Canceladas · 0"]);
  await expect(filtro(pagina).getByRole("button", { name: /Em andamento/ })).toHaveAttribute("aria-pressed", "true");

  const emAndamento = pagina.getByRole("region", { name: "Em andamento" }).locator("[data-demanda]");
  await expect(emAndamento.locator(".titulo-da-demanda")).toHaveText([
    "Demanda I-208",
    "Demanda I-207",
    "Demanda I-206",
  ]);
  await expect(emAndamento.nth(0).locator(".situacao-da-demanda")).toHaveAttribute("data-pendencia", "gate_humano");
  await expect(emAndamento.nth(1).locator(".situacao-da-demanda")).toHaveAttribute("data-pendencia", "item_bloqueado");
  await expect(emAndamento.nth(1).locator(".situacao-da-demanda")).toHaveText(/^Reabrir o ticket T\d/);
  await expect(emAndamento.nth(2).locator(".progresso-da-demanda")).toHaveText("2/3");
  await expect(pagina.locator(".concluidas-recentes [data-demanda]")).toHaveText([/I-217/]);

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await fotografar(pagina, info, `projeto-${String(largura)}`);
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });

  await emAndamento.nth(0).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-208`);
  await pagina.goBack();

  await pagina.getByRole("button", { name: "Ver as 1 →" }).click();
  await expect(filtro(pagina).getByRole("button", { name: /Concluídas/ })).toHaveAttribute("aria-pressed", "true");
  await expect(linhas(pagina)).toHaveCount(1);
  await expect(pagina.locator('[data-demanda="I-217"]')).toContainText(/0 rodadas\s*\d\d\/\d\d/);
  await pagina.reload();
  await expect(filtro(pagina).getByRole("button", { name: /Concluídas/ })).toHaveAttribute("aria-pressed", "true");
  await expect(linhas(pagina)).toHaveCount(1);

  await pagina.getByRole("button", { name: "Arquivar concluídas" }).click();
  const caixa = pagina.getByRole("dialog", { name: "Arquivar concluídas" });
  await expect(caixa).toContainText(
    '1 demanda concluída de loja será arquivada. Ela sai desta lista e continua acessível em "Arquivadas". Nada é apagado.',
  );
  await caixa.getByRole("button", { name: "Arquivar" }).click();
  await expect(caixa).toBeHidden();
  await expect(filtro(pagina).getByRole("button")).toHaveText([
    "Em andamento · 3",
    "Concluídas · 0",
    "Canceladas · 0",
    "Arquivadas · 1",
  ]);
  await expect(pagina.locator(".lista-vazia-do-projeto")).toHaveText("Nenhuma demanda concluída.");
  await expect(pagina.getByRole("button", { name: "Arquivar concluídas" })).toBeDisabled();
  await filtro(pagina)
    .getByRole("button", { name: /Arquivadas/ })
    .click();
  await expect(linhas(pagina)).toHaveCount(1);
  await expect(pagina.locator('[data-demanda="I-217"]')).toBeVisible();
  expect(erros).toEqual([]);
});

test("a lista se atualiza sozinha e o filtro com o foco o mantém no redesenho", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/projects/loja`);
  await expect(linhas(pagina)).toHaveCount(3);
  await filtro(pagina)
    .getByRole("button", { name: /Em andamento/ })
    .focus();
  semearDemandaOciosa(fabriquinha.raiz);
  await expect(linhas(pagina)).toHaveCount(4, { timeout: 10_000 });
  await expect(filtro(pagina).getByRole("button", { name: /Em andamento/ })).toHaveText("Em andamento · 4");
  await expect(filtro(pagina).getByRole("button", { name: /Em andamento/ })).toBeFocused();
});

test("Canceladas traz a cancelada, que sai das em andamento", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.exec("UPDATE processo_demanda SET estado = 'cancelada' WHERE demanda_id = 'I-207'");
  banco.close();
  await pagina.goto(`${fabriquinha.base}/projects/loja`);
  await expect(filtro(pagina).getByRole("button")).toHaveText(["Em andamento · 2", "Concluídas · 0", "Canceladas · 1"]);
  await expect(pagina.locator('[data-demanda="I-207"]')).toHaveCount(0);
  await filtro(pagina)
    .getByRole("button", { name: /Canceladas/ })
    .click();
  await expect(linhas(pagina)).toHaveCount(1);
  await expect(pagina.locator('[data-demanda="I-207"]')).toHaveAttribute("href", "/demandas/I-207");
});

test("/projects volta ao último visto; as abas Etapas e agentes e Heatmap abrem", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.exec(`INSERT INTO projeto (nome, raiz_git, branch_base, hospedagem, chave_sonarqube)
    VALUES ('site', '/nao/existe/site', 'main', 'github', 'site')`);
  banco.close();
  const menu = pagina.getByRole("navigation", { name: "Páginas" });
  const abas = pagina.getByRole("navigation", { name: "Abas do projeto" });
  await pagina.goto(`${fabriquinha.base}/projects`);
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja`);
  await expect(menu.getByRole("link", { name: "loja" })).toHaveAttribute("aria-current", "page");
  await expect(pagina.getByRole("button", { name: /Registrar necessidade|Nova demanda/ })).toHaveCount(0);
  await expect(pagina.locator(".lista-vazia-do-projeto")).toHaveText("Nenhuma demanda em andamento.");

  await menu.getByRole("link", { name: "site" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/site`);
  await expect(abas.getByRole("link", { name: "Etapas e agentes" })).toHaveAttribute("href", "/projects/site/sdlc");
  await pagina.goto(`${fabriquinha.base}/projects`);
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/site`);

  await menu.getByRole("link", { name: "loja" }).click();
  await expect(abas.getByRole("link", { name: "Etapas e agentes" })).toHaveAttribute("href", "/projects/loja/sdlc");
  await abas.getByRole("link", { name: "Etapas e agentes" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja/sdlc`);
  await expect(abas.getByRole("link", { name: "Etapas e agentes" })).toHaveAttribute("aria-current", "page");
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("loja");
  await pagina.goBack();

  await abas.getByRole("link", { name: "Heatmap" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/projects/loja/heatmap`);
  await expect(pagina.locator("[data-arvore]")).toBeVisible();
});

test("a página do Projeto mostra as Pendências do cenário, uma por demanda, com o mesmo item e o mesmo tipo do Início", async ({
  pagina,
  fabriquinha,
}) => {
  semearPendencias(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/projects/loja`);
  await expect(pagina.locator("[data-pendencia]")).toHaveCount(PENDENCIAS_ESPERADAS.length);
  for (const { item, tipo } of PENDENCIAS_ESPERADAS) {
    await expect(pagina.locator(`[data-pendencia="${tipo}"][data-item="${item}"]`)).toHaveCount(1);
  }
});
