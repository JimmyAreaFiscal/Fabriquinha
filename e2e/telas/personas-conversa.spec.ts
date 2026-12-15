/**
 * Conversar com a persona (I-397): o botão da página dela abre o chat com uma sessão nova, sem demanda nem ticket, e o
 * nome da persona no topo; com a persona apagada e a página ainda aberta, a tela mostra o erro e nenhuma sessão nasce.
 */
import type { Page } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, test } from "../apoio.ts";

const DESENVOLVIMENTO = 1;

const cadastrarArquiteta = (pagina: Page): Promise<number> =>
  pagina.evaluate(async () => {
    const resposta = await fetch("/api/personas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nome: "Arquiteta",
        papel: "Desenha a solução antes de implementar",
        autor_git: { nome: "Arquiteta", email: "arquiteta@fabriquinha.local" },
        prompt_base: "Você é a Arquiteta: desenha antes de implementar.",
        modelo: { provedor: "claude-bridge", nome: "claude-opus-5-5" },
        effort: "high",
      }),
    });
    return ((await resposta.json()) as { id: number }).id;
  });

const sessoesDeConversa = (raiz: string) => {
  const banco = abrirBancoDaFabriquinha(raiz);
  const linhas = banco
    .prepare(
      "SELECT s.id, s.demanda_id, s.ticket_id, c.persona_id FROM trabalho_agentico s JOIN conversa_com_persona c ON c.trabalho_id = s.id",
    )
    .all();
  banco.close();
  return linhas.map(({ id, demanda_id, ticket_id, persona_id }) => ({ id, demanda_id, ticket_id, persona_id }));
};

test("CA-1: Conversar na página da persona abre o chat com uma sessão nova, sem demanda, com o nome dela no topo", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "Conversar" }).click();

  await expect(pagina).toHaveURL(/\/sessions\/[^/]+$/);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Desenvolvimento");
  const [sessao, ...outras] = sessoesDeConversa(fabriquinha.raiz);
  expect(outras).toEqual([]);
  expect(sessao).toEqual({
    id: decodeURIComponent(new URL(pagina.url()).pathname.slice("/sessions/".length)),
    demanda_id: null,
    ticket_id: null,
    persona_id: DESENVOLVIMENTO,
  });
  await expect(pagina.getByRole("link", { name: "Abrir a persona" })).toHaveAttribute(
    "href",
    `/personas/${String(DESENVOLVIMENTO)}`,
  );
  await expect(pagina.getByRole("link", { name: "Abrir a demanda" })).toHaveCount(0);
});

test("CA-7: Conversar com a persona apagada, com a página ainda aberta, mostra o erro e não cria sessão", async ({
  pagina,
  fabriquinha,
}) => {
  const arquiteta = await cadastrarArquiteta(pagina);
  await pagina.goto(`${fabriquinha.base}/personas/${String(arquiteta)}`);
  await expect(pagina.getByRole("heading", { level: 2, name: "Arquiteta" })).toBeVisible();
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.prepare("DELETE FROM persona WHERE id = ?").run(arquiteta);
  banco.close();

  await pagina.getByRole("button", { name: "Conversar" }).click();

  await expect(pagina.getByText(/a persona não existe/)).toBeVisible();
  await expect(pagina).toHaveURL(new RegExp(`/personas/${String(arquiteta)}$`));
  expect(sessoesDeConversa(fabriquinha.raiz)).toEqual([]);
});

test.describe("Aprendizados da conversa na aba Aprendizados", () => {
  const memoriaDaConversa = Array.from({ length: 40 }, (_, linha) => `linha ${String(linha + 1)} da memória`).join(
    "\n",
  );
  test.use({
    roteiroDoPi: [
      {
        escreve: { "memoria/memoria.md": memoriaDaConversa },
        cli: [
          [
            "memoria",
            "aprender",
            "--aprendizado",
            "ouvir o feedback antes de agir",
            "--justificativa",
            "o usuário pediu na conversa",
            "--texto",
            "memoria/memoria.md",
          ],
          [
            "memoria",
            "refletir",
            "--fato",
            "o usuário corrigiu o tom da resposta",
            "--resultado",
            "a resposta foi refeita",
            "--conclusao",
            "perguntar o tom antes de responder",
            "--justificativa",
            "evita retrabalho",
          ],
        ],
      },
    ],
  });

  test("CA-3, CA-4: o aprender e o refletir da conversa aparecem com a origem conversa e o id da sessão", async ({
    pagina,
    fabriquinha,
  }) => {
    await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
    await pagina.getByRole("button", { name: "Conversar" }).click();
    await expect(pagina).toHaveURL(/\/sessions\/[^/]+$/);
    const sessao = decodeURIComponent(new URL(pagina.url()).pathname.slice("/sessions/".length));

    await expect(async () => {
      await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
      await pagina.getByRole("tab", { name: "Aprendizados" }).click();
      await expect(pagina.locator("li.aprendizado-da-persona")).toHaveCount(2, { timeout: 1000 });
    }).toPass();

    const itens = pagina.locator("li.aprendizado-da-persona");
    await expect(itens).toHaveCount(2);
    await expect(itens.getByRole("link", { name: `conversa ${sessao}` })).toHaveCount(2);
    for (const ligacao of await itens.getByRole("link", { name: `conversa ${sessao}` }).all())
      await expect(ligacao).toHaveAttribute("href", `/sessions/${encodeURIComponent(sessao)}`);
    await expect(pagina.getByText("perguntar o tom antes de responder")).toBeVisible();
    await expect(pagina.locator('a[href^="/demandas/"]')).toHaveCount(0);
  });
});

test("CA-9: Encerrar a conversa no chat termina a execução e o token dela deixa de gravar na memória", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/personas/${String(DESENVOLVIMENTO)}`);
  await pagina.getByRole("button", { name: "Conversar" }).click();
  await expect(pagina).toHaveURL(/\/sessions\/[^/]+$/);
  const sessao = decodeURIComponent(new URL(pagina.url()).pathname.slice("/sessions/".length));
  const tokenDaConversa = "token-da-conversa-do-teste";
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco
    .prepare("UPDATE processo_do_trabalho SET hash_do_token = ? WHERE trabalho_id = ?")
    .run(createHash("sha256").update(tokenDaConversa).digest("hex"), sessao);

  await pagina.getByRole("button", { name: "Encerrar a conversa" }).click();

  await expect(pagina.getByText("Sessão terminada")).toBeVisible();
  await expect(pagina.getByRole("button", { name: "Encerrar a conversa" })).toHaveCount(0);
  const execucao = banco.prepare("SELECT fim FROM processo_do_trabalho WHERE trabalho_id = ?").get(sessao);
  banco.close();
  expect(execucao?.fim).not.toBeNull();
  const textoDaMemoria = join(fabriquinha.raiz, "texto-da-memoria.md");
  writeFileSync(textoDaMemoria, "# Memória\n");
  const saida = spawnSync(
    process.execPath,
    [
      join(import.meta.dirname, "../../pacote-pi/bin/fabriquinha"),
      ...["memoria", "aprender", "--aprendizado", "a", "--justificativa", "j", "--texto", textoDaMemoria],
    ],
    {
      env: { FABRIQUINHA_API: fabriquinha.base.replace("http://", ""), FABRIQUINHA_TOKEN: tokenDaConversa },
      encoding: "utf8",
    },
  );
  expect(saida.status).toBe(1);
  expect(saida.stderr).toMatch(/de execução encerrada/);
});
