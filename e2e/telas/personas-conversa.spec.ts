/**
 * Conversar com a persona (I-397): o botão da página dela abre o chat com uma sessão nova, sem demanda nem ticket, e o
 * nome da persona no topo; com a persona apagada e a página ainda aberta, a tela mostra o erro e nenhuma sessão nasce.
 */
import type { Page } from "@playwright/test";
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
