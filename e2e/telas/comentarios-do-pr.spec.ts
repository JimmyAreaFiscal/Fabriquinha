import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { gravarComentarioDoPR } from "../../src/modulos/ciclo_de_vida/processo/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, prNoGitHub, projeto, test } from "../apoio.ts";
import { semearDemandaAguardandoMerge } from "../demandas-apoio.ts";

function semearRespostasPropostas(raiz: string): void {
  semearDemandaAguardandoMerge(raiz);
  const banco = abrirBancoDaFabriquinha(raiz);
  comDemanda(banco, "I-218", (agregado) => ({
    ...agregado,
    problemas: [
      {
        demanda_id: "I-218",
        numero: 1,
        origem: "fabriquinha",
        passo: "check_final",
        descricao: "comentários abertos no PR",
        registrado_em: "2026-01-01T00:00:00.000Z",
        ticket_id: 1,
      },
    ],
  }));
  for (const thread of ["T1", "T2", "T3"]) {
    gravarComentarioDoPR(banco, {
      demanda_id: "I-218",
      pr: 12,
      thread,
      autor: `autor ${thread}`,
      texto: `trate a lista vazia em ${"caminho_muito_longo_".repeat(8)}`,
      arquivo: "src/app.py",
      linha: 12,
      url: "https://exemplo.com/pr/12",
      problema: 1,
      resposta: `Corrigido no commit abc1234 (${thread}).\nVeja o teste.`,
      desfecho: "corrigido",
      estado: "proposta",
    });
  }
  banco.close();
}

test("CA-6, CA-7, CA-8: o Auditor concorda, pede reescrita e reprova as respostas pelo campo Comentários do PR", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearRespostasPropostas(fabriquinha.raiz);
  prNoGitHub(fabriquinha.raiz, "OPEN", "https://exemplo.com/pr/12");
  await pagina.goto(`${fabriquinha.base}/demandas/I-218`);

  const campo = pagina.getByRole("region", { name: "Comentários do PR" });
  const doComentario = (thread: string) => campo.locator(".dm-acao").filter({ hasText: `autor ${thread}` });
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await campo.evaluate((secao) => secao.scrollWidth <= secao.clientWidth)).toBe(true);
  }

  for (const botao of ["Reescrever", "Reprovar"]) {
    await doComentario("T1").getByRole("button", { name: botao }).click();
    await expect(doComentario("T1").getByRole("alert")).toHaveText("A indicação é obrigatória.");
    await expect(doComentario("T1")).toContainText("Aguardando você");
  }

  await doComentario("T1").getByRole("textbox").fill("cite o teste que cobre a correção");
  await doComentario("T1").getByRole("button", { name: "Reescrever" }).click();
  await expect(doComentario("T1")).toContainText("Reescrita pedida");

  await doComentario("T2").getByRole("button", { name: "Concordar" }).click();
  await expect(doComentario("T2")).toContainText("Aceita");

  await doComentario("T3").getByRole("textbox").fill("a correção não trata o caso de lista vazia");
  await doComentario("T3").getByRole("button", { name: "Reprovar" }).click();
  await expect(pagina.getByRole("region", { name: "Problemas do encerramento" })).toContainText(
    "a correção não trata o caso de lista vazia",
  );
});
