// Chat da sessão de ticket da demanda (I-239, CA-1 a CA-19) com o pi falso: a sessão de ajustes pergunta, o Auditor responde
// no chat e o agente segue; abortar, exportar e o link na página da demanda; prints a 1440 e 375 px sem rolagem
// horizontal. A sessão é a de ajustes da I-215, aberta pela reprovação do PR (demandas-apoio.ts).
import { readFileSync } from "node:fs";
import type { Page, TestInfo } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";
import {
  abrirOChatDaSessaoDeAjustes,
  abrirOChatDoPlanejamento,
  semearPlanejamentoComPi,
  semearPrDaRodada,
  semearTicketAberto,
} from "../demandas-apoio.ts";
import { PENDENCIAS_ESPERADAS, semearPendencias } from "../pendencias-apoio.ts";

const semRolagemHorizontal = (pagina: Page) =>
  pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("a sessão de ajustes pergunta, o Auditor responde no chat e o agente segue; link na página e prints", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  projeto(fabriquinha.raiz);
  semearPrDaRodada(fabriquinha.raiz);
  await abrirOChatDaSessaoDeAjustes(pagina, fabriquinha, "pergunte perguntar");

  // CA-1 e CA-6: demanda, ticket, etapa e modo, modelo e execução na barra; sem log, prompt nem Conversar sobre.
  const barra = pagina.locator(".estado-sessao");
  await expect(barra.getByRole("link", { name: "I-215" })).toHaveAttribute("href", "/demandas/I-215");
  await expect(barra).toContainText("I-215.T2");
  await expect(barra).toContainText("Sessão em aberto · interativa");
  await expect(barra.locator(".modelo")).toHaveText("anthropic / claude-opus-5-5");
  await expect(barra.getByRole("link", { name: "log" })).toHaveCount(0);
  await expect(barra.getByRole("button", { name: "Conversar sobre" })).toHaveCount(0);

  // CA-10 e CA-15: o agente pergunta; o clique na opção responde e o agente segue com ela.
  await expect(barra.locator(".pill")).toHaveText("aguarda você · diálogo");
  const dialogo = pagina.locator("form.dialogo-ext");
  await expect(dialogo).toContainText("Qual ordem os cupons devem ter?");
  await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
  const conversa = pagina.locator("[data-conversa]");
  await expect(conversa.locator(".msg.agente").last()).toHaveText(
    'Resposta do diálogo: {"value":"Validade mais próxima"}',
  );
  await expect(dialogo).toHaveCount(0);

  // CA-3, CA-8: a conversa espera o Auditor; a mensagem entra e o agente a recebe.
  await expect(barra.locator(".pill")).toHaveText("aguarda você · conversa");
  const envio = pagina.getByRole("textbox", { name: "Mensagem" });
  await expect(pagina.getByRole("button", { name: /Anexar histórico|Concluir sessão/ })).toHaveCount(0);
  // CA-9: vazio não entra na conversa.
  await envio.fill("   ");
  await envio.press("Enter");
  await expect(pagina.locator("[data-aviso]")).toHaveText("escreva a mensagem");
  await expect(conversa.locator(".msg.voce")).toHaveCount(0);
  await envio.fill("eco: então a validade vale");
  await envio.press("Enter");
  await expect(conversa.locator(".msg.voce").last()).toHaveText("eco: então a validade vale");
  await expect(conversa.locator(".msg.agente").last()).toHaveText("então a validade vale");

  // CA-18 e CA-19: barra, conversa e campo de envio inteiros, sem rolagem horizontal, a 1440 e a 375 px.
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await semRolagemHorizontal(pagina)).toBe(true);
    await expect(barra).toBeVisible();
    await expect(envio).toBeVisible();
    await fotografar(pagina, info, `chat-demanda-${String(largura)}`);
  }
});

test("abortar a execução em andamento e exportar o histórico em Markdown", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearPlanejamentoComPi(fabriquinha.raiz, "[ao vivo]");
  await abrirOChatDoPlanejamento(pagina, fabriquinha);

  // CA-2 e CA-11: rodando, o Abortar para a execução e a barra deixa de mostrar «rodando».
  const barra = pagina.locator(".estado-sessao");
  await expect(barra.locator(".pill")).toHaveText("rodando");
  await pagina.getByRole("button", { name: "Abortar" }).click();
  await expect(barra.locator(".pill")).not.toHaveText("rodando");

  // CA-13: o histórico baixado é o Markdown da sessão, nas mensagens da conversa.
  const baixado = pagina.waitForEvent("download");
  await barra.getByRole("link", { name: "Exportar" }).click();
  const download = await baixado;
  expect(download.suggestedFilename()).toBe("historico-I-230.T1.md");
  const markdown = readFileSync(await download.path(), "utf8");
  expect(markdown).toContain("# Histórico da sessão I-230.T1");
  expect(markdown).toContain("Os testes esperam a");

  // CA-7 e CA-14: sessão que não existe.
  await pagina.goto(`${fabriquinha.base}/sessions/inexistente`);
  await expect(pagina.locator("body")).toContainText("a sessão inexistente não existe");
});

test("abortar uma implementação autônoma tira a barra de «rodando» sem recarregar", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearTicketAberto(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.prepare("UPDATE demanda SET descricao = '[ao vivo]' WHERE id = 'I-216'").run();
  banco.close();
  await pagina.goto(`${fabriquinha.base}/demandas/I-216`);
  await pagina.getByRole("button", { name: "Executar agora" }).click();
  const ticket = pagina.locator(".dm-ticket", { hasText: "I-216.T1" });
  await expect(async () => {
    await pagina.reload();
    await expect(ticket.getByRole("link", { name: "chat →" })).toBeVisible();
  }).toPass();
  await ticket.getByRole("link", { name: "chat →" }).click();

  // CA-11: o fim da execução avisa o chat; a barra sai de «rodando» sem recarregar.
  const barra = pagina.locator(".estado-sessao");
  await expect(barra.locator(".pill")).toHaveText("rodando");
  await pagina.getByRole("button", { name: "Abortar" }).click();
  await expect(barra.locator(".pill")).toHaveText("aguarda você · falha");
});

const demandaDoItem = (item: string): string => /^I-\d+/.exec(item)?.[0] ?? item;

/**
 * Uma sessão já encerrada para cada demanda do cenário das Pendências, que não traz sessão: a I-301 e a I-303 ganham o
 * ticket de que a sessão precisa (o planejar aberto e o de ajustes concluído, que não geram Pendência) e só a I-301
 * é interativa, para o chat dela mostrar o gate; as outras são autônomas e não somam diálogo ao cenário.
 */
function semearUmaSessaoPorDemanda(raiz: string): Map<string, string> {
  const banco = abrirBancoDaFabriquinha(raiz);
  const instante = "2026-10-11T12:00:00.000Z";
  const ticket = banco.prepare(
    `INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em, rodada_id)
     VALUES (?, 1, ?, ?, ?, ?)`,
  );
  ticket.run("I-301", "planejar", "aberto", instante, null);
  ticket.run("I-303", "ajustar_resultado", "concluido", instante, 1);
  const sessaoDe = new Map<string, string>();
  for (const { item } of PENDENCIAS_ESPERADAS) {
    const demanda = demandaDoItem(item);
    const sessao = `sessao-${demanda}`;
    sessaoDe.set(demanda, sessao);
    banco
      .prepare(
        "INSERT INTO trabalho_agentico (id, demanda_id, ticket_id, modo, conversa_referencia) VALUES (?, ?, 1, ?, 'c1')",
      )
      .run(sessao, demanda, demanda === "I-301" ? "interativo" : "autonomo");
    banco
      .prepare("INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES (?, ?, ?, ?, 0)")
      .run(`execucao-${demanda}`, sessao, instante, instante);
  }
  banco.close();
  return sessaoDe;
}

test("I-275: o chat de cada demanda do cenário mostra as Pendências dela, com o gate do planejamento fora da sessão", async ({
  pagina,
  fabriquinha,
}) => {
  semearPendencias(fabriquinha.raiz);
  const sessaoDe = semearUmaSessaoPorDemanda(fabriquinha.raiz);

  for (const [demanda, sessao] of sessaoDe) {
    const cabecalho = await pagina.request.get(`${fabriquinha.base}/api/sessoes/${sessao}`);
    const { pendencias } = (await cabecalho.json()) as { pendencias: { item: string; tipo: string }[] };
    const esperadas = PENDENCIAS_ESPERADAS.filter((p) => demandaDoItem(p.item) === demanda);
    expect(pendencias.map(({ item, tipo }) => ({ item, tipo }))).toEqual(esperadas);

    // A mesma lista, vista na página da sessão (o evento "estado" ao vivo redesenha a mesma barra).
    await pagina.goto(`${fabriquinha.base}/sessions/${sessao}`);
    const naPagina = pagina.locator(".pendencia-do-chat");
    await expect(naPagina).toHaveCount(esperadas.length);
    expect(
      await naPagina.evaluateAll((nos) =>
        nos.map((no) => ({ item: no.getAttribute("data-item"), tipo: no.getAttribute("data-tipo") })),
      ),
    ).toEqual(esperadas);
  }

  // A sessão do planejamento no gate já terminou: o gate é da demanda, não dela; o bloqueio tem o rótulo da falha.
  await pagina.goto(`${fabriquinha.base}/sessions/sessao-I-301`);
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("terminada");
  await expect(pagina.locator("body")).not.toContainText("gate da demanda");
  await pagina.goto(`${fabriquinha.base}/sessions/sessao-I-302`);
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("aguarda você · falha");
});
