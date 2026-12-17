import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";
import { semearDemandaOciosa } from "../demandas-apoio.ts";

test("a página da demanda mostra o objetivo antes da descrição (CA-4)", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearDemandaOciosa(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.prepare("UPDATE demanda SET objetivo = 'Prompts menores sem perder qualidade' WHERE id = 'I-209'").run();
  banco.close();

  await pagina.goto(`${fabriquinha.base}/demandas/I-209`);

  const sobre = pagina.locator(".dm-sobre");
  await expect(sobre.locator(".dm-sobre-objetivo")).toHaveText("Objetivo: Prompts menores sem perder qualidade");
  const objetivoAcima = await sobre.evaluate(
    (secao) =>
      secao
        .querySelector(".dm-sobre-objetivo")
        ?.compareDocumentPosition(secao.querySelector(".dm-sobre-resumo") as Node) === Node.DOCUMENT_POSITION_FOLLOWING,
  );
  expect(objetivoAcima).toBe(true);
});
