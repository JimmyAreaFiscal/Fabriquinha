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

const METODOS_DE_PARTIDA = [
  { skill: "metodo-planejar", etapa: "Planejamento" },
  { skill: "metodo-implementar", etapa: "Implementação" },
  { skill: "metodo-encerrar-rodada", etapa: "Encerramento da rodada" },
  { skill: "metodo-ajustar-resultado", etapa: "Sessão em aberto" },
  { skill: "metodo-resolver-conflito", etapa: "Resolução de conflito" },
] as const;

const METODOS_FORA_DO_PADRAO = ["metodo-revisar-rodada", "metodo-revisar-demanda"] as const;

const ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE = ["Implementação", "Sessão em aberto"];

const SKILLS_DA_EQUIPE = [
  { skill: "tdd", etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  { skill: "diagnosticar-bug", etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  { skill: "simplificar-o-diff", etapas: ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE },
  { skill: "verificar-antes-de-concluir", etapas: [...ETAPAS_DE_IMPLEMENTACAO_E_AJUSTE, "Resolução de conflito"] },
  { skill: "resolver-conflito", etapas: ["Resolução de conflito"] },
  { skill: "revisar-rodada", etapas: ["Revisão da rodada"] },
  { skill: "revisar-demanda", etapas: ["Revisão da demanda"] },
] as const;

const itemDaSkill = (pagina: Page, nome: string) => pagina.locator(`[data-secao="lista"] [data-skill="${nome}"]`);
const itensDaLista = (pagina: Page) => pagina.locator('[data-secao="lista"] [data-skill]');
const detalhe = (pagina: Page) => pagina.locator('[data-secao="detalhe"]');
const detalheDaOrigem = (pagina: Page) => detalhe(pagina).locator(".skills-origem-detalhe");

async function escolher(pagina: Page, nome: string): Promise<void> {
  await itemDaSkill(pagina, nome).click();
  await expect(detalhe(pagina).locator("header h2")).toHaveText(nome);
}

async function abrirNovaSkill(pagina: Page, modo: "Escrever aqui" | "Do Git" | "De uma pasta"): Promise<void> {
  await pagina.getByRole("button", { name: "Nova skill" }).click();
  await detalhe(pagina).getByRole("tab", { name: modo }).click();
}

test("a lista mostra nome, descrição e origem de cada skill; o detalhe mostra a versão, só a de conteúdo edita e a embutida fica travada na etapa (CA-1, CA-10)", async ({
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

  const embutida = itemDaSkill(pagina, "artefato-plano");
  await expect(embutida.locator(".skills-selo")).toHaveText("embutida");
  await expect(embutida.locator(".skills-item-descricao")).not.toHaveText("—");
  await escolher(pagina, "artefato-plano");
  await expect(detalhe(pagina)).toContainText("Embutida no pacote");
  await expect(detalheDaOrigem(pagina)).toHaveText(/^[0-9a-f]{12}$/);
  await expect(detalhe(pagina).getByRole("button", { name: "Editar" })).toBeDisabled();
  await expect(detalhe(pagina)).toContainText("Embutidas não podem ser editadas");
  await expect(detalhe(pagina).getByRole("tab", { name: /^Versões/ })).toHaveCount(0);

  await expect(itemDaSkill(pagina, "revisao-sql").locator(".skills-selo")).toHaveText("git");
  await expect(itemDaSkill(pagina, "revisao-sql")).toContainText("Revisa SQL antes do merge");
  await escolher(pagina, "revisao-sql");
  await expect(detalhe(pagina)).toContainText("Instalada do Git");
  await expect(detalheDaOrigem(pagina)).toHaveText(`${url} · main · skills/revisao-sql · ${commit.slice(0, 7)}`);
  await expect(detalhe(pagina).getByRole("button", { name: "Editar" })).toBeDisabled();

  await expect(itemDaSkill(pagina, "estilo-da-casa").locator(".skills-selo")).toHaveText("pasta");
  await expect(itemDaSkill(pagina, "estilo-da-casa")).toContainText("Estilo do time");
  await escolher(pagina, "estilo-da-casa");
  await expect(detalhe(pagina)).toContainText("Instalada de pasta");
  await expect(detalheDaOrigem(pagina)).toHaveText(new RegExp(`^${pasta} · [0-9a-f]{12}$`));

  await expect(itemDaSkill(pagina, "checklist-pr").locator(".skills-selo")).toHaveText("criada aqui");
  await expect(itemDaSkill(pagina, "checklist-pr")).toContainText("Checklist de PR revisado");
  await escolher(pagina, "checklist-pr");
  await expect(detalhe(pagina)).toContainText("Criada aqui");
  await expect(detalheDaOrigem(pagina)).toHaveText("versão 2");
  await expect(detalhe(pagina).getByRole("button", { name: "Editar" })).toBeEnabled();
  await expect(detalhe(pagina).locator("[data-conteudo]")).toContainText("Corpo da skill checklist-pr.");
  await expect(detalhe(pagina).getByRole("tab", { name: "Versões (2)" })).toBeVisible();

  await pagina.getByRole("tab", { name: /^Instaladas/ }).click();
  await expect(itensDaLista(pagina)).toHaveCount(
    3 + METODOS_DE_PARTIDA.length + METODOS_FORA_DO_PADRAO.length + SKILLS_DA_EQUIPE.length,
  );
  await pagina.getByRole("tab", { name: /^Embutidas/ }).click();
  await expect(itemDaSkill(pagina, "revisao-sql")).toHaveCount(0);
  await expect(itemDaSkill(pagina, "artefato-plano")).toBeVisible();

  await escolher(pagina, "artefato-plano");
  await detalhe(pagina)
    .getByRole("tab", { name: /^Onde é usada/ })
    .click();
  await expect(detalhe(pagina).locator("[data-uso]")).toContainText("vem com a etapa · não sai");
  await detalhe(pagina).getByRole("button", { name: "Atribuir" }).click();
  const janela = pagina.getByRole("dialog", { name: "Atribuir skill" });
  const planejamento = janela.getByRole("checkbox", { name: /Planejamento/ });
  await expect(planejamento).toBeChecked();
  await expect(planejamento).toBeDisabled();
  await expect(janela.locator("label", { hasText: "Planejamento" })).toContainText("vem com a etapa");
  await expect(janela.getByRole("button", { name: "Salvar" })).toHaveCount(0);
  await janela.getByRole("button", { name: "Fechar" }).first().click();
  await expect(janela).toBeHidden();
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
  await expect(itemDaSkill(pagina, "artefato-plano")).toBeVisible();
  const antes = await itensDaLista(pagina).count();
  await abrirNovaSkill(pagina, "Do Git");
  const formulario = pagina.locator('form[data-instalar="git"]');

  await formulario.getByLabel("URL").fill(url);
  await formulario.getByLabel("Ref").fill("main");
  await formulario.getByLabel("Caminho").fill("skills/sem-descricao");
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(formulario.getByRole("alert")).toHaveText("SKILL.md sem description");
  await expect(formulario.getByLabel("URL")).toHaveValue(url);
  await expect(formulario.getByLabel("Ref")).toHaveValue("main");
  await expect(formulario.getByLabel("Caminho")).toHaveValue("skills/sem-descricao");
  await expect(itensDaLista(pagina)).toHaveCount(antes);

  await formulario.getByLabel("Caminho").fill("skills/revisao-sql");
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(detalhe(pagina).locator("header h2")).toHaveText("revisao-sql");
  await expect(detalhe(pagina).getByRole("status")).toHaveText("Skill instalada.");
  await expect(detalhe(pagina)).toContainText("Instalada do Git");
  await expect(detalheDaOrigem(pagina)).toContainText(commit.slice(0, 7));
  await expect(itemDaSkill(pagina, "revisao-sql")).toHaveAttribute("aria-current", "true");
  await expect(itensDaLista(pagina)).toHaveCount(antes + 1);
  expect(await pagina.evaluate(() => (window as unknown as { semRecarga?: boolean }).semRecarga)).toBe(true);
});

test("instala por pasta do host; pasta inexistente mostra o erro ao lado e a lista não muda (CA-4, CA-5)", async ({
  pagina,
  fabriquinha,
}) => {
  const pasta = pastaComSkill(join(fabriquinha.raiz, "estilo-da-casa"), "estilo-da-casa", "Estilo do time");
  const inexistente = join(fabriquinha.raiz, "nao-existe");
  await pagina.goto(`${fabriquinha.base}/skills`);
  await expect(itemDaSkill(pagina, "artefato-plano")).toBeVisible();
  const antes = await itensDaLista(pagina).count();
  await abrirNovaSkill(pagina, "De uma pasta");
  const formulario = pagina.locator('form[data-instalar="pasta"]');

  await formulario.getByLabel("Caminho da pasta no host").fill(inexistente);
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(formulario.getByRole("alert")).toHaveText(`pasta não encontrada: ${inexistente}`);
  await expect(formulario.getByLabel("Caminho da pasta no host")).toHaveValue(inexistente);
  await expect(itensDaLista(pagina)).toHaveCount(antes);

  await formulario.getByLabel("Caminho da pasta no host").fill(pasta);
  await formulario.getByRole("button", { name: "Instalar" }).click();
  await expect(detalhe(pagina).locator("header h2")).toHaveText("estilo-da-casa");
  await expect(detalhe(pagina)).toContainText("Instalada de pasta");
  await expect(detalheDaOrigem(pagina)).toContainText(pasta);
  await expect(itensDaLista(pagina)).toHaveCount(antes + 1);
});

test("cria a skill de conteúdo, edita com histórico e preserva o texto quando a validação falha (CA-6, CA-7, CA-8)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  await expect(itemDaSkill(pagina, "artefato-plano")).toBeVisible();
  await abrirNovaSkill(pagina, "Escrever aqui");
  const nova = pagina.locator('form[data-editor="nova"]');
  await nova.getByLabel("SKILL.md").fill(skillMd("checklist-pr", "Checklist de PR"));
  await nova.getByRole("button", { name: "Criar skill" }).click();
  await expect(detalhe(pagina).locator("header h2")).toHaveText("checklist-pr");
  await expect(detalhe(pagina).getByRole("status")).toHaveText("Versão 1 salva.");
  await expect(itemDaSkill(pagina, "checklist-pr").locator(".skills-selo")).toHaveText("criada aqui");
  await expect(detalheDaOrigem(pagina)).toHaveText("versão 1");

  const editor = pagina.locator('form[data-editor="versao"]');
  const texto = editor.getByLabel("SKILL.md");
  await detalhe(pagina).getByRole("button", { name: "Editar" }).click();
  await expect(texto).toHaveValue(skillMd("checklist-pr", "Checklist de PR"));
  await editor.getByRole("button", { name: "Cancelar" }).click();
  await expect(editor).toHaveCount(0);

  await detalhe(pagina).getByRole("button", { name: "Editar" }).click();
  await texto.fill(skillMd("checklist-pr", "Checklist de PR revisado"));
  await editor.getByRole("button", { name: "Salvar versão 2" }).click();
  await expect(detalhe(pagina).getByRole("status")).toHaveText("Versão 2 salva.");
  await expect(detalheDaOrigem(pagina)).toHaveText("versão 2");
  await expect(itemDaSkill(pagina, "checklist-pr")).toContainText("Checklist de PR revisado");
  await detalhe(pagina).getByRole("tab", { name: "Versões (2)" }).click();
  const versoes = detalhe(pagina).locator("[data-historico] li");
  await expect(versoes).toHaveCount(2);
  await expect(versoes.nth(0)).toContainText("v2");
  await expect(versoes.nth(0)).toContainText("atual");
  await expect(versoes.nth(1)).toContainText("v1");
  await expect(versoes.nth(0).locator("time")).toHaveText(/\d{2}\/\d{2}\/\d{2,4}/);
  await expect(versoes.nth(1).locator("time")).toHaveText(/\d{2}\/\d{2}\/\d{2,4}/);

  const semDescricao = skillMd("checklist-pr", undefined);
  await detalhe(pagina).getByRole("button", { name: "Editar" }).click();
  await texto.fill(semDescricao);
  await editor.getByRole("button", { name: "Salvar versão 3" }).click();
  await expect(editor.getByRole("alert")).toHaveText("SKILL.md sem description");
  await expect(texto).toHaveValue(semDescricao);
  await expect(detalheDaOrigem(pagina)).toHaveText("versão 2");
  await expect(detalhe(pagina).getByRole("tab", { name: "Versões (2)" })).toBeVisible();
});

test("o padrão global marcado em implementar sobrevive ao recarregamento (CA-9)", async ({ pagina, fabriquinha }) => {
  const { url } = repositorioDeSkills(fabriquinha.raiz);
  await semear(pagina, { tipo: "git", url, ref: "main", caminho: "skills/revisao-sql" });
  await pagina.goto(`${fabriquinha.base}/skills`);
  await escolher(pagina, "revisao-sql");
  await expect(detalhe(pagina).getByRole("tab", { name: "Onde é usada (0)" })).toBeVisible();
  await detalhe(pagina).getByRole("button", { name: "Atribuir" }).click();
  const janela = pagina.getByRole("dialog", { name: "Atribuir skill" });
  const implementacao = janela.getByRole("checkbox", { name: "Implementação" });
  await expect(implementacao).not.toBeChecked();

  await implementacao.check();
  await janela.getByRole("button", { name: "Salvar" }).click();
  await expect(janela).toBeHidden();
  await expect(detalhe(pagina).getByRole("status")).toHaveText("Atribuição salva.");
  await expect(detalhe(pagina).getByRole("tab", { name: "Onde é usada (1)" })).toBeVisible();

  await pagina.reload();
  await escolher(pagina, "revisao-sql");
  await detalhe(pagina).getByRole("tab", { name: "Onde é usada (1)" }).click();
  await expect(detalhe(pagina).locator("[data-uso]")).toContainText("Implementação");
  await expect(detalhe(pagina).locator("[data-uso]")).toContainText("padrão global · todos os projetos");
  await detalhe(pagina).getByRole("button", { name: "Atribuir" }).click();
  await expect(janela.getByRole("checkbox", { name: "Implementação" })).toBeChecked();
});

test("a Fabriquinha nova traz as skills de método de origem conteúdo, cada uma no padrão global da sua etapa (I-384 CA-2)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  for (const { skill, etapa } of METODOS_DE_PARTIDA) {
    await expect(itemDaSkill(pagina, skill).locator(".skills-selo")).toHaveText("criada aqui");
    await escolher(pagina, skill);
    await expect(detalhe(pagina)).toContainText("Criada aqui");
    await detalhe(pagina)
      .getByRole("tab", { name: /^Onde é usada/ })
      .click();
    const uso = detalhe(pagina).locator("[data-uso] .skills-uso-linha");
    await expect(uso).toHaveCount(1);
    await expect(uso).toContainText(etapa);
    await expect(uso).toContainText("padrão global · todos os projetos");
  }
});

test("a Fabriquinha nova traz as sete skills da equipe na versão 1, cada uma no padrão global das suas etapas, e as metodo-revisar instaladas fora do padrão (I-391 CA-1, CA-2)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  for (const { skill, etapas } of SKILLS_DA_EQUIPE) {
    await expect(itemDaSkill(pagina, skill).locator(".skills-selo")).toHaveText("criada aqui");
    await escolher(pagina, skill);
    await expect(detalheDaOrigem(pagina)).toHaveText("versão 1");
    await detalhe(pagina)
      .getByRole("tab", { name: /^Onde é usada/ })
      .click();
    const uso = detalhe(pagina).locator("[data-uso] .skills-uso-linha");
    await expect(uso).toHaveCount(etapas.length);
    for (const etapa of etapas) await expect(detalhe(pagina).locator("[data-uso]")).toContainText(etapa);
  }
  for (const skill of METODOS_FORA_DO_PADRAO) {
    await expect(itemDaSkill(pagina, skill).locator(".skills-selo")).toHaveText("criada aqui");
    await escolher(pagina, skill);
    await expect(detalhe(pagina).getByRole("tab", { name: "Onde é usada (0)" })).toBeVisible();
  }
});

test("o texto de revisar-rodada e de revisar-demanda traz a decisão por último, os defeitos e a espera sem sleep fixo (I-391 CA-8, CA-9)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  await escolher(pagina, "revisar-rodada");
  const rodada = detalhe(pagina).locator("[data-conteudo]");
  await expect(rodada).toContainText("registre a decisão como último passo");
  await expect(rodada).toContainText("uma correção por ticket corretivo");
  await expect(rodada).toContainText("--defeitos <json|->");
  await expect(rodada).toContainText("criterio (CA-n)");
  await expect(rodada).toContainText("Defeito de qualidade vai sem criterio");
  await expect(rodada).toContainText("espere num único comando");
  await expect(rodada).toContainText("nunca com sleep fixo");
  await escolher(pagina, "revisar-demanda");
  const demanda = detalhe(pagina).locator("[data-conteudo]");
  await expect(demanda).toContainText("registre a decisão como último passo");
  await expect(demanda).toContainText("o plano de correção da demanda e a lista de defeitos");
  await expect(demanda).toContainText("espere num único comando");
  await expect(demanda).toContainText("nunca com sleep fixo");
});

test("retirar a artefato-comprovacao-criterios da revisar_rodada é recusado como embutida e obrigatória (CA-5)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/skills`);
  await escolher(pagina, "artefato-comprovacao-criterios");
  await detalhe(pagina).getByRole("button", { name: "Atribuir" }).click();
  const revisao = pagina
    .getByRole("dialog", { name: "Atribuir skill" })
    .getByRole("checkbox", { name: "Revisão da rodada" });
  await expect(revisao).toBeChecked();
  await expect(revisao).toBeDisabled();

  const resposta = await pagina.evaluate(async () => {
    const r = await fetch("/api/skills/atribuicoes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ etapas: { revisar_rodada: ["artefato-explicacao-fitness"] } }),
    });
    return { status: r.status, corpo: (await r.json()) as { erro: string } };
  });
  expect(resposta.status).toBe(409);
  expect(resposta.corpo.erro).toBe("artefato-comprovacao-criterios é embutida e obrigatória na etapa revisar_rodada");
});
