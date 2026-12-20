import { expect, prNoGitHub, projeto, test } from "../apoio.ts";
import { semearDemandaAguardandoMerge } from "../demandas-apoio.ts";

test("CA-6, CA-7, CA-11: o Auditor registra o problema no encerramento e a demanda volta à revisão", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaAguardandoMerge(fabriquinha.raiz);
  prNoGitHub(fabriquinha.raiz, "OPEN", "https://exemplo.com/pr/12");
  await pagina.goto(`${fabriquinha.base}/demandas/I-218`);

  await pagina.getByText("Registrar problema", { exact: true }).click();
  await pagina.getByRole("button", { name: "Enviar" }).click();
  await expect(pagina.getByRole("alert").filter({ hasText: "descreva o problema" })).toBeVisible();
  await expect(pagina.getByRole("region", { name: "Encerramento final" })).toBeVisible();

  await pagina.getByLabel("Descrição (obrigatória)").fill("o merge quebrou o login");
  await pagina.getByRole("button", { name: "Enviar" }).click();

  const problemas = pagina.getByRole("region", { name: "Problemas do encerramento" });
  await expect(problemas).toContainText("Auditor");
  await expect(problemas).toContainText("manual: o merge quebrou o login");
  const resposta = await pagina.request.get(`${fabriquinha.base}/api/demandas/I-218`);
  const { demanda } = (await resposta.json()) as { demanda: { estado: string } };
  expect(demanda.estado).toBe("revisar_demanda");
  await expect(pagina.getByText("Registrar problema", { exact: true })).toHaveCount(0);
});
