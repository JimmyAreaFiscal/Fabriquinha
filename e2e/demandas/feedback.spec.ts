/**
 * Feedback do Auditor à persona autora (I-349): enviado no commit da página da demanda, aparece pendente na página da
 * persona, chega ao `pendentes.md` do ticket lançado, se edita e o link leva à âncora do commit.
 */
import type { Locator, Page } from "@playwright/test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { type Fabriquinha, expect, projeto, test } from "../apoio.ts";
import { semearTicketAberto } from "../demandas-apoio.ts";

const PERSONA_PADRAO_DO_IMPLEMENTAR = 4;
const SHA_DO_COMMIT = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";
const FEEDBACK = "mensagens de commit no imperativo";
const FEEDBACK_EDITADO = "mensagens de commit curtas e no imperativo";
const roteiroDoPiParado: PassoPi[] = [{ termina: "trava" }];

function semearCommitDaPersonaQueImplementa(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco
    .prepare(
      "INSERT INTO commit_ticket_demanda (sha, demanda_id, ticket_id, mensagem, em, persona_id) VALUES (?, 'I-216', 1, 'm', ?, ?)",
    )
    .run(SHA_DO_COMMIT, new Date().toISOString(), PERSONA_PADRAO_DO_IMPLEMENTAR);
  banco.close();
}

function pendentesDasExecucoes(raiz: string): string[] {
  const pasta = join(raiz, "execucoes");
  if (!existsSync(pasta)) return [];
  return readdirSync(pasta)
    .map((execucao) => join(pasta, execucao, "memoria", "pendentes.md"))
    .filter((caminho) => existsSync(caminho))
    .map((caminho) => readFileSync(caminho, "utf8"));
}

async function lancarTicket({ base }: Fabriquinha, pagina: Page, ticket: string): Promise<void> {
  await pagina.goto(`${base}/demandas/I-216`);
  const linha = pagina.locator(".dm-ticket", { hasText: `I-216.${ticket}` });
  await linha.getByRole("button", { name: "Executar agora" }).click();
  await expect(linha).toContainText(/Sessão pi ativa|Em execução \(sistema\)/);
}

async function abrirFeedbacksDaPersona(pagina: Page, { base }: Fabriquinha): Promise<Locator> {
  await pagina.goto(`${base}/personas/${String(PERSONA_PADRAO_DO_IMPLEMENTAR)}`);
  await pagina.getByRole("tab", { name: "Feedbacks" }).click();
  return pagina.locator(".entradas-da-memoria > li");
}

async function enviarFeedbackNoCommit(pagina: Page, { raiz, base }: Fabriquinha): Promise<void> {
  projeto(raiz);
  semearTicketAberto(raiz);
  semearCommitDaPersonaQueImplementa(raiz);
  await pagina.goto(`${base}/demandas/I-216`);
  const commit = pagina.locator(".dm-feedback[data-artefato-tipo='commit']");
  await commit.getByRole("button", { name: "Feedback", exact: true }).click();
  await commit.getByRole("button", { name: "Enviar" }).click();
  await expect(commit.locator(".msg-erro")).not.toBeEmpty();
  await expect(commit.locator(".dm-feedback-entrada")).toHaveCount(0);
  await commit.getByLabel("Feedback à persona").fill(FEEDBACK);
  await commit.getByRole("button", { name: "Enviar" }).click();
  await expect(commit.locator(".dm-feedback-entrada")).toContainText(FEEDBACK);
}

test.describe("I-349 feedback à persona autora", () => {
  test.use({ roteiroDoPi: roteiroDoPiParado });

  test("o feedback no commit fica pendente na persona, chega ao pendentes.md do ticket lançado e o link leva à âncora (CA-1, CA-5, CA-7, CA-8)", async ({
    pagina,
    fabriquinha,
  }) => {
    await enviarFeedbackNoCommit(pagina, fabriquinha);
    const feedbacks = await abrirFeedbacksDaPersona(pagina, fabriquinha);
    await expect(feedbacks).toHaveCount(1);
    await expect(feedbacks.first()).toContainText("Pendente");
    await expect(feedbacks.first()).toContainText(FEEDBACK);

    await lancarTicket(fabriquinha, pagina, "T1");
    await expect.poll(() => pendentesDasExecucoes(fabriquinha.raiz).join("\n")).toContain(FEEDBACK);

    await (await abrirFeedbacksDaPersona(pagina, fabriquinha)).first().getByRole("link").click();
    await expect(pagina).toHaveURL(/\/demandas\/I-216#artefato-commit-/);
    await expect(pagina.locator(".dm-feedback[data-artefato-tipo='commit']")).toBeInViewport();
  });

  test("o feedback editado na página da persona chega com o texto novo ao pendentes.md do ticket seguinte (CA-6)", async ({
    pagina,
    fabriquinha,
  }) => {
    await enviarFeedbackNoCommit(pagina, fabriquinha);
    const pendente = (await abrirFeedbacksDaPersona(pagina, fabriquinha)).first();
    await pendente.getByRole("button", { name: "Editar" }).click();
    await pendente.getByLabel("Feedback à persona").fill(FEEDBACK_EDITADO);
    await pendente.getByRole("button", { name: "Salvar" }).click();
    await expect(pendente.locator("pre")).toHaveText(FEEDBACK_EDITADO);

    await lancarTicket(fabriquinha, pagina, "T1");
    await expect.poll(() => pendentesDasExecucoes(fabriquinha.raiz).join("\n")).toContain(FEEDBACK_EDITADO);
    expect(pendentesDasExecucoes(fabriquinha.raiz).join("\n")).not.toContain(`: ${FEEDBACK}\n`);
  });
});
