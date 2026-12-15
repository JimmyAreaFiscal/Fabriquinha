import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });

test("o Auditor escolhe o harness do projeto, e um valor fora de pi e claude-code é recusado sem mudar o projeto (CA-2, CA-4)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  const repo = join(fabriquinha.raiz, "loja");
  git(repo, "remote", "set-url", "origin", "https://github.com/dono/loja.git");
  git(repo, "config", `url.${join(fabriquinha.raiz, "origin.git")}.insteadOf`, "https://github.com/dono/loja.git");
  const harnessGravado = () => {
    const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
    const { harness } = { ...banco.prepare("SELECT harness FROM projeto WHERE nome = 'loja'").get() };
    banco.close();
    return harness;
  };

  await pagina.goto(`${fabriquinha.base}/config?projeto=loja`);
  const harness = pagina.getByLabel("Harness");
  await expect(harness.locator("option")).toHaveText(["pi", "Claude Code"]);
  await expect(harness).toHaveValue("pi");

  await harness.selectOption("claude-code");
  await Promise.all([
    pagina.waitForResponse((r) => r.url().endsWith("/api/projetos/loja") && r.request().method() === "POST"),
    pagina.getByRole("button", { name: "Salvar projeto" }).click(),
  ]);
  await pagina.reload();
  await expect(pagina.getByLabel("Harness")).toHaveValue("claude-code");
  expect(harnessGravado()).toBe("claude-code");

  await pagina.getByLabel("Harness").evaluate((seletor: HTMLSelectElement) => {
    seletor.add(new Option("Codex", "codex", false, true));
  });
  await pagina.getByRole("button", { name: "Salvar projeto" }).click();
  await expect(pagina.getByLabel("Harness")).toHaveAttribute("aria-invalid", "true");
  await expect(pagina.locator(".campo", { has: pagina.getByLabel("Harness") }).locator(".msg-erro")).toBeVisible();
  expect(harnessGravado()).toBe("claude-code");
});
