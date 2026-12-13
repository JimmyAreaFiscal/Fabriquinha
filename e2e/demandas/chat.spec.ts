import type { Page } from "@playwright/test";
import { expect, type Fabriquinha, projeto, test } from "../apoio.ts";
import { abrirOChatDaSessaoDeAjustes, semearPrDaRodada } from "../demandas-apoio.ts";

/** O chat da sessão de ajustes da I-215, que respondeu ao prompt e aguarda o Auditor; devolve a sessão. */
async function abrirConversa(pagina: Page, fabriquinha: Fabriquinha): Promise<string> {
  projeto(fabriquinha.raiz);
  semearPrDaRodada(fabriquinha.raiz);
  await abrirOChatDaSessaoDeAjustes(pagina, fabriquinha, "Exportar pedidos em CSV");
  return decodeURIComponent(new URL(pagina.url()).pathname.slice("/sessions/".length));
}

test("o campo Mensagem: só espaços não envia, Shift+Enter quebra a linha e o texto do agente é Markdown seguro", async ({
  pagina,
  fabriquinha,
}) => {
  await abrirConversa(pagina, fabriquinha);
  const conversa = pagina.locator("[data-conversa]");
  const mensagem = pagina.locator("form[data-envio]").getByRole("textbox", { name: "Mensagem" });
  await expect(conversa.locator(".msg")).toHaveText(["pronto"]);
  const envios: string[] = [];
  pagina.on("request", (r) => {
    if (r.method() === "POST" && r.url().endsWith("/mensagens")) envios.push(r.url());
  });

  await mensagem.fill("   ");
  await mensagem.press("Enter");
  await pagina.waitForTimeout(300);
  await expect(mensagem).toHaveValue("   ");
  await expect(conversa.locator(".msg")).toHaveCount(1);
  expect(envios).toHaveLength(0);

  await mensagem.fill("linha 1");
  await mensagem.press("Shift+Enter");
  await expect(mensagem).toHaveValue("linha 1\n");
  await pagina.waitForTimeout(300);
  await expect(conversa.locator(".msg")).toHaveCount(1);
  expect(envios).toHaveLength(0);

  await mensagem.fill("eco: **negrito** <script>window.invadido = 1</script>");
  await mensagem.press("Enter");
  const agente = conversa.locator(".msg.agente").last();
  await expect(agente).toHaveText("negrito <script>window.invadido = 1</script>");
  await expect(agente.locator("strong")).toHaveText("negrito");
  await expect(conversa.locator("script")).toHaveCount(0);
  expect(await pagina.evaluate(() => (window as { invadido?: number }).invadido)).toBeUndefined();
});

test("diálogo confirm cancelado; o mesmo diálogo respondido em outra aba avisa que não está pendente", async ({
  pagina,
  fabriquinha,
}) => {
  const sessao = await abrirConversa(pagina, fabriquinha);
  const conversa = pagina.locator("[data-conversa]");
  const mensagem = pagina.getByRole("textbox", { name: "Mensagem" });

  await mensagem.fill("pergunte confirm");
  await mensagem.press("Enter");
  const pergunta = conversa.locator(".pergunta-do-agente").last();
  await expect(pergunta).toContainText("Posso apagar o cache?");
  await expect(pergunta).toContainText("Os relatórios vão ficar lentos por uma hora.");
  const dialogo = pagina.locator("form.dialogo-ext");
  await expect(dialogo.getByRole("radio", { name: "Sim" })).toBeChecked();
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(conversa.locator(".msg.agente").last()).toHaveText('Resposta do diálogo: {"cancelled":true}');

  await mensagem.fill("pergunte select");
  await mensagem.press("Enter");
  await expect(pergunta).toHaveText("Qual ordem os cupons devem ter?");
  const segunda = await pagina.context().newPage();
  await segunda.addInitScript(() => {
    const Original = window.EventSource;
    window.EventSource = class extends Original {
      constructor(url: string | URL, opcoes?: EventSourceInit) {
        super(url, opcoes);
        let lidas = 0;
        this.addEventListener("message", (evento) => {
          if (++lidas > 1) evento.stopImmediatePropagation();
        });
      }
    };
  });
  await segunda.goto(`${fabriquinha.base}/sessions/${sessao}`);
  const dialogoDaSegunda = segunda.locator("form.dialogo-ext");
  await expect(segunda.locator("[data-conversa] .pergunta-do-agente")).toHaveText("Qual ordem os cupons devem ter?");
  await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
  await expect(dialogo).toHaveCount(0);
  await dialogoDaSegunda.getByRole("button", { name: "Validade mais próxima" }).click();
  await expect(segunda.locator("[data-aviso]")).toContainText("não está pendente");
  await expect(segunda).toHaveURL(`${fabriquinha.base}/sessions/${sessao}`);
});

/** Abre no chat da sessão de ajustes o `select` da `perguntar` (única ou múltipla) e devolve o diálogo e a última resposta do agente. */
async function perguntarNoChat(pagina: Page, fabriquinha: Fabriquinha, tipo: "perguntar" | "multipla") {
  await abrirConversa(pagina, fabriquinha);
  await pagina.getByRole("textbox", { name: "Mensagem" }).fill(`pergunte ${tipo}`);
  await pagina.getByRole("textbox", { name: "Mensagem" }).press("Enter");
  await expect(pagina.locator("[data-conversa] .pergunta-do-agente").last()).toHaveText(
    "Qual ordem os cupons devem ter?",
  );
  return {
    dialogo: pagina.locator("form.dialogo-ext"),
    resposta: pagina.locator("[data-conversa] .msg.agente").last(),
  };
}

test("perguntar: itens numerados e clicáveis, nada pré-marcado, a outra resposta na caixa e Cancelar (CA-1)", async ({
  pagina,
  fabriquinha,
}) => {
  const { dialogo } = await perguntarNoChat(pagina, fabriquinha, "perguntar");
  const itens = dialogo.locator(".opcao");
  await expect(itens.locator(".opcao-numero")).toHaveText(["1", "2"]);
  await expect(itens.locator(".opcao-rotulo")).toHaveText(["Maior desconto primeiro", "Validade mais próxima"]);
  await expect(itens.locator(".opcao-descricao")).toHaveText([
    "Ordem: Maior desconto primeiro",
    "Ordem: Validade mais próxima",
  ]);
  await expect(dialogo.locator("[aria-checked=true], :checked")).toHaveCount(0);
  await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeVisible();
  await expect(dialogo.getByRole("button", { name: "Responder" })).toBeVisible();
  await expect(dialogo.getByRole("textbox", { name: "Outros" })).toHaveAttribute(
    "placeholder",
    "Ou escreva outra resposta…",
  );
  await expect(pagina.getByRole("textbox", { name: "Mensagem" })).toHaveCount(0);
});

test("perguntar: o clique numa opção responde na hora, sem Responder (CA-2)", async ({ pagina, fabriquinha }) => {
  const { dialogo, resposta } = await perguntarNoChat(pagina, fabriquinha, "perguntar");
  await dialogo.getByRole("button", { name: "Validade mais próxima" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(resposta).toHaveText('Resposta do diálogo: {"value":"Validade mais próxima"}');
});

test("perguntar: a outra resposta escrita na caixa e Responder enviam o texto, sem opção escolhida (CA-3)", async ({
  pagina,
  fabriquinha,
}) => {
  const { dialogo, resposta } = await perguntarNoChat(pagina, fabriquinha, "perguntar");
  await dialogo.getByRole("textbox", { name: "Outros" }).fill("Por data de criação, só dos cupons ativos");
  await dialogo.getByRole("button", { name: "Responder" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(resposta).toHaveText('Resposta do diálogo: {"value":"Por data de criação, só dos cupons ativos"}');
});

test("perguntar: Responder com a caixa vazia não envia e o diálogo continua aberto (CA-4)", async ({
  pagina,
  fabriquinha,
}) => {
  const { dialogo, resposta } = await perguntarNoChat(pagina, fabriquinha, "perguntar");
  await dialogo.getByRole("button", { name: "Responder" }).click();
  await expect(dialogo.getByRole("textbox", { name: "Outros" })).toBeVisible();
  await expect(dialogo).toHaveCount(1);
  await expect(resposta).toHaveText("Preciso de uma resposta.");
});

test("perguntar: Cancelar fecha o diálogo e o agente recebe o cancelamento (CA-5)", async ({ pagina, fabriquinha }) => {
  const { dialogo, resposta } = await perguntarNoChat(pagina, fabriquinha, "perguntar");
  await dialogo.getByRole("button", { name: "Cancelar" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(resposta).toHaveText('Resposta do diálogo: {"cancelled":true}');
});

test("perguntar de múltipla escolha: marcar, a outra resposta e Responder enviam a lista (CA-6)", async ({
  pagina,
  fabriquinha,
}) => {
  const { dialogo, resposta } = await perguntarNoChat(pagina, fabriquinha, "multipla");
  await expect(dialogo.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await expect(dialogo.getByRole("button", { name: "Responder" })).toBeVisible();
  await dialogo.getByRole("checkbox", { name: /Maior desconto primeiro/ }).check();
  await dialogo.getByRole("textbox", { name: "Outros" }).fill("e desempate pelo código");
  await dialogo.getByRole("button", { name: "Responder" }).click();
  await expect(dialogo).toHaveCount(0);
  await expect(resposta).toContainText('["Maior desconto primeiro","e desempate pelo código"]');
});
