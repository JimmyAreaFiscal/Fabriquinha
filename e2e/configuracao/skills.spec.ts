import type { Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "../apoio.ts";

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" }).toString().trim();

const skillMd = (nome: string, descricao: string | undefined): string =>
  `---\nname: ${nome}\n${descricao === undefined ? "" : `description: ${descricao}\n`}---\n\nCorpo da skill ${nome}.\n`;

function pastaComSkill(pasta: string, nome: string, descricao: string | undefined): string {
  mkdirSync(pasta, { recursive: true });
  writeFileSync(join(pasta, "SKILL.md"), skillMd(nome, descricao));
  return pasta;
}

/** Repositório Git local, com `skills/revisao-sql` válida e `skills/sem-descricao` sem `description`; devolve o commit. */
function repositorioDeSkills(raiz: string): { url: string; commit: string } {
  const repo = join(raiz, "repo-de-skills");
  pastaComSkill(join(repo, "skills", "revisao-sql"), "revisao-sql", "Revisa SQL antes do merge");
  pastaComSkill(join(repo, "skills", "sem-descricao"), "sem-descricao", undefined);
  git(repo, "init", "-q", "-b", "main");
  git(repo, "add", "-A");
  git(repo, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "-m", "skills");
  return { url: repo, commit: git(repo, "rev-parse", "HEAD") };
}

async function chamarApi(pagina: Page, metodo: string, caminho: string, corpo: object): Promise<void> {
  const status = await pagina.evaluate(
    async ({ metodo: method, caminho: url, corpo: body }) =>
      (await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }))
        .status,
    { metodo, caminho, corpo },
  );
  expect(status).toBeLessThan(300);
}

const semear = (pagina: Page, origem: object): Promise<void> => chamarApi(pagina, "POST", "/api/skills", { origem });

const linhaDaSkill = (pagina: Page, nome: string) => pagina.locator(`[data-secao="catalogo"] tr[data-skill="${nome}"]`);

test("o catálogo lista nome, descrição, origem e versão de cada skill, e as embutidas não têm Editar; a grade trava a embutida (CA-1, CA-10)", async ({
  pagina,
  fabriquinha,
}) => {
  const { url, commit } = repositorioDeSkills(fabriquinha.raiz);
  const pasta = pastaComSkill(join(fabriquinha.raiz, "estilo-da-casa"), "estilo-da-casa", "Estilo do time");
  await semear(pagina, { tipo: "git", url, ref: "main", caminho: "skills/revisao-sql" });
  await semear(pagina, { tipo: "pasta", caminho: pasta });
  const conteudo = skillMd("checklist-pr", "Checklist de PR");
  await semear(pagina, { tipo: "conteudo", conteudo });
  await chamarApi(pagina, "PUT", "/api/skills/checklist-pr", {
    conteudo: conteudo.replace("Checklist de PR", "Checklist de PR revisado"),
  });

  await pagina.goto(`${fabriquinha.base}/config`);
  await pagina.getByRole("link", { name: "Skills", exact: true }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/skills`);

  const embutida = linhaDaSkill(pagina, "artefato-plano");
  await expect(embutida).toContainText("Embutida");
  await expect(embutida.locator("td").nth(1)).not.toHaveText("—");
  await expect(embutida.locator("td").nth(3)).toHaveText(/^[0-9a-f]{12}$/);
  await expect(embutida.getByRole("button", { name: "Editar" })).toHaveCount(0);

  const doGit = linhaDaSkill(pagina, "revisao-sql");
  await expect(doGit).toContainText("Git");
  await expect(doGit.locator("td").nth(1)).toHaveText("Revisa SQL antes do merge");
  await expect(doGit.locator("td").nth(3)).toHaveText(commit.slice(0, 7));
  await expect(doGit.getByRole("button", { name: "Editar" })).toHaveCount(0);

  const daPasta = linhaDaSkill(pagina, "estilo-da-casa");
  await expect(daPasta).toContainText("Pasta");
  await expect(daPasta.locator("td").nth(1)).toHaveText("Estilo do time");
  await expect(daPasta).toContainText(pasta);
  await expect(daPasta.locator("td").nth(3)).toHaveText(/^[0-9a-f]{12}$/);

  const doConteudo = linhaDaSkill(pagina, "checklist-pr");
  await expect(doConteudo).toContainText("Conteúdo");
  await expect(doConteudo).toContainText("Checklist de PR revisado");
  await expect(doConteudo.locator("td").nth(3)).toHaveText("versão 2");
  await expect(doConteudo.getByRole("button", { name: "Editar" })).toBeVisible();

  const celula = pagina.getByLabel("artefato-plano em planejar");
  await expect(celula).toBeChecked();
  await expect(celula).toBeDisabled();
  await expect(celula).toHaveAttribute("title", "embutida e obrigatória");
});

test("instala por Git sem recarregar a página; o SKILL.md sem description mostra o erro ao lado e mantém os campos (CA-2, CA-3)", async ({
  pagina,
  fabriquinha,
}) => {
  const { url, commit } = repositorioDeSkills(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/skills`);
  await pagina.evaluate(() => {
    (window as unknown as { semRecarga: boolean }).semRecarga = true;
  });
  const formulario = pagina.locator('form[data-instalar="git"]');
  const linhas = pagina.locator('[data-secao="catalogo"] tbody tr');
  await expect(linhaDaSkill(pagina, "artefato-plano")).toBeVisible();
  const antes = await linhas.count();

  await formulario.getByLabel("URL").fill(url);
  await formulario.getByLabel("Ref").fill("main");
  await formulario.getByLabel("Caminho").fill("skills/sem-descricao");
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(formulario.getByRole("alert")).toHaveText("SKILL.md sem description");
  await expect(formulario.getByLabel("URL")).toHaveValue(url);
  await expect(formulario.getByLabel("Ref")).toHaveValue("main");
  await expect(formulario.getByLabel("Caminho")).toHaveValue("skills/sem-descricao");
  await expect(linhas).toHaveCount(antes);

  await formulario.getByLabel("Caminho").fill("skills/revisao-sql");
  await formulario.getByRole("button", { name: "Instalar" }).click();
  const instalada = linhaDaSkill(pagina, "revisao-sql");
  await expect(instalada).toContainText("Git");
  await expect(instalada.locator("td").nth(3)).toHaveText(commit.slice(0, 7));
  await expect(linhas).toHaveCount(antes + 1);
  expect(await pagina.evaluate(() => (window as unknown as { semRecarga?: boolean }).semRecarga)).toBe(true);
});

test("instala por pasta do host; pasta inexistente mostra o erro ao lado e a lista não muda (CA-4, CA-5)", async ({
  pagina,
  fabriquinha,
}) => {
  const pasta = pastaComSkill(join(fabriquinha.raiz, "estilo-da-casa"), "estilo-da-casa", "Estilo do time");
  const inexistente = join(fabriquinha.raiz, "nao-existe");
  await pagina.goto(`${fabriquinha.base}/skills`);
  const formulario = pagina.locator('form[data-instalar="pasta"]');
  const linhas = pagina.locator('[data-secao="catalogo"] tbody tr');
  await expect(linhaDaSkill(pagina, "artefato-plano")).toBeVisible();
  const antes = await linhas.count();

  await formulario.getByLabel("Caminho da pasta no host").fill(inexistente);
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(formulario.getByRole("alert")).toHaveText(`pasta não encontrada: ${inexistente}`);
  await expect(formulario.getByLabel("Caminho da pasta no host")).toHaveValue(inexistente);
  await expect(linhas).toHaveCount(antes);

  await formulario.getByLabel("Caminho da pasta no host").fill(pasta);
  await formulario.getByRole("button", { name: "Instalar" }).click();
  const instalada = linhaDaSkill(pagina, "estilo-da-casa");
  await expect(instalada).toContainText("Pasta");
  await expect(instalada).toContainText(pasta);
  await expect(linhas).toHaveCount(antes + 1);
});

test("cria a skill de conteúdo, edita com histórico e preserva o texto quando a validação falha (CA-6, CA-7, CA-8)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  const editor = pagina.locator("form[data-editor]");
  const texto = editor.getByLabel("SKILL.md");

  await pagina.getByRole("button", { name: "Nova skill" }).click();
  await texto.fill(skillMd("checklist-pr", "Checklist de PR"));
  await editor.getByRole("button", { name: "Salvar" }).click();
  const linha = linhaDaSkill(pagina, "checklist-pr");
  await expect(linha).toContainText("Conteúdo");
  await expect(linha.locator("td").nth(3)).toHaveText("versão 1");

  await editor.getByRole("button", { name: "Fechar" }).click();
  await expect(editor).toHaveCount(0);
  await linha.getByRole("button", { name: "Editar" }).click();
  await expect(texto).toHaveValue(skillMd("checklist-pr", "Checklist de PR"));
  const editado = skillMd("checklist-pr", "Checklist de PR revisado");
  await texto.fill(editado);
  await editor.getByRole("button", { name: "Salvar" }).click();
  await expect(linha.locator("td").nth(3)).toHaveText("versão 2");
  await expect(editor.locator("[data-historico] li")).toHaveCount(2);
  await expect(editor.locator("[data-historico] li").nth(0)).toContainText("versão 1");
  await expect(editor.locator("[data-historico] li").nth(1)).toContainText("versão 2");
  await expect(editor.locator("[data-historico] li time")).toHaveCount(2);
  await expect(editor.locator("[data-historico] li").nth(0).locator("time")).toHaveText(/\d{2}\/\d{2}\/\d{2,4}/);
  await expect(editor.locator("[data-historico] li").nth(1).locator("time")).toHaveText(/\d{2}\/\d{2}\/\d{2,4}/);

  const semDescricao = skillMd("checklist-pr", undefined);
  await texto.fill(semDescricao);
  await editor.getByRole("button", { name: "Salvar" }).click();
  await expect(editor.getByRole("alert")).toHaveText("SKILL.md sem description");
  await expect(texto).toHaveValue(semDescricao);
  await expect(linha.locator("td").nth(3)).toHaveText("versão 2");
  await expect(editor.locator("[data-historico] li")).toHaveCount(2);
});

test("o padrão global marcado em implementar sobrevive ao recarregamento (CA-9)", async ({ pagina, fabriquinha }) => {
  const { url } = repositorioDeSkills(fabriquinha.raiz);
  await semear(pagina, { tipo: "git", url, ref: "main", caminho: "skills/revisao-sql" });
  await pagina.goto(`${fabriquinha.base}/skills`);
  const marca = pagina.getByLabel("revisao-sql em implementar");
  await expect(marca).not.toBeChecked();

  await marca.check();
  await pagina.locator("form[data-grade]").getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.locator("form[data-grade]").getByRole("status")).toHaveText("Padrão global salvo.");

  await pagina.reload();
  await expect(pagina.getByLabel("revisao-sql em implementar")).toBeChecked();
});
