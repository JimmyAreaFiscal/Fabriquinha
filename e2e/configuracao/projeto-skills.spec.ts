import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { registrarProjeto } from "../../apoio-testes/demandas_de_teste.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();

const skillMd = (nome: string, descricao: string): string =>
  `---\nname: ${nome}\ndescription: ${descricao}\n---\n\nCorpo da skill ${nome}.\n`;

function pastaComSkill(pasta: string, nome: string, descricao: string): string {
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "SKILL.md"), skillMd(nome, descricao));
  return pasta;
}

function repositorioComRevisaoSql(raiz: string): string {
  const repo = join(raiz, "repo-de-skills");
  pastaComSkill(join(repo, "skills", "revisao-sql"), "revisao-sql", "Revisa SQL antes do merge");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", "-A");
  git(repo, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "-m", "skills");
  return repo;
}

function cadastrarProjetoB(raiz: string): void {
  const repo = join(raiz, "padaria");
  mkdirSync(repo);
  git(repo, "init", "-q", "-b", "main");
  const banco = abrirBancoDaFabriquinha(raiz);
  registrarProjeto(banco, {
    nome: "padaria",
    raiz_git: realpathSync(repo),
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "padaria",
  });
  banco.close();
}

async function chamarApi<T>(pagina: Page, metodo: string, caminho: string, corpo?: object): Promise<T> {
  const resposta = await pagina.evaluate(
    async ({ metodo: method, caminho: url, corpo: body }) => {
      const r = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: r.status, json: (await r.json()) as unknown };
    },
    { metodo, caminho, corpo },
  );
  expect(resposta.status).toBeLessThan(300);
  return resposta.json as T;
}

async function semearCatalogoEPadraoGlobal(pagina: Page, raiz: string, base: string): Promise<void> {
  const url = repositorioComRevisaoSql(raiz);
  const pasta = pastaComSkill(join(raiz, "estilo-da-casa"), "estilo-da-casa", "Estilo do time");
  await pagina.goto(`${base}/skills`);
  await chamarApi(pagina, "POST", "/api/skills", {
    origem: { tipo: "git", url, ref: "main", caminho: "skills/revisao-sql" },
  });
  await chamarApi(pagina, "POST", "/api/skills", { origem: { tipo: "pasta", caminho: pasta } });
  const { etapas } = await chamarApi<{ etapas: Record<string, string[]> }>(pagina, "GET", "/api/skills/atribuicoes");
  await chamarApi(pagina, "PUT", "/api/skills/atribuicoes", {
    etapas: { ...etapas, implementar: [...(etapas.implementar ?? []), "revisao-sql"] },
  });
}

const grupoDeSkills = (pagina: Page) => pagina.locator("form[data-skills-projeto]");
const skillEmImplementar = (pagina: Page, nome: string) =>
  grupoDeSkills(pagina).locator(`[data-etapa-skills="implementar"] li:has(input[data-skill="${nome}"])`);
const ajustarImplementar = (pagina: Page) =>
  grupoDeSkills(pagina).getByRole("button", { name: "Ajustar as skills de Implementação" });
const chipsDeImplementar = (pagina: Page) =>
  grupoDeSkills(pagina).locator('[data-etapa-skills="implementar"] .skills-da-etapa .chip-da-skill');

test("o ajuste do projeto parte do padrão global, retira e acrescenta em implementar, persiste e não vaza para outro projeto (CA-11, CA-12)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  cadastrarProjetoB(fabriquinha.raiz);
  await semearCatalogoEPadraoGlobal(pagina, fabriquinha.raiz, fabriquinha.base);

  await pagina.goto(`${fabriquinha.base}/projects/loja/sdlc`);
  await expect(chipsDeImplementar(pagina)).toHaveText(["revisao-sql"]);
  await expect(chipsDeImplementar(pagina)).toHaveClass([/skill-do-padrao/]);
  const herdada = skillEmImplementar(pagina, "revisao-sql");
  await expect(herdada).toBeHidden();
  await ajustarImplementar(pagina).click();
  await expect(ajustarImplementar(pagina)).toHaveAttribute("aria-expanded", "true");
  await expect(herdada.getByRole("checkbox")).toBeChecked();
  await expect(herdada).toHaveAttribute("data-situacao", "herdada do padrão global");
  await expect(herdada).toContainText("herdada do padrão global");
  await expect(skillEmImplementar(pagina, "estilo-da-casa").getByRole("checkbox")).not.toBeChecked();

  await herdada.getByRole("checkbox").uncheck();
  await skillEmImplementar(pagina, "estilo-da-casa").getByRole("checkbox").check();
  await grupoDeSkills(pagina).getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.locator("[data-etapas-e-agentes]").getByRole("status")).toHaveText("Skills salvas.");
  await expect(ajustarImplementar(pagina)).toHaveAttribute("aria-expanded", "false");
  await expect(chipsDeImplementar(pagina)).toHaveText(["estilo-da-casa"]);
  await expect(chipsDeImplementar(pagina)).toHaveClass([/skill-do-projeto/]);

  await pagina.reload();
  await ajustarImplementar(pagina).click();
  const retirada = skillEmImplementar(pagina, "revisao-sql");
  await expect(retirada.getByRole("checkbox")).not.toBeChecked();
  await expect(retirada).toHaveAttribute("data-situacao", "retirada");
  const acrescentada = skillEmImplementar(pagina, "estilo-da-casa");
  await expect(acrescentada.getByRole("checkbox")).toBeChecked();
  await expect(acrescentada).toHaveAttribute("data-situacao", "acrescentada");

  await pagina.goto(`${fabriquinha.base}/projects/padaria/sdlc`);
  await ajustarImplementar(pagina).click();
  const doOutroProjeto = skillEmImplementar(pagina, "revisao-sql");
  await expect(doOutroProjeto.getByRole("checkbox")).toBeChecked();
  await expect(doOutroProjeto).toHaveAttribute("data-situacao", "herdada do padrão global");
  await expect(skillEmImplementar(pagina, "estilo-da-casa").getByRole("checkbox")).not.toBeChecked();
});

test("a skill embutida em planejar aparece marcada, sem controle de retirar, com a dica (CA-13)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/projects/loja/sdlc`);
  const celula = grupoDeSkills(pagina).getByLabel("artefato-plano em planejar");
  await expect(celula).toBeChecked();
  await expect(celula).toBeDisabled();
  await expect(celula).toHaveAttribute("title", "embutida e obrigatória");
  await expect(
    grupoDeSkills(pagina).locator('[data-etapa-skills="planejar"] li:has(input[data-skill="artefato-plano"])'),
  ).toContainText("embutida e obrigatória");
});

test("fechar o ajuste sem salvar descarta o que foi marcado, e só um ajuste fica aberto por vez", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  await semearCatalogoEPadraoGlobal(pagina, fabriquinha.raiz, fabriquinha.base);
  await pagina.goto(`${fabriquinha.base}/projects/loja/sdlc`);
  const ajustar = (rotulo: string) =>
    grupoDeSkills(pagina).getByRole("button", { name: `Ajustar as skills de ${rotulo}` });
  const caixa = grupoDeSkills(pagina).getByLabel("estilo-da-casa em implementar");
  await ajustar("Implementação").click();
  await expect(caixa).not.toBeChecked();
  await caixa.check();
  await ajustar("Planejamento").click();
  await expect(ajustar("Implementação")).toHaveAttribute("aria-expanded", "false");
  await expect(ajustar("Planejamento")).toHaveAttribute("aria-expanded", "true");
  await expect(grupoDeSkills(pagina).locator(".ajuste-da-etapa:not([hidden])")).toHaveCount(1);
  await ajustar("Implementação").click();
  await expect(caixa).not.toBeChecked();
  await expect(ajustar("Implementação")).toBeFocused();
});
