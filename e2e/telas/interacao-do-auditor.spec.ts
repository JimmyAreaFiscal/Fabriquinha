import type { Page } from "@playwright/test";
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { registrarEventoDeInteracao } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";
import { abrirAbaDosDetalhesDoMes } from "../metricas-apoio.ts";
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

const linhaDaTabela = (pagina: Page, tabela: string, inicio: RegExp) =>
  pagina.getByRole("region", { name: tabela }).getByRole("row").filter({ hasText: inicio });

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

test("CA-14: sem nenhum evento, cada taxa da seção Interação do Auditor mostra sem dados, e não 0%", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/metrics`);
  await abrirAbaDosDetalhesDoMes(pagina, "Interação do Auditor");
  const porEtapa = pagina.getByRole("region", { name: "Perguntas por Etapa" });
  const porGate = pagina.getByRole("region", { name: "Decisões por Gate" });
  await expect(porEtapa.locator("tbody tr")).toHaveCount(9);
  await expect(porGate.locator("tbody tr")).toHaveCount(3);
  await expect(porEtapa.getByText("sem dados", { exact: true })).toHaveCount(9);
  await expect(porGate.getByText("sem dados", { exact: true })).toHaveCount(3);
  await expect(porEtapa).not.toContainText("%");
  await expect(porGate).not.toContainText("%");
});

test.describe("pergunta recomendada respondida no chat e gates decididos", () => {
  test.use({ roteiroDoPi: roteiroComPerguntaRecomendada });

  test("CA-1, CA-7, CA-13: as taxas nas Métricas contam a resposta recomendada e a aprovação sem mudança", async ({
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

    await pagina.goto(`${fabriquinha.base}/metrics`);
    await abrirAbaDosDetalhesDoMes(pagina, "Interação do Auditor");
    await expect(linhaDaTabela(pagina, "Perguntas por Etapa", /^Planejar/)).toHaveText(/Planejar\s*75% \(3 de 4\)/);
    await expect(linhaDaTabela(pagina, "Decisões por Gate", /^gate_planejamento/)).toHaveText(
      /gate_planejamento\s*2\s*50% \(1 de 2\)\s*1\s*0\s*0\s*0/,
    );
    await expect(pagina.getByRole("region", { name: "Decisões por Gate" })).not.toContainText(/limiar|sugest/i);
  });
});
