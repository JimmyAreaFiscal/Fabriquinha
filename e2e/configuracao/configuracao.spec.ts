import type { Page, TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { inserirAmbienteAlocado, liberarAmbiente } from "../../apoio-testes/falsos/ambiente_falso.ts";
import { lerNomeDaInstancia } from "../../src/modulos/ambiente/sandboxes/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { salvarConfiguracaoDoAmbiente } from "../../src/shared/armazenamento/configuracao_do_ambiente.ts";
import { ConfiguracaoDoAmbiente } from "../../src/shared/nucleo/configuracao_do_ambiente.ts";
import { expect, fotografar, projeto, test } from "../apoio.ts";

const TABELA_DE_MODELOS = [
  "provider  model  context  max-out  thinking  images",
  "claude-bridge  claude-opus-5-5  200K  64K  yes  yes",
  "claude-bridge  claude-sonnet-5-5  200K  64K  yes  yes",
  "github-copilot  gpt-5  200K  64K  yes  yes",
]
  .join("\n")
  .concat("\n");

test.use({ roteiroDoPi: [{ marcas: true, listaDeModelos: { tabela: TABELA_DE_MODELOS } }] });

const git = (cwd: string, ...args: string[]) => execFileSync("git", args, { cwd, stdio: "pipe" });

async function selectsDaGradeComTextoCortado(pagina: Page): Promise<string[]> {
  return pagina.evaluate(() => {
    const canvas = document.createElement("canvas").getContext("2d");
    if (!canvas) throw new Error("canvas indisponível");
    return [...document.querySelectorAll<HTMLSelectElement>(".modelos-grade select")].flatMap((select) => {
      const estilo = getComputedStyle(select);
      canvas.font = estilo.font;
      const larguraUtil = select.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
      const textoEscolhido = select.selectedOptions[0]?.textContent ?? "";
      return canvas.measureText(textoEscolhido).width > larguraUtil
        ? [`${select.getAttribute("aria-label") ?? ""}: "${textoEscolhido}" em ${String(larguraUtil)}px`]
        : [];
    });
  });
}

async function gradeDeAlocacaoEstourada(pagina: Page): Promise<boolean> {
  return pagina.evaluate(() => {
    const grade = document.querySelector<HTMLElement>(".modelos-grade");
    const cartao = grade?.closest<HTMLElement>(".grupo");
    if (!grade || !cartao) throw new Error("grade de alocação fora de um cartão");
    const limiteDoCartao = cartao.getBoundingClientRect().right;
    const estourouGrade = grade.scrollWidth > grade.clientWidth;
    const selectFora = [...grade.querySelectorAll("select")].some(
      (select) => select.getBoundingClientRect().right > limiteDoCartao,
    );
    return estourouGrade || selectFora;
  });
}

/** Clone com `origin` de cara GitHub; um `insteadOf` local desvia o acesso para um bare no disco, com `main`. */
function clone(raiz: string): string {
  const bare = join(raiz, "origin.git");
  const repo = join(raiz, "loja");
  mkdirSync(bare);
  mkdirSync(repo);
  git(bare, "init", "--bare", "-q");
  git(repo, "init", "-q", "-b", "main");
  git(repo, "-c", "user.name=x", "-c", "user.email=x@x", "commit", "-q", "--allow-empty", "-m", "início");
  git(repo, "push", "-q", bare, "HEAD:refs/heads/main");
  git(repo, "remote", "add", "origin", "https://github.com/dono/loja.git");
  git(repo, "config", `url.${bare}.insteadOf`, "https://github.com/dono/loja.git");
  return realpathSync(repo);
}

test("cadastra um projeto com um campo inválido, corrige, salva e liga o agendador; sem os campos legados (CA-13)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const repo = clone(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/config`);
  await expect(pagina).toHaveTitle("Configuração · Fabriquinha");
  const menu = pagina.getByRole("navigation", { name: "Configuração" });
  await expect(menu.getByRole("link", { name: "Agendador" })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("link", { name: "Agendador" })).toContainText("desligado");
  await expect(pagina.locator(".status-ag")).toHaveText("Desligado: não procura tickets");

  await menu.getByRole("link", { name: "+ Novo projeto" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/config?novo`);
  await expect(pagina.getByRole("heading", { name: "Novo projeto" })).toBeVisible();
  await expect(pagina.getByLabel("Hospedagem")).toHaveValue("deduzida do remoto ao salvar");
  const formulario = pagina.locator("form[data-projeto]");
  await expect(formulario.locator("h3")).toHaveText([
    "Repositório",
    "Ambiente",
    "Instalação",
    "Preparação",
    /^Persona, effort e modelo por etapa/,
  ]);
  await expect(formulario).not.toContainText(/Testes|SonarQube|Fitness/);
  await pagina.getByLabel("Nome", { exact: true }).fill("Loja X");
  await pagina.getByLabel("Caminho do repositório").fill(repo);
  await expect(pagina.getByLabel("Arquivos de dependências")).toHaveValue("");
  await expect(formulario).not.toContainText(/[Ii]magem/);
  await pagina.getByLabel("Arquivos de dependências").fill("requirements.txt\npackage.json\n");
  await pagina.getByRole("button", { name: "+ comando de instalação" }).click();
  await pagina.getByLabel("Instalação das dependências: comando 1").fill("npm ci");
  const planejar = pagina.getByLabel("Persona de Planejar");
  await planejar.selectOption({ label: "Revisão" });
  await pagina.getByLabel("Effort de Planejar").selectOption("high");

  await pagina.getByRole("button", { name: "Cadastrar projeto" }).click();
  const nome = pagina.getByLabel("Nome", { exact: true });
  await expect(nome).toHaveAttribute("aria-invalid", "true");
  await expect(pagina.locator(".campo", { has: nome }).locator(".msg-erro")).toHaveText(
    "use letras minúsculas, números e hífen, começando por letra ou número (até 64)",
  );
  await expect(pagina.locator(".rodape-form")).toContainText("1 campo com erro");
  await expect(pagina.getByLabel("Instalação das dependências: comando 1")).toHaveValue("npm ci");
  await expect(pagina.getByLabel("Arquivos de dependências")).toHaveValue("requirements.txt\npackage.json");
  await expect(planejar).toHaveValue("2");

  await nome.fill("loja");
  await pagina.getByRole("button", { name: "Cadastrar projeto" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/config?projeto=loja`);
  await expect(pagina.getByRole("heading", { level: 2, name: /^loja/ })).toBeVisible();
  await expect(menu.getByRole("link", { name: "loja" })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("link", { name: "loja" })).toContainText("GitHub");
  await expect(pagina.getByLabel("Nome", { exact: true })).toHaveAttribute("readonly", "");
  await expect(pagina.getByLabel("Hospedagem")).toHaveValue("GitHub");
  await expect(pagina.getByLabel("Arquivos de dependências")).toHaveValue("requirements.txt\npackage.json");
  await expect(pagina.getByLabel("Instalação das dependências: comando 1")).toHaveValue("npm ci");
  await expect(planejar).toHaveValue("2");
  await expect(pagina.getByLabel("Effort de Planejar")).toHaveValue("high");
  await expect(pagina.getByLabel("Effort de Implementar")).toHaveValue("");
  await expect(pagina.getByRole("button", { name: "Salvar projeto" })).toBeVisible();
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  expect({ ...banco.prepare("SELECT * FROM projeto WHERE nome = 'loja'").get() }).toEqual({
    nome: "loja",
    raiz_git: expect.any(String),
    branch_base: "main",
    hospedagem: "github",
    chave_sonarqube: "loja",
    harness: "pi",
    link_produto: null,
    arquivos_de_dependencias: JSON.stringify(["requirements.txt", "package.json"]),
    persona_auditor_automatico: 1,
    effort_auditor_automatico: null,
    modelo_provedor_auditor_automatico: null,
    modelo_nome_auditor_automatico: null,
  });
  expect(banco.prepare("SELECT * FROM comando_preparacao_projeto").all()).toEqual([]);
  expect({ ...banco.prepare("SELECT * FROM comando_instalacao_projeto").get() }).toEqual({
    projeto: "loja",
    ordem: 1,
    comando: "npm ci",
  });
  expect({
    ...banco.prepare("SELECT * FROM configuracao_etapa_projeto WHERE etapa = 'planejar'").get(),
  }).toEqual({
    projeto: "loja",
    etapa: "planejar",
    persona_id: 2,
    effort: "high",
    modelo_provedor: null,
    modelo_nome: null,
  });
  banco.close();
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await fotografar(pagina, info, `configuracao-projeto-${String(largura)}`);
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });

  await menu.getByRole("link", { name: "Agendador" }).click();
  await expect(pagina.getByText("Desligado: não procura tickets")).toBeVisible();
  await pagina.getByText("procura tickets abertos das demandas e os executa").click();
  await pagina.getByRole("spinbutton", { name: "Procurar a cada" }).fill("10");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(menu.getByRole("link", { name: "Agendador" })).toContainText("ligado");
  await expect(pagina.locator(".status-ag")).toHaveText(/^Próxima busca às \d\d:\d\d$/);
  await expect(pagina.getByRole("spinbutton", { name: "Procurar a cada" })).toHaveValue("10");
  await expect(pagina.getByRole("checkbox", { name: /Agendador/ })).toBeChecked();
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await fotografar(pagina, info, `configuracao-agendador-${String(largura)}`);
  }
});

test("com a padrão de Planejar deletada, o projeto novo exige a escolha e não é gravado sem ela (CA-15, CA-16)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const repo = clone(fabriquinha.raiz);
  const statusDaDelecaoDaRuth = await pagina.evaluate(async () => {
    const resposta = await fetch("/api/personas/5/deletar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ substituta_id: 4 }),
    });
    return resposta.status;
  });
  expect(statusDaDelecaoDaRuth).toBe(204);

  await pagina.goto(`${fabriquinha.base}/config?novo`);
  const planejar = pagina.getByLabel("Persona de Planejar");
  await expect(planejar.locator("option").first()).toHaveText("escolha uma persona");
  for (const linha of ["Implementar", "Auditor automático"]) {
    await expect(pagina.getByLabel(`Persona de ${linha}`).locator("option").first()).toHaveText("persona padrão");
  }
  await pagina.getByLabel("Nome", { exact: true }).fill("loja");
  await pagina.getByLabel("Caminho do repositório").fill(repo);
  const pedidosDeGravacao: string[] = [];
  pagina.on("request", (pedido) => {
    if (pedido.method() === "POST" && pedido.url().includes("/api/projetos")) pedidosDeGravacao.push(pedido.url());
  });
  await pagina.getByRole("button", { name: "Cadastrar projeto" }).click();

  await expect(planejar).toHaveAttribute("aria-invalid", "true");
  await expect(pagina.locator(".celula", { has: planejar }).locator(".msg-erro")).toHaveText("escolha uma persona");
  await expect(pagina.locator(".rodape-form")).toContainText("1 campo com erro");
  await expect(pagina.getByLabel("Nome", { exact: true })).toHaveValue("loja");
  expect(pedidosDeGravacao).toEqual([]);
  expect(await (await pagina.request.get(`${fabriquinha.base}/api/projetos`)).json()).toEqual([]);
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await selectsDaGradeComTextoCortado(pagina)).toEqual([]);
    expect(await gradeDeAlocacaoEstourada(pagina)).toBe(false);
    await fotografar(pagina, info, `configuracao-sem-padrao-${String(largura)}`);
  }

  await planejar.selectOption({ label: "Johnny Dev" });
  await pagina.getByRole("button", { name: "Cadastrar projeto" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/config?projeto=loja`);
  await expect(planejar).toHaveValue("4");
});

test("a Configuração não tem mais Avaliações nem o link do produto e os usuários simulados da Simulação (ticket 02)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/config?avaliacoes`);
  const menu = pagina.getByRole("navigation", { name: "Configuração" });
  await expect(menu.getByRole("link", { name: "Agendador" })).toHaveAttribute("aria-current", "page");
  await expect(menu.getByRole("link", { name: "Avaliações" })).toHaveCount(0);
  await menu.getByRole("link", { name: "loja" }).click();
  await expect(pagina.getByRole("button", { name: "Salvar projeto" })).toBeVisible();
  await expect(pagina.getByLabel("Link do produto")).toHaveCount(0);
  await expect(pagina.getByText("Usuários simulados")).toHaveCount(0);
});

const ETAPAS_COM_AGENTE = [
  "Planejar",
  "Implementar",
  "Revisar rodada",
  "Encerrar rodada",
  "Sessão em aberto",
  "Revisar demanda",
  "Resolver conflito",
  "Auditor automático",
];

const PERSONAS_PADRAO = [
  "persona padrão",
  "Desenvolvimento",
  "Revisão",
  "Encerramento",
  "Johnny Dev",
  "Ruth Tech Lead",
  "Amanda QA",
  "Montesquieu Revisor",
  "Fátima",
];

test("aloca a persona, o effort e o modelo de cada etapa com agente e do Auditor automático, salva e vê o mesmo (CA-8, CA-9)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  projeto(
    fabriquinha.raiz,
    `UPDATE configuracao_etapa_projeto SET effort = 'high' WHERE projeto = 'loja' AND etapa = 'revisar_rodada'`,
  );
  const repo = join(fabriquinha.raiz, "loja");
  git(repo, "remote", "set-url", "origin", "https://github.com/dono/loja.git");
  git(repo, "config", `url.${join(fabriquinha.raiz, "origin.git")}.insteadOf`, "https://github.com/dono/loja.git");

  await pagina.goto(`${fabriquinha.base}/config?projeto=loja`);
  const grupo = pagina.locator(".grupo", {
    has: pagina.getByRole("heading", { name: /^Persona, effort e modelo por etapa/ }),
  });
  await expect(grupo.locator("label")).toHaveText(ETAPAS_COM_AGENTE);
  await expect(grupo.locator("label", { hasText: /Entender e desenhar|Encerrar demanda/ })).toHaveCount(0);
  await expect(grupo.getByLabel(/^Provedor de /)).toHaveCount(ETAPAS_COM_AGENTE.length);
  await expect(grupo.getByLabel(/^Modelo de /)).toHaveCount(ETAPAS_COM_AGENTE.length);
  const provedorImplementar = pagina.getByLabel("Provedor de Implementar");
  const modeloImplementar = pagina.getByLabel("Modelo de Implementar");
  await expect(provedorImplementar.locator("option")).toHaveText([
    "modelo da persona",
    "claude-bridge",
    "github-copilot",
  ]);
  await expect(provedorImplementar).toHaveValue("");
  await expect(modeloImplementar).toBeDisabled();
  await expect(pagina.getByLabel("Provedor de Auditor automático")).toHaveValue("");
  const personaImplementar = pagina.getByLabel("Persona de Implementar");
  await expect(personaImplementar.locator("option")).toHaveText(PERSONAS_PADRAO);
  await expect(personaImplementar).toHaveValue("4");
  await expect(pagina.getByLabel("Persona de Revisar rodada")).toHaveValue("6");
  await expect(pagina.getByLabel("Persona de Encerrar rodada")).toHaveValue("8");
  await expect(pagina.getByLabel("Persona de Auditor automático")).toHaveValue("1");
  await expect(pagina.getByLabel("Effort de Revisar rodada")).toHaveValue("high");
  const effortImplementar = pagina.getByLabel("Effort de Implementar");
  await expect(effortImplementar).toHaveValue("");
  await expect(effortImplementar).toHaveClass("padrao");
  await expect(effortImplementar.locator("option")).toHaveText([
    "efetivo da persona",
    "off",
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
    "max",
  ]);
  await personaImplementar.selectOption({ label: "Revisão" });
  await effortImplementar.selectOption("low");
  await provedorImplementar.selectOption("claude-bridge");
  await expect(modeloImplementar.locator("option")).toHaveText([
    "Escolha o modelo",
    "claude-opus-5-5",
    "claude-sonnet-5-5",
  ]);
  await modeloImplementar.selectOption("claude-opus-5-5");
  await expect(effortImplementar).not.toHaveClass("padrao");
  await pagina.getByLabel("Persona de Auditor automático").selectOption({ label: "Encerramento" });
  await expect(pagina.locator("form[data-projeto] .rodape-form")).toContainText(
    "Ao salvar, a Fabriquinha confere o repositório, a branch, o remoto.",
  );
  for (const largura of [1920, 1440, 1024, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await selectsDaGradeComTextoCortado(pagina)).toEqual([]);
    expect(await gradeDeAlocacaoEstourada(pagina)).toBe(false);
    await fotografar(pagina, info, `configuracao-etapas-${String(largura)}`);
  }
  await pagina.evaluate(() => {
    document.documentElement.style.fontSize = "18px";
  });
  for (const largura of [1920, 1440, 1024, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await selectsDaGradeComTextoCortado(pagina)).toEqual([]);
    expect(await gradeDeAlocacaoEstourada(pagina)).toBe(false);
  }
  await pagina.evaluate(() => {
    document.documentElement.style.fontSize = "";
  });
  await pagina.setViewportSize({ width: 1440, height: 900 });

  await Promise.all([
    pagina.waitForResponse((r) => r.url().endsWith("/api/projetos/loja") && r.request().method() === "POST"),
    pagina.getByRole("button", { name: "Salvar projeto" }).click(),
  ]);
  await pagina.reload();
  await expect(pagina.getByLabel("Persona de Implementar")).toHaveValue("2");
  await expect(pagina.getByLabel("Effort de Implementar")).toHaveValue("low");
  await expect(pagina.getByLabel("Provedor de Implementar")).toHaveValue("claude-bridge");
  await expect(pagina.getByLabel("Modelo de Implementar")).toHaveValue("claude-opus-5-5");
  await expect(pagina.getByLabel("Provedor de Planejar")).toHaveValue("");
  await expect(pagina.getByLabel("Persona de Planejar")).toHaveValue("5");
  await expect(pagina.getByLabel("Effort de Revisar rodada")).toHaveValue("high");
  await expect(pagina.getByLabel("Effort de Planejar")).toHaveClass("padrao");
  await expect(pagina.getByLabel("Persona de Auditor automático")).toHaveValue("3");
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  expect(
    banco
      .prepare(
        "SELECT etapa, persona_id, effort, modelo_provedor, modelo_nome FROM configuracao_etapa_projeto WHERE projeto = 'loja' ORDER BY etapa",
      )
      .all()
      .map((l) => ({ ...l })),
  ).toEqual([
    { etapa: "ajustar_resultado", persona_id: 4, effort: null, modelo_provedor: null, modelo_nome: null },
    { etapa: "encerrar_rodada", persona_id: 8, effort: null, modelo_provedor: null, modelo_nome: null },
    {
      etapa: "implementar",
      persona_id: 2,
      effort: "low",
      modelo_provedor: "claude-bridge",
      modelo_nome: "claude-opus-5-5",
    },
    { etapa: "planejar", persona_id: 5, effort: null, modelo_provedor: null, modelo_nome: null },
    { etapa: "resolver_conflito", persona_id: 4, effort: null, modelo_provedor: null, modelo_nome: null },
    { etapa: "revisar_demanda", persona_id: 7, effort: null, modelo_provedor: null, modelo_nome: null },
    { etapa: "revisar_rodada", persona_id: 6, effort: "high", modelo_provedor: null, modelo_nome: null },
  ]);
  expect({
    ...banco
      .prepare("SELECT persona_auditor_automatico, effort_auditor_automatico FROM projeto WHERE nome = 'loja'")
      .get(),
  }).toEqual({ persona_auditor_automatico: 3, effort_auditor_automatico: null });
  banco.close();
});

test("Ambiente: mostra o tipo, os limites e o conjunto; Eliminar a vaga suja pede confirmação, e a alocada não tem como (I-286, CA-5)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const { sbxFalso } = fabriquinha;
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const sujo = sbxFalso.semearSandbox({ nome: `${lerNomeDaInstancia(banco)}-slot-1` });
  const alocado = sbxFalso.semearSandbox({ nome: `${lerNomeDaInstancia(banco)}-slot-2` });
  inserirAmbienteAlocado(banco, {
    id: "amb-sujo",
    nome_da_vaga: sujo.nome,
    imagem: "alpine",
    slot: 1,
    alocado_para: "I-1",
    criado_em: "2026-11-09T10:00:00.000Z",
  });
  liberarAmbiente(banco, "amb-sujo", "sujo", "2026-11-09T11:00:00.000Z");
  inserirAmbienteAlocado(banco, {
    id: "amb-alocado",
    nome_da_vaga: alocado.nome,
    imagem: "node:22",
    slot: 2,
    alocado_para: "I-2",
    criado_em: "2026-11-09T12:00:00.000Z",
  });
  banco.close();

  await pagina.goto(`${fabriquinha.base}/config`);
  const menu = pagina.getByRole("navigation", { name: "Configuração" });
  await menu.getByRole("link", { name: "Ambiente" }).click();
  await expect(menu.getByRole("link", { name: "Ambiente" })).toHaveAttribute("aria-current", "page");
  await expect(pagina.getByLabel("Tipo de Ambiente")).toHaveValue("host_local");
  await expect(pagina.getByRole("spinbutton", { name: "Memória máxima por vaga" })).toHaveValue("2048");
  await expect(pagina.getByRole("spinbutton", { name: "CPUs por vaga" })).toHaveValue("2");
  await expect(pagina.getByRole("spinbutton", { name: "Capacidade do conjunto" })).toHaveValue("");
  for (const removido of ["Manter ao menos", "Eliminar container livre após", "Tipo de conjunto"])
    await expect(pagina.getByLabel(removido)).toHaveCount(0);

  const linhaDoSujo = pagina.locator('tr[data-ambiente="amb-sujo"]');
  const linhaDoAlocado = pagina.locator('tr[data-ambiente="amb-alocado"]');
  const data = /\d{2}\/\d{2}\/\d{4}/;
  for (const [linha, id, vaga, imagem, estado, alocadoPara] of [
    [linhaDoSujo, "amb-sujo", "Fabriquinha - Slot 1", "alpine", "sujo", "—"],
    [linhaDoAlocado, "amb-alocado", "Fabriquinha - Slot 2", "node:22", "alocado", "I-2"],
  ] as const) {
    const celulas = linha.locator("td");
    await expect(celulas.nth(0)).toHaveText(id);
    await expect(celulas.nth(1)).toHaveText(vaga);
    await expect(celulas.nth(2)).toHaveText(imagem);
    await expect(celulas.nth(3)).toHaveText(estado);
    await expect(celulas.nth(4)).toHaveText(alocadoPara);
    await expect(celulas.nth(5)).toHaveText(data);
    await expect(celulas.nth(6)).toHaveText("—");
    await expect(celulas.nth(7)).toHaveText("—");
  }
  await expect(linhaDoAlocado.getByRole("button", { name: "Eliminar" })).toBeDisabled();
  await expect(linhaDoSujo.getByRole("button", { name: "Eliminar" })).toBeEnabled();
  await fotografar(pagina, info, "configuracao-ambiente");

  await linhaDoSujo.getByRole("button", { name: "Eliminar" }).click();
  const confirmacao = pagina.getByRole("dialog", { name: "Eliminar a vaga amb-sujo" });
  await expect(confirmacao).toBeVisible();
  await confirmacao.getByRole("button", { name: "Cancelar" }).click();
  await expect(linhaDoSujo).toBeVisible();
  expect(sbxFalso.registro().filter(([comando]) => comando === "rm")).toEqual([]);

  await linhaDoSujo.getByRole("button", { name: "Eliminar" }).click();
  await pagina
    .getByRole("dialog", { name: "Eliminar a vaga amb-sujo" })
    .getByRole("button", { name: "Eliminar vaga" })
    .click();
  await expect(linhaDoSujo).toHaveCount(0);
  await expect(linhaDoAlocado).toBeVisible();
  expect(sbxFalso.registro().filter(([comando]) => comando === "rm")).toEqual([["rm", "--force", sujo.nome]]);
  expect(sbxFalso.sandboxes().map(({ nome }) => nome)).toEqual([alocado.nome]);
});

test("Ambiente: na microvm, o conjunto traz a CPU e a memória lidas agora de dentro de cada vaga, na largura larga e na do celular", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const { sbxFalso } = fabriquinha;
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const ocupado = sbxFalso.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-1`,
    uso: { cpus: 0.375, memoria_mb: 300 },
  });
  const ocioso = sbxFalso.semearSandbox({
    nome: `${lerNomeDaInstancia(banco)}-slot-2`,
    uso: { cpus: 0, memoria_mb: 1536 },
  });
  for (const [id, nome_da_vaga, alocado_para] of [
    ["amb-ocupado", ocupado.nome, "I-12.R1"],
    ["amb-ocioso", ocioso.nome, "I-7"],
  ] as const)
    inserirAmbienteAlocado(banco, {
      id,
      nome_da_vaga,
      imagem: "fabriquinha/loja:3f9a",
      alocado_para,
      criado_em: "2026-11-09T12:00:00.000Z",
    });
  liberarAmbiente(banco, "amb-ocioso", "sujo", "2026-11-09T13:00:00.000Z");
  salvarConfiguracaoDoAmbiente(banco, ConfiguracaoDoAmbiente.parse({ tipo: "microvm" }));
  banco.close();

  await pagina.goto(`${fabriquinha.base}/config?ambiente`);
  await expect(pagina.getByLabel("Tipo de Ambiente")).toHaveValue("microvm");
  await expect(pagina.locator(".conjunto-ambiente thead th")).toHaveText([
    "Id",
    "Vaga",
    "Imagem",
    "Estado",
    "Alocado para",
    "Desde",
    "CPU",
    "Memória",
    "",
  ]);
  for (const [id, cpu, memoria] of [
    ["amb-ocupado", "0,38 CPUs", "300 MB"],
    ["amb-ocioso", "0,00 CPUs", "1.536 MB"],
  ] as const) {
    const celulas = pagina.locator(`tr[data-ambiente="${id}"] td`);
    await expect(celulas.nth(6)).toHaveText(cpu);
    await expect(celulas.nth(7)).toHaveText(memoria);
  }
  expect(sbxFalso.registro().map(([comando]) => comando)).toEqual(["ls", "exec", "exec"]);
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await fotografar(pagina, info, `configuracao-ambiente-medido-${String(largura)}`);
  }
  const memoriaDoOcupado = pagina.locator('tr[data-ambiente="amb-ocupado"] td').nth(7);
  await memoriaDoOcupado.scrollIntoViewIfNeeded();
  await expect(memoriaDoOcupado).toBeInViewport();
  await pagina.evaluate(() => {
    scrollTo(0, 0);
  });
  await fotografar(pagina, info, "configuracao-ambiente-medido-375-rolada");
});

test("Ambiente: salva os limites; com host_local, o padrão, subir e abrir a Configuração não chama o sbx (I-286, CA-1)", async ({
  pagina,
  fabriquinha,
}) => {
  await pagina.goto(`${fabriquinha.base}/config?ambiente`);
  await expect(pagina.getByText("Nenhuma vaga no conjunto.")).toBeVisible();
  await pagina.getByRole("spinbutton", { name: "Memória máxima por vaga" }).fill("1024");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.getByRole("button", { name: "Salvar" })).toBeEnabled();
  await pagina.reload();
  await expect(pagina.getByRole("spinbutton", { name: "Memória máxima por vaga" })).toHaveValue("1024");
  await expect(pagina.getByLabel("Tipo de Ambiente")).toHaveValue("host_local");

  await pagina.getByRole("spinbutton", { name: "Memória máxima por vaga" }).fill("100");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.locator(".num-campo.erro .msg-erro")).toHaveCount(1);
  expect(fabriquinha.sbxFalso.registro()).toEqual([]);
});

test("Ambiente: na microvm, CPUs decimais não são salvas e a tela diz que o número é inteiro; os destinos de rede são gravados (CA-14)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  await pagina.goto(`${fabriquinha.base}/config?ambiente`);
  const tipo = pagina.getByLabel("Tipo de Ambiente");
  const cpus = pagina.getByRole("spinbutton", { name: "CPUs por vaga" });
  const destinos = pagina.getByRole("textbox", { name: "Destinos de rede" });
  await expect(destinos).toHaveValue("api.anthropic.com:443");

  await tipo.selectOption("microvm");
  await cpus.fill("1.5");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.getByText("no tipo microvm o número de CPUs é inteiro")).toBeVisible();
  await fotografar(pagina, info, "configuracao-ambiente-cpus-decimais");
  await pagina.reload();
  await expect(tipo).toHaveValue("host_local");
  await expect(cpus).toHaveValue("2");

  await tipo.selectOption("microvm");
  await destinos.fill("api.anthropic.com:443\npypi.org:443\n");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.getByRole("button", { name: "Salvar" })).toBeEnabled();
  await expect(pagina.locator(".msg-erro")).toHaveCount(0);
  await pagina.reload();
  await expect(tipo).toHaveValue("microvm");
  await expect(destinos).toHaveValue("api.anthropic.com:443\npypi.org:443");
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await fotografar(pagina, info, `configuracao-ambiente-destinos-${String(largura)}`);
  }
});

test("Ambiente: o conjunto não tem limite por padrão e só a capacidade é gravada", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  await pagina.goto(`${fabriquinha.base}/config?ambiente`);
  const capacidade = pagina.getByRole("spinbutton", { name: "Capacidade do conjunto" });
  await expect(capacidade).toHaveValue("");
  await expect(capacidade).toHaveAttribute("placeholder", "sem limite");
  for (const removido of ["Manter ao menos", "Eliminar container livre após", "Tipo de conjunto"])
    await expect(pagina.getByLabel(removido)).toHaveCount(0);

  await capacidade.fill("3");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.locator(".msg-erro")).toHaveCount(0);
  await pagina.reload();
  await expect(capacidade).toHaveValue("3");
  await fotografar(pagina, info, "configuracao-ambiente-capacidade");

  await capacidade.fill("");
  await pagina.getByRole("button", { name: "Salvar" }).click();
  await expect(pagina.locator(".msg-erro")).toHaveCount(0);
  await pagina.reload();
  await expect(capacidade).toHaveValue("");
  expect(fabriquinha.sbxFalso.registro()).toEqual([]);
});

test("a raiz Git escolhida pelo navegador de pastas: entra, avisa a pasta sem leitura, volta e escolhe o repositório (I-309)", async ({
  pagina,
  fabriquinha,
}, info: TestInfo) => {
  const repo = clone(fabriquinha.raiz);
  const pastaSemLeitura = join(fabriquinha.raiz, "fechada");
  mkdirSync(pastaSemLeitura);
  chmodSync(pastaSemLeitura, 0o000);
  try {
    await pagina.goto(`${fabriquinha.base}/config?novo`);
    const campoDaRaizGit = pagina.getByLabel("Caminho do repositório");
    await campoDaRaizGit.fill(fabriquinha.raiz);
    await pagina.getByRole("button", { name: "Escolher pasta…" }).click();

    const caixa = pagina.locator("[data-dialogo-pastas]");
    await expect(caixa).toBeVisible();
    await expect(caixa.locator("[data-caminho-atual]")).toHaveText(realpathSync(fabriquinha.raiz));
    await expect(caixa.getByRole("button", { name: "loja git" })).toBeVisible();
    await expect(caixa.getByRole("button", { name: "fechada inacessível" })).toBeVisible();
    await fotografar(pagina, info, "navegador-de-pastas");

    await caixa.getByRole("button", { name: "fechada inacessível" }).click();
    await expect(caixa.getByRole("alert")).toHaveText("Pasta inacessível: sem permissão de leitura.");
    await caixa.getByRole("button", { name: "↑ Pasta pai" }).click();
    await expect(caixa.locator("[data-caminho-atual]")).toHaveText(realpathSync(fabriquinha.raiz));

    await caixa.getByRole("button", { name: "loja git" }).click();
    await expect(caixa.locator("[data-caminho-atual]")).toHaveText(repo);
    await caixa.getByRole("button", { name: "Escolher esta pasta" }).click();
    await expect(caixa).toBeHidden();
    await expect(campoDaRaizGit).toHaveValue(repo);
  } finally {
    chmodSync(pastaSemLeitura, 0o755);
  }
});
