/**
 * A previsão do fim da demanda: a página da demanda e o Início mostram o próximo gate e o encerramento previsto, o fim
 * sem previsão tem o motivo, e o cálculo guardado vale por dez minutos.
 */
import {
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
  gravarAgregadoPronto,
} from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { gravarAmostraDoHistorico } from "../../apoio-testes/cenarios/cenario_de_previsao.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";

const AMOSTRAS_POR_ETAPA = 3;

function semearHistorico(raiz: string, etapas: Record<string, { minutos: number; esperaNoGateEmMinutos?: number }>) {
  const banco = abrirBancoDaFabriquinha(raiz);
  for (const [etapa, { minutos, esperaNoGateEmMinutos }] of Object.entries(etapas))
    for (let amostra = 0; amostra < AMOSTRAS_POR_ETAPA; amostra++)
      gravarAmostraDoHistorico(banco, { projeto: "loja", etapa, minutos, esperaNoGateEmMinutos });
  banco.close();
}

function semearDemandaEmExecucao(raiz: string, id: string) {
  const banco = abrirBancoDaFabriquinha(raiz);
  const agregado = montarAgregadoDemanda(id, "em_execucao", {
    rodadas: [montarRodada(id, 1, "implementar")],
    tickets: [
      montarTicket(id, 1, "entender_e_desenhar", { estado: "concluido" }),
      montarTicket(id, 2, "planejar", { estado: "concluido" }),
      montarTicket(id, 3, "implementar", { rodada_id: 1 }),
    ],
  });
  gravarAgregadoPronto(banco, { ...agregado, demanda: { ...agregado.demanda, projeto: "loja" } });
  banco.close();
}

function semearDemandaEmEncerramento(raiz: string, id: string) {
  const banco = abrirBancoDaFabriquinha(raiz);
  const agregado = montarAgregadoDemanda(id, "encerrar_demanda", {
    tickets: [montarTicket(id, 1, "encerrar_demanda")],
  });
  gravarAgregadoPronto(banco, { ...agregado, demanda: { ...agregado.demanda, projeto: "loja" } });
  banco.close();
}

const HISTORICO_ATE_O_FIM = {
  implementar: { minutos: 20 },
  revisar_rodada: { minutos: 10 },
  encerrar_rodada: { minutos: 5, esperaNoGateEmMinutos: 15 },
  revisar_demanda: { minutos: 7 },
  encerrar_demanda: { minutos: 3 },
};

test("CA-1 e CA-4: a página e o Início mostram o gate e o fim previstos, e o cálculo guardado vale ao recarregar", async ({
  page,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearHistorico(fabriquinha.raiz, HISTORICO_ATE_O_FIM);
  semearDemandaEmExecucao(fabriquinha.raiz, "I-501");
  await page.goto(fabriquinha.link);
  await page.goto(`${fabriquinha.base}/demandas/I-501`);
  await expect(page.locator(".dm-previsao")).toHaveText(
    /^Próximo gate: gate_pr em ~35 min · por volta de \d{2}:\d{2}$/,
  );
  await expect(page.locator(".dm-previsao-fim")).toHaveText(/^Encerramento: ~1 h · por volta de \d{2}:\d{2}$/);
  await page.goto(fabriquinha.link);
  const linha = page.locator(".linha-previsao", { hasText: "I-501" });
  await expect(linha).toContainText(/gate_pr\s+~35 min · por volta de \d{2}:\d{2}/);
  await expect(linha.locator(".previsao-fim")).toHaveText(/^encerra ~1 h · por volta de \d{2}:\d{2}$/);
  const calculada = page.locator(".previsao-calculada");
  const horarioDoCalculo = await calculada.textContent();
  await page.reload();
  await expect(calculada).toHaveText(horarioDoCalculo ?? "");
});

test("CA-2 e CA-3: a demanda sem amostra de uma etapa até o fim fica sem previsão do fim, e a outra continua prevista", async ({
  page,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearHistorico(
    fabriquinha.raiz,
    Object.fromEntries(Object.entries(HISTORICO_ATE_O_FIM).filter(([etapa]) => etapa !== "revisar_demanda")),
  );
  semearDemandaEmExecucao(fabriquinha.raiz, "I-502");
  semearDemandaEmEncerramento(fabriquinha.raiz, "I-503");
  await page.goto(fabriquinha.link);
  await page.goto(`${fabriquinha.base}/demandas/I-502`);
  await expect(page.locator(".dm-previsao")).toContainText("Próximo gate: gate_pr em ~35 min");
  await expect(page.locator(".dm-previsao-fim")).toContainText("sem previsão");
  await expect(page.locator(".dm-previsao-fim")).toContainText("ainda não há histórico de alguma etapa");
  await page.goto(`${fabriquinha.base}/demandas/I-503`);
  await expect(page.locator(".dm-previsao-fim")).toHaveText(/^Encerramento: ~3 min · por volta de \d{2}:\d{2}$/);
});
