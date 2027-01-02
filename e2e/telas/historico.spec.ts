import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, projeto, test } from "../apoio.ts";

const S1 = "9c2e0000-0000-4000-8000-000000000001";
const S2 = "55f00000-0000-4000-8000-000000000002";

/** O agora do navegador, fixo: 12/10/2026 às 15:00, no fuso local (o do serviço e o do navegador). */
const AGORA = new Date(2026, 9, 12, 15, 0);
const instante = (minutosAtras: number) => new Date(AGORA.getTime() - minutosAtras * 60_000).toISOString();

/** A conversa da sessão no JSONL do pi: o prompt, uma ferramenta e a última resposta do agente. */
function conversa(raiz: string, sessao: string, ultima: string): void {
  const dir = join(raiz, "sessoes");
  mkdirSync(dir, { recursive: true });
  const agente = { role: "assistant", provider: "anthropic", model: "claude-opus-5-5", stopReason: "stop" };
  const mensagens = [
    { role: "user", content: "desenhe a solução" },
    { ...agente, content: [{ type: "toolCall", id: "t1", name: "bash", arguments: { command: "npm test" } }] },
    {
      role: "toolResult",
      toolCallId: "t1",
      content: [{ type: "text", text: Array.from({ length: 12 }, (_, i) => `suite ${String(i + 1)}: ok`).join("\n") }],
    },
    { ...agente, content: [{ type: "text", text: ultima }] },
  ];
  writeFileSync(
    join(dir, `2026-10-12T00-00-00-000Z_${sessao}.jsonl`),
    mensagens.map((message, i) => JSON.stringify({ type: "message", timestamp: instante(30 - i), message })).join("\n"),
  );
}

/**
 * Duas sessões de planejamento terminadas: a da I-1, hoje às 14:55, que levou 22 min; e a da I-2, ontem às 13:00, que
 * falhou e foi refeita.
 */
function semear(raiz: string): void {
  const [fim1, fim2] = [instante(5), instante(26 * 60)];
  projeto(
    raiz,
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES
       ('I-1', 'loja', 'Board por fase', 'funcionalidade', 'd', 'planejar', '${instante(3000)}', 'f', 's', 1, 'fabriquinha/I-1'),
       ('I-2', 'loja', 'Timeout no checkout', 'problema', 'd', 'planejar', '${instante(3000)}', 'f', 's', 1, 'fabriquinha/I-2');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
     INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES
       ('I-1', 1, 'planejar', 'concluido', '${fim1}'),
       ('I-2', 1, 'planejar', 'concluido', '${fim2}');
     INSERT INTO trabalho_agentico VALUES ('${S1}', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'c1'), ('${S2}', 'ticket', 'I-2.T1', 'I-2', 'autonomo', 'c2');
     INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, modelo_provedor, modelo_nome) VALUES
       ('x1', '${S1}', '${instante(27)}', '${fim1}', 0, 'anthropic', 'claude-opus-5-5'),
       ('x2', '${S2}', '${instante(26 * 60 + 30)}', '${fim2}', 1, NULL, NULL);`,
  );
  conversa(raiz, S1, "Planejamento submetido: **4 evidências**, 3 tickets propostos.");
  conversa(raiz, S2, "Tempo esgotado.");
}

test("filtra por demanda, projeto e etapa, e clicar numa linha abre a sessão", async ({ pagina, fabriquinha }) => {
  semear(fabriquinha.raiz);
  await pagina.clock.setFixedTime(AGORA);
  await pagina.goto(`${fabriquinha.base}/history`);
  await expect(pagina).toHaveTitle("Histórico · Fabriquinha");
  const contagem = pagina.locator("[data-contagem]");
  await expect(contagem).toHaveText("2 sessões terminadas · a mais recente primeiro");

  await expect(pagina.locator(".dia h2")).toHaveText(["Hoje", "Ontem"]);
  const linhas = pagina.locator("a.linha-do-historico");
  await expect(linhas.nth(0)).toHaveText("14:55I-1.T1Board por fasePlanejamento");
  await expect(linhas.nth(1)).toHaveText("13:00I-2.T1Timeout no checkoutPlanejamento");
  await expect(pagina.getByRole("complementary", { name: "Prévia da sessão" })).toHaveCount(0);

  const busca = pagina.getByRole("textbox", { name: "Demanda" });
  await busca.fill("I-2");
  await expect(contagem).toHaveText("1 sessão terminada · a mais recente primeiro");
  await expect(linhas).toHaveText([/Timeout no checkout/]);
  await busca.fill("");
  await expect(contagem).toHaveText("2 sessões terminadas · a mais recente primeiro");
  await busca.fill("1");
  await expect(linhas).toHaveText([/Board por fase/]);
  await busca.fill("");
  await expect(linhas).toHaveCount(2);

  await pagina.getByRole("combobox", { name: "Etapa" }).selectOption("implementar");
  await expect(pagina.getByText("Nenhuma sessão com esses filtros.")).toBeVisible();
  await pagina.getByRole("combobox", { name: "Etapa" }).selectOption("");
  await pagina.getByRole("combobox", { name: "Projeto" }).selectOption("loja");
  await expect(linhas).toHaveCount(2);

  await expect(linhas.nth(0)).toHaveAttribute("href", `/sessions/${S1}`);
  await linhas.nth(0).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/sessions/${S1}`);
  await expect(pagina).toHaveTitle("Chat · Fabriquinha");
});

test("o endereço do ticket fica inteiro, sem encostar no título, a 1440 e 375 px (CA-7)", async ({
  pagina,
  fabriquinha,
}, info) => {
  const fim = instante(5);
  projeto(
    fabriquinha.raiz,
    `INSERT INTO demanda (id, projeto, titulo, tipo, descricao, estado, estado_alterado_em, criada_por_ferramenta, criada_por_sessao, enviada, branch) VALUES
       ('I-1', 'loja', 'Board por fase', 'funcionalidade', 'd', 'concluida', '${fim}', 'f', 's', 1, 'fabriquinha/I-1'),
       ('I-247', 'loja', 'Remover o fluxo legado de issues, tickets e execuções da Fabriquinha', 'funcionalidade', 'd', 'concluida', '${fim}', 'f', 's', 1, 'fabriquinha/I-247');
    INSERT INTO processo_demanda (demanda_id, estado, estado_alterado_em, branch) SELECT id, estado, estado_alterado_em, branch FROM demanda WHERE estado IS NOT NULL AND id NOT IN (SELECT demanda_id FROM processo_demanda);
     INSERT INTO ticket_demanda (demanda_id, ticket_id, etapa, estado, estado_alterado_em) VALUES
       ('I-1', 1, 'planejar', 'concluido', '${fim}'),
       ('I-247', 18, 'implementar', 'concluido', '${fim}');
     INSERT INTO trabalho_agentico VALUES ('${S1}', 'ticket', 'I-1.T1', 'I-1', 'autonomo', 'c1'), ('${S2}', 'ticket', 'I-247.T18', 'I-247', 'autonomo', 'c2');
     INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
       ('x1', '${S1}', '${instante(20)}', '${fim}', 0),
       ('x2', '${S2}', '${instante(10)}', '${fim}', 0);`,
  );
  await pagina.clock.setFixedTime(AGORA);
  await pagina.goto(`${fabriquinha.base}/history`);
  const linhas = pagina.locator("a.linha-do-historico");
  await expect(linhas).toHaveCount(2);
  await expect(linhas.locator(".id")).toHaveText(["I-247.T18", "I-1.T1"]);

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    const medidas = await linhas.evaluateAll((botoes) =>
      botoes.map((b) => {
        const [endereco, titulo] = [b.querySelector(".id"), b.querySelector(".titulo")] as [HTMLElement, HTMLElement];
        return {
          enderecoDireita: endereco.getBoundingClientRect().right,
          enderecoVisivel: endereco.getBoundingClientRect().width > 0,
          enderecoCortado: endereco.scrollWidth > endereco.clientWidth,
          tituloEsquerda: titulo.getBoundingClientRect().left,
          tituloComReticencias: getComputedStyle(titulo).textOverflow === "ellipsis",
        };
      }),
    );
    for (const m of medidas) {
      expect(m.enderecoVisivel, `${String(largura)} px`).toBe(true);
      expect(m.enderecoCortado, `${String(largura)} px`).toBe(false);
      expect(m.tituloEsquerda - m.enderecoDireita, `${String(largura)} px`).toBeGreaterThanOrEqual(8);
      expect(m.tituloComReticencias).toBe(true);
    }
    expect(new Set(medidas.map((m) => m.tituloEsquerda)).size, `${String(largura)} px`).toBe(1);
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await pagina.screenshot({ path: info.outputPath(`historico-${String(largura)}.png`), fullPage: true });
  }
});
