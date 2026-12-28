import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { gravarComentarioDoPR } from "../../src/modulos/ciclo_de_vida/processo/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, prNoGitHub, projeto, test } from "../apoio.ts";
import { semearDemandaAguardandoMerge, semearPrDaRodada } from "../demandas-apoio.ts";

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

function semearRespostaPropostaNaRodada(raiz: string): void {
  semearPrDaRodada(raiz);
  const banco = abrirBancoDaFabriquinha(raiz);
  comDemanda(banco, "I-215", (agregado) => ({
    ...agregado,
    rodadas: agregado.rodadas.map((rodada) => ({ ...rodada, estado: "encerrar_rodada" })),
    tickets: agregado.tickets.map((ticket) => ({ ...ticket, estado: "aberto" })),
  }));
  gravarComentarioDoPR(banco, {
    demanda_id: "I-215",
    pr: 9,
    rodada_id: 1,
    ticket_id: 1,
    thread: "T1",
    autor: "revisora",
    texto: "falta o caso vazio",
    arquivo: "src/app.py",
    linha: 12,
    url: "https://exemplo.com/pr/9",
    resposta: "Corrigido no commit abc1234.",
    desfecho: "corrigido",
    estado: "proposta",
  });
  banco.close();
}

test("I-443 CA-3: o comentário do PR da rodada leva o endereço dela, aparece em Para você e é aceito na página", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearRespostaPropostaNaRodada(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.getByRole("link", { name: /I-215\.R1.*Decidir a resposta/ })).toBeVisible();

  await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
  const campo = pagina.getByRole("region", { name: "Comentários do PR" });
  await expect(campo).toContainText("I-215.R1 · revisora · src/app.py:12");
  await expect(campo.getByRole("button", { name: "Reprovar" })).toBeVisible();
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await campo.evaluate((secao) => secao.scrollWidth <= secao.clientWidth)).toBe(true);
    await pagina.screenshot({
      path: test.info().outputPath(`comentario-da-rodada-${String(largura)}.png`),
      fullPage: true,
    });
  }

  await campo.getByRole("button", { name: "Concordar" }).click();
  await expect(campo).toContainText("Aceita");
});

test("I-443 CA-5: reprovar na página a resposta do comentário da rodada cria a correção dela sem registrar problema", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearRespostaPropostaNaRodada(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-215`);
  const campo = pagina.getByRole("region", { name: "Comentários do PR" });

  await campo.getByRole("textbox").fill("falta o teste do caso vazio");
  await campo.getByRole("button", { name: "Reprovar" }).click();

  await expect(campo).toContainText("Sem resposta ainda");
  await expect(campo.getByRole("button")).toHaveCount(0);
  await expect(pagina.getByText("Corrigir a resposta reprovada no PR da I-215.R1")).toBeVisible();
});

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
