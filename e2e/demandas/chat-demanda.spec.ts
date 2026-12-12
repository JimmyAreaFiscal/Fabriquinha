import { readdirSync, readFileSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { falharTicketEmExecucao } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { comPlanoSubmetido } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { comDemanda } from "../../src/modulos/ciclo_de_vida/processo/armazenamento/agregado_da_demanda.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";
import { abrirOChatDoPlanejamento, semearPlanejamentoComPi, semearTicketAberto } from "../demandas-apoio.ts";
import { PENDENCIAS_ESPERADAS, semearPendencias } from "../pendencias-apoio.ts";

/** O agente do `planejar` envia o plano: o plano validado entra no agregado da demanda, na mesma transação. */
const proporPlanoDoAgente = (banco: ReturnType<typeof abrirBancoDaFabriquinha>, plano: unknown) =>
  comDemanda(banco, "I-230", (ag) =>
    comPlanoSubmetido(ag, plano, { tipo: "agente", trabalho_id: "execucao-1" }, new Date().toISOString()),
  );

/** Mata o pi cujo diretório de trabalho está na raiz (a execução da demanda não grava o pgid). */
function matarPiDaRaiz(raiz: string): void {
  for (const pid of readdirSync("/proc").filter((p) => /^\d+$/.test(p))) {
    try {
      if (readlinkSync(`/proc/${pid}/cwd`).startsWith(join(raiz, "worktrees"))) process.kill(Number(pid), "SIGKILL");
    } catch {
      continue;
    }
  }
}

const semRolagemHorizontal = (pagina: Page) =>
  pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test("o planejamento pergunta, o Auditor responde no chat e o agente segue; link na página e prints", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  projeto(fabriquinha.raiz);
  semearPlanejamentoComPi(fabriquinha.raiz, "pergunte perguntar");
  await abrirOChatDoPlanejamento(pagina, fabriquinha);

  const barra = pagina.locator(".estado-sessao");
  await expect(barra.getByRole("link", { name: "I-230" })).toHaveAttribute("href", "/demandas/I-230");
  await expect(barra).toContainText("I-230.T1");
  await expect(barra).toContainText("Planejamento · interativa");
  await expect(barra.locator(".modelo")).toHaveText("claude-bridge / claude-sonnet-5-5");
  await expect(barra.getByRole("link", { name: "log" })).toHaveCount(0);
  await expect(barra.getByRole("button", { name: "Conversar sobre" })).toHaveCount(0);

  await expect(barra.locator(".pill")).toHaveText("aguarda você · diálogo");
  const dialogo = pagina.locator("form.dialogo-ext");
  await expect(dialogo).toContainText("Qual ordem os cupons devem ter?");
  await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
  const conversa = pagina.locator("[data-conversa]");
  await expect(conversa.locator(".msg.agente").last()).toHaveText(
    'Resposta do diálogo: {"value":"Validade mais próxima"}',
  );
  await expect(dialogo).toHaveCount(0);

  await expect(barra.locator(".pill")).toHaveText("aguarda você · conversa");
  const envio = pagina.getByRole("textbox", { name: "Mensagem" });
  await expect(pagina.getByRole("button", { name: /Anexar histórico|Concluir sessão/ })).toHaveCount(0);
  await envio.fill("   ");
  await envio.press("Enter");
  await expect(pagina.locator("[data-aviso]")).toHaveText("escreva a mensagem");
  await expect(conversa.locator(".msg.voce")).toHaveCount(0);
  await envio.fill("eco: então a validade vale");
  await envio.press("Enter");
  await expect(conversa.locator(".msg.voce").last()).toHaveText("eco: então a validade vale");
  await expect(conversa.locator(".msg.agente").last()).toHaveText("então a validade vale");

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

  const barra = pagina.locator(".estado-sessao");
  await expect(barra.locator(".pill")).toHaveText("rodando");
  await pagina.getByRole("button", { name: "Abortar" }).click();
  await expect(barra.locator(".pill")).not.toHaveText("rodando");

  const baixado = pagina.waitForEvent("download");
  await barra.getByRole("link", { name: "Exportar" }).click();
  const download = await baixado;
  expect(download.suggestedFilename()).toBe("historico-I-230.T1.md");
  const markdown = readFileSync(await download.path(), "utf8");
  expect(markdown).toContain("# Histórico da sessão I-230.T1");
  expect(markdown).toContain("Os testes esperam a");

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

  const barra = pagina.locator(".estado-sessao");
  await expect(barra.locator(".pill")).toHaveText("rodando");
  await pagina.getByRole("button", { name: "Abortar" }).click();
  await expect(barra.locator(".pill")).toHaveText("aguarda você · falha");
});

test("I-249: a reprovação do planejamento chega ao pi ocioso, na mesma sessão, sem erro no log", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanejamentoComPi(fabriquinha.raiz, "planeje");
  await abrirOChatDoPlanejamento(pagina, fabriquinha);
  const chat = pagina.url();
  const barra = pagina.locator(".estado-sessao");
  await expect(barra.locator(".pill")).toHaveText("aguarda você · conversa");

  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const plano = {
    demanda_id: "I-230",
    criterios: ["CA-1"],
    rodadas: [{ demanda_id: "I-230", rodada_id: 1, titulo: "r1", e2e: false, criterios: ["CA-1"], depende: [] }],
    tickets: [{ demanda_id: "I-230", ticket_id: 1, rodada_id: 1, titulo: "t1", descricao: "d" }],
  };
  proporPlanoDoAgente(banco, plano);
  banco.close();

  await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
  await pagina.getByLabel(/Motivo/).fill("falta o caso de erro");
  await pagina.getByRole("button", { name: "Reprovar planejamento" }).click();
  await expect(pagina.getByRole("button", { name: "Reprovar planejamento" })).toHaveCount(0);

  await pagina.goto(chat);
  const conversa = pagina.locator("[data-conversa]");
  await expect(conversa.locator(".msg.voce").last()).toContainText("falta o caso de erro");
  await expect(conversa.locator(".msg.agente")).toHaveCount(2);

  const leitura = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const { n } = leitura.prepare("SELECT COUNT(*) AS n FROM processo_do_trabalho").get() as { n: number };
  leitura.close();
  expect(n).toBe(1);
});

test("I-249: aprovar o planejamento encerra a execução e o pi da sessão", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearPlanejamentoComPi(fabriquinha.raiz, "planeje");
  await abrirOChatDoPlanejamento(pagina, fabriquinha);
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("aguarda você · conversa");

  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const plano = {
    demanda_id: "I-230",
    criterios: ["CA-1"],
    rodadas: [{ demanda_id: "I-230", rodada_id: 1, titulo: "r1", e2e: false, criterios: ["CA-1"], depende: [] }],
    tickets: [{ demanda_id: "I-230", ticket_id: 1, rodada_id: 1, titulo: "t1", descricao: "d" }],
  };
  proporPlanoDoAgente(banco, plano);
  banco.close();

  await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
  await pagina.getByRole("button", { name: "Aprovar planejamento" }).click();
  await expect(pagina.getByRole("button", { name: "Aprovar planejamento" })).toHaveCount(0);

  await expect(() => {
    const leitura = abrirBancoDaFabriquinha(fabriquinha.raiz);
    const { n } = leitura.prepare("SELECT COUNT(*) AS n FROM processo_do_trabalho WHERE fim IS NULL").get() as {
      n: number;
    };
    leitura.close();
    expect(n).toBe(0);
  }).toPass();
});

test("I-249: reprovar com o planejar Falhou o reabre e retoma a mesma sessão com o motivo", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanejamentoComPi(fabriquinha.raiz, "planeje");
  await abrirOChatDoPlanejamento(pagina, fabriquinha);
  const chat = pagina.url();
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("aguarda você · conversa");

  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const plano = {
    demanda_id: "I-230",
    criterios: ["CA-1"],
    rodadas: [{ demanda_id: "I-230", rodada_id: 1, titulo: "r1", e2e: false, criterios: ["CA-1"], depende: [] }],
    tickets: [{ demanda_id: "I-230", ticket_id: 1, rodada_id: 1, titulo: "t1", descricao: "d" }],
  };
  proporPlanoDoAgente(banco, plano);
  banco.close();

  matarPiDaRaiz(fabriquinha.raiz);
  await expect(() => {
    const leitura = abrirBancoDaFabriquinha(fabriquinha.raiz);
    const { n } = leitura.prepare("SELECT COUNT(*) AS n FROM processo_do_trabalho WHERE fim IS NULL").get() as {
      n: number;
    };
    leitura.close();
    expect(n).toBe(0);
  }).toPass();
  const reinicio = abrirBancoDaFabriquinha(fabriquinha.raiz);
  falharTicketEmExecucao(
    reinicio,
    { demanda_id: "I-230", ticket_id: 1 },
    {
      tipo: "falha_infraestrutura",
      causa: "servico_reiniciado",
      motivo: "serviço reiniciado",
    },
  );
  reinicio.close();

  await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
  await pagina.getByLabel(/Motivo/).fill("falta o caso de erro");
  await pagina.getByRole("button", { name: "Reprovar planejamento" }).click();
  await expect(pagina.getByRole("button", { name: "Reprovar planejamento" })).toHaveCount(0);

  await pagina.getByRole("button", { name: "Executar agora" }).click();
  await pagina.goto(chat);
  await expect(pagina.locator("[data-conversa] .msg.voce").last()).toContainText("falta o caso de erro");
  const leitura = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const { n } = leitura.prepare("SELECT COUNT(DISTINCT trabalho_id) AS n FROM processo_do_trabalho").get() as {
    n: number;
  };
  leitura.close();
  expect(n).toBe(1);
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

test("I-275: o chat de cada demanda do cenário mostra as Pendências dela, com o rótulo do gate do planejamento", async ({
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

    await pagina.goto(`${fabriquinha.base}/sessions/${sessao}`);
    const naPagina = pagina.locator(".pendencia-do-chat");
    await expect(naPagina).toHaveCount(esperadas.length);
    expect(
      await naPagina.evaluateAll((nos) =>
        nos.map((no) => ({ item: no.getAttribute("data-item"), tipo: no.getAttribute("data-tipo") })),
      ),
    ).toEqual(esperadas);
  }

  await pagina.goto(`${fabriquinha.base}/sessions/sessao-I-301`);
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("aguarda você · gate");
  await expect(pagina.locator("body")).not.toContainText("gate da demanda");
  await pagina.goto(`${fabriquinha.base}/sessions/sessao-I-302`);
  await expect(pagina.locator(".estado-sessao .pill")).toHaveText("aguarda você · falha");
});
