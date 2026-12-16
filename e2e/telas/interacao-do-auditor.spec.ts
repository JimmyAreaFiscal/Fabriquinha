import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { registrarEventoDeInteracao } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";
import { abrirAbaDoQueFoiMedidoNoUso, abrirUsoDaFabriquinha } from "../metricas-apoio.ts";
import { abrirOChatDoPlanejamento, semearPlanejamento, semearPlanejamentoComPi } from "../demandas-apoio.ts";

const PERGUNTA = "Qual ordem os cupons devem ter?";
const OPCOES = ["Maior desconto primeiro", "Validade mais próxima", "Menor preço"];

const roteiroComPerguntaRecomendada: PassoPi[] = [
  {
    termina: "nunca",
    eventos: [
      {
        type: "tool_execution_start",
        toolCallId: "p1",
        toolName: "perguntar",
        args: {
          question: PERGUNTA,
          multiSelect: false,
          options: OPCOES.map((label, posicao) => ({
            label,
            description: `Ordem: ${label}`,
            ...(posicao === 1 && { recommended: true }),
          })),
        },
      },
      { type: "extension_ui_request", id: "d-select", method: "select", title: PERGUNTA, options: OPCOES },
    ],
  },
];

function gravarRespostasSemeadas(raiz: string, tipos: ("recomendada" | "outra")[]): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  for (const tipoDeResposta of tipos) {
    registrarEventoDeInteracao(banco, {
      tipo: "resposta_a_pergunta",
      sessao: "sessao-semeada",
      etapa: "planejar",
      projeto: "loja",
      demanda: "I-230",
      instante: new Date().toISOString(),
      pergunta: PERGUNTA,
      recomendada: OPCOES[1] ?? null,
      tipoDeResposta,
    });
  }
  banco.close();
}

test("CA-14: sem nenhum evento, as perguntas e as decisões do Uso da Fabriquinha mostram sem dados, e não 0%", async ({
  pagina,
  fabriquinha,
}) => {
  await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
  const perguntas = await abrirAbaDoQueFoiMedidoNoUso(pagina, "Perguntas");
  await expect(perguntas.locator("tbody tr")).toHaveCount(9);
  await expect(perguntas.getByText("sem dados", { exact: true })).toHaveCount(9);
  await expect(perguntas).not.toContainText("%");
  const decisoes = await abrirAbaDoQueFoiMedidoNoUso(pagina, "Decisões");
  await expect(decisoes.locator("[data-gate]")).toHaveCount(3);
  await expect(decisoes.getByText("sem dados", { exact: true })).toHaveCount(3);
  await expect(decisoes).not.toContainText("%");
});

test.describe("pergunta recomendada respondida no chat e gates decididos", () => {
  test.use({ roteiroDoPi: roteiroComPerguntaRecomendada });

  test("CA-1, CA-7, CA-13: o Uso da Fabriquinha conta a resposta recomendada e a aprovação sem mudança", async ({
    pagina,
    fabriquinha,
  }) => {
    projeto(fabriquinha.raiz);
    semearPlanejamentoComPi(fabriquinha.raiz, "Cupons com prioridade");
    semearPlanejamento(fabriquinha.raiz);

    await abrirOChatDoPlanejamento(pagina, fabriquinha);
    const dialogo = pagina.locator("form.dialogo-ext");
    await expect(pagina.locator("[data-conversa] .pergunta-do-agente").last()).toHaveText(PERGUNTA);
    await expect(dialogo.locator(".opcao-recomendada")).toHaveCount(1);
    await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
    await expect(dialogo).toHaveCount(0);

    gravarRespostasSemeadas(fabriquinha.raiz, ["recomendada", "recomendada", "outra"]);

    await pagina.goto(`${fabriquinha.base}/demandas/I-212`);
    await pagina.getByLabel(/Motivo/).fill("falta o caso de erro");
    await pagina.getByRole("button", { name: "Reprovar planejamento" }).click();
    await expect(pagina.getByRole("button", { name: "Reprovar planejamento" })).toHaveCount(0);
    await pagina.goto(`${fabriquinha.base}/demandas/I-213`);
    await pagina.getByRole("button", { name: "Aprovar planejamento" }).click();
    await expect(pagina.getByRole("button", { name: "Aprovar planejamento" })).toHaveCount(0);

    await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
    const perguntas = await abrirAbaDoQueFoiMedidoNoUso(pagina, "Perguntas");
    await expect(perguntas.locator('tr[data-perguntas-da-etapa="planejar"]')).toHaveText(/Planejar\s*4\s*3 de 4/);
    const decisoes = await abrirAbaDoQueFoiMedidoNoUso(pagina, "Decisões");
    await expect(decisoes.locator('[data-gate="gate_planejamento"]')).toHaveText(
      /Aprovação do planejamento\s*50%\s*aprovadas sem mudança\s*1 de 2\s*Decisões suas\s*2\s*Reprovação\s*1\s*Ajuste na conversa\s*0\s*Resposta fora da recomendada\s*0\s*Nota abaixo de 5\s*0/,
    );
    await expect(decisoes).not.toContainText(/limiar|sugest/i);
  });
});
