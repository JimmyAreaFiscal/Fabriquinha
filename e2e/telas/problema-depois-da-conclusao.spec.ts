import { expect, projeto, test } from "../apoio.ts";
import { semearDemandaConcluidaComPrFinal, semearDemandaReencerrada } from "../demandas-apoio.ts";

test("CA-1, CA-3: o Auditor registra o problema da demanda concluída e ela volta ao andamento", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaConcluidaComPrFinal(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-219`);

  await pagina.getByText("Registrar problema", { exact: true }).click();
  await pagina.getByLabel("Descrição (obrigatória)").fill("o login quebrou depois do merge");
  await pagina.getByRole("button", { name: "Enviar" }).click();

  const problemas = pagina.getByRole("region", { name: "Problemas do encerramento" });
  await expect(problemas).toContainText("manual: o login quebrou depois do merge");
  await expect(pagina.getByRole("region", { name: "PRs finais" })).toContainText("PR #12");
  await expect(pagina.getByRole("region", { name: "PRs finais" })).toContainText("merge def456");
  await expect(pagina.getByText("Registrar problema", { exact: true })).toHaveCount(0);

  const resposta = await pagina.request.get(`${fabriquinha.base}/api/demandas`);
  const { demandas } = (await resposta.json()) as { demandas: { id: string; estado: string; terminal: boolean }[] };
  expect(demandas.find((d) => d.id === "I-219")).toMatchObject({ estado: "revisar_demanda", terminal: false });
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.getByText("1 demanda em andamento")).toBeVisible();
});

test("CA-6: a demanda encerrada de novo mostra os dois PRs finais, o anterior integrado com o SHA do merge", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaReencerrada(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-220`);

  const prs = pagina.getByRole("region", { name: "PRs finais" });
  await expect(prs.getByRole("listitem")).toHaveCount(2);
  await expect(prs.getByRole("listitem").nth(0)).toContainText("PR #12");
  await expect(prs.getByRole("listitem").nth(0)).toContainText("Integrado");
  await expect(prs.getByRole("listitem").nth(0)).toContainText("merge def456");
  await expect(prs.getByRole("listitem").nth(1)).toContainText("PR #13");
  await expect(prs.getByRole("listitem").nth(1)).toContainText("Em andamento");
});
