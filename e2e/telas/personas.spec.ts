/**
 * Personas (I-345): o menu lista as três padrão e abre a primeira, que mostra onde atua; cria a Arquiteta, que vai à
 * alocação da Configuração; edita o effort e confere o histórico; o e-mail inválido mostra o erro no campo; e a página da
 * demanda mostra a autoria e os selos que levam a /personas/:id.
 */
import { mkdirSync, realpathSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page, TestInfo } from "@playwright/test";
import {
  abrirTrabalhoDoAgente,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Projeto } from "../../src/modulos/demandas/publico.ts";
import { editarArquivoDaMemoria, registrarEntradaDaMemoria } from "../../src/modulos/sessoes/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { gravarProjeto } from "../../apoio-testes/demandas_de_teste.ts";
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { expect, fotografar, projeto, test, type Fabriquinha } from "../apoio.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ENCERRAMENTO = 3;
const EM = "2026-10-11T12:00:00.000Z";

const abrirPersonasPeloMenu = async (pagina: Page): Promise<void> => {
  await pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Personas" }).click();
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Personas");
};

const roteiroComModelos = (modelos: string[]): PassoPi[] => [
  {
    marcas: true,
    listaDeModelos: {
      tabela: [
        "provider  model  context  max-out  thinking  images",
        ...modelos.map((m) => `${m}  200K  64K  yes  yes`),
      ]
        .join("\n")
        .concat("\n"),
    },
  },
];

test.use({
  roteiroDoPi: roteiroComModelos([
    "claude-bridge  claude-opus-5-5",
    "claude-bridge  claude-sonnet-5-5",
    "github-copilot  gpt-5",
  ]),
});

const preencherArquitetaSemModelo = async (pagina: Page, email: string): Promise<void> => {
  await pagina.getByLabel("Nome", { exact: true }).fill("Arquiteta");
  await pagina.getByLabel("Papel").fill("Desenha a solução antes de implementar");
  await pagina.getByLabel("Autor Git · nome").fill("Arquiteta");
  await pagina.getByLabel("Autor Git · e-mail").fill(email);
  await pagina.getByLabel("Effort").selectOption("high");
  await pagina.getByLabel("Prompt base").fill("Você é a Arquiteta: desenha antes de implementar.");
};

const escolherModelo = async (pagina: Page, provedor: string, modelo: string): Promise<void> => {
  await pagina.getByLabel("Provedor").selectOption(provedor);
  await pagina.getByLabel("Modelo", { exact: true }).selectOption(modelo);
};

const preencherArquiteta = async (pagina: Page, email: string): Promise<void> => {
  await preencherArquitetaSemModelo(pagina, email);
  await escolherModelo(pagina, "claude-bridge", "claude-opus-5-5");
};

const semearDemandaDasPersonas = (fabriquinha: Fabriquinha): void => {
  const decisao = (ticket_id: number, gate: string, resultado: string, resto: object) => ({
    demanda_id: "I-230",
    ticket_id,
    decisao_id: ticket_id,
    gate,
    resultado,
    em: EM,
    ...resto,
  });
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const tickets = [
    ["planejar", undefined, DESENVOLVIMENTO],
    ["implementar", 1, DESENVOLVIMENTO],
    ["revisar_rodada", 1, REVISAO],
    ["encerrar_rodada", 1, ENCERRAMENTO],
    ["revisar_demanda", undefined, REVISAO],
  ] as const;
  const agregado = gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-230", "encerrar_demanda", {
      rodadas: [montarRodada("I-230", 1, "gate_pr")],
      tickets: tickets.map(([etapa, rodada_id], indice) =>
        montarTicket("I-230", indice + 1, etapa, {
          estado: "concluido",
          estado_alterado_em: EM,
          ...(rodada_id === undefined ? {} : { rodada_id }),
        }),
      ),
      decisoes: [
        decisao(3, "gate_revisao_rodada", "aprovado", { por: { tipo: "agente", trabalho_id: "e-I-230-T3" } }),
        decisao(4, "gate_pr", "aprovado", { por: { tipo: "auditor" }, nota: 4 }),
      ],
      pull_requests: [
        {
          rodada_id: 1,
          numero: 7,
          url: "https://exemplo.com/pr/7",
          head: "abc123",
          estado: "aberto",
          atualizado_em: EM,
        },
      ],
    }),
  );
  expect(agregado.demanda.id).toBe("I-230");
  tickets.forEach(([, , persona_id], indice) => {
    const { trabalho_id } = abrirTrabalhoDoAgente(banco, { demanda_id: "I-230", ticket_id: indice + 1 });
    banco.prepare("UPDATE processo_do_trabalho SET persona_id = ? WHERE id = ?").run(persona_id, trabalho_id);
  });
  banco.close();
};

const configurarEtapaDeImplementar = (raiz: string): void => {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "loja",
      branch_base: "main",
      chave_sonarqube: "loja",
      raiz_git: realpathSync(join(raiz, "loja")),
      hospedagem: "github",
      etapas: [{ etapa: "implementar", persona_id: DESENVOLVIMENTO, effort: "medium" }],
    }),
  );
  banco.close();
};

const rostoCarregado = (rosto: Locator) =>
  rosto.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return img.naturalWidth > 0 && img.naturalWidth === img.naturalHeight;
  });

const impressaoDoRosto = (rosto: Locator): Promise<string> =>
  rosto.evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    const quadro = document.createElement("canvas");
    quadro.width = 64;
    quadro.height = 64;
    quadro.getContext("2d")?.drawImage(img, 0, 0, 64, 64);
    return quadro.toDataURL();
  });

const alternarTemaPara = async (pagina: Page, tema: "dark" | "light"): Promise<void> => {
  const html = pagina.locator("html");
  if ((await html.getAttribute("data-theme")) !== tema)
    await pagina.getByRole("button", { name: "Alternar tema claro e escuro" }).click();
  await expect(html).toHaveAttribute("data-theme", tema);
};

const luminanciaDoFundoDoSvg = async (pagina: Page, base: string, id: number): Promise<number> => {
  const svg = await (await pagina.request.get(`${base}/api/personas/${String(id)}/rosto.svg`)).text();
  const [, vermelho = "00", verde = "00", azul = "00"] =
    /<rect width="980" height="980" fill="#(..)(..)(..)"\/>/.exec(svg) ?? [];
  const [r, g, b] = [vermelho, verde, azul].map((cor) => parseInt(cor, 16));
  return (0.2126 * Number(r) + 0.7152 * Number(g) + 0.0722 * Number(b)) / 255;
};

const listaDePersonas = (pagina: Page) => pagina.getByRole("list", { name: "Personas" }).getByRole("listitem");
const painelDaPersona = (pagina: Page, nome: string) => pagina.getByRole("region", { name: nome, exact: true });

test("pelo menu, a página lista as personas padrão e abre a primeira com papel, autor Git, modelo, effort e onde atua (CA-1)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  await abrirPersonasPeloMenu(pagina);
  const itens = listaDePersonas(pagina);
  await expect(itens).toHaveCount(8);
  await expect(itens.nth(0)).toContainText("Desenvolvimento");
  await expect(itens.nth(0)).toContainText("Planeja e implementa as mudanças");
  await expect(itens.nth(1)).toContainText("Revisão");
  await expect(itens.nth(2)).toContainText("Encerramento");
  await expect(itens).toContainText(["Johnny Dev", "Ruth Tech Lead", "Amanda QA", "Montesquieu Revisor", "Fátima"]);
  await expect(itens.nth(0).getByRole("link")).toHaveAttribute("aria-current", "true");

  const desenvolvimento = painelDaPersona(pagina, "Desenvolvimento");
  await expect(desenvolvimento).toContainText("Planeja e implementa as mudanças");
  await expect(desenvolvimento).toContainText("desenvolvimento@fabriquinha.local");
  await expect(desenvolvimento).toContainText("claude-sonnet-5-5");
  await expect(desenvolvimento.getByText("claude-sonnet-5-5")).toHaveAttribute(
    "title",
    "claude-bridge/claude-sonnet-5-5",
  );
  await expect(desenvolvimento).toContainText(/Esforço\s*medium/);
  await expect(desenvolvimento.getByRole("tab", { name: "Memória" })).toHaveAttribute("aria-selected", "true");
  await desenvolvimento.getByRole("tab", { name: "Onde atua" }).click();
  const ondeAtua = desenvolvimento.getByRole("tabpanel");
  await expect(ondeAtua).toContainText("Auditor automático");
  await ondeAtua.getByRole("link", { name: "loja" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/config?projeto=loja`);
  await pagina.goBack();

  await itens.nth(1).getByRole("link").click();
  await expect(pagina).toHaveURL(/\/personas\/2$/);
  const revisao = painelDaPersona(pagina, "Revisão");
  await expect(revisao).toContainText("revisao@fabriquinha.local");
  await expect(revisao).toContainText("claude-opus-5-5");

  await itens.nth(2).getByRole("link").click();
  const encerramento = painelDaPersona(pagina, "Encerramento");
  await expect(encerramento).toContainText("encerramento@fabriquinha.local");
  await expect(encerramento).toContainText(/Esforço\s*low/);
  await encerramento.getByRole("tab", { name: "Prompt base" }).click();
  await expect(encerramento.getByRole("tab", { name: "Prompt base" })).toHaveAttribute("aria-selected", "true");
  await expect(encerramento.getByRole("tab", { name: "Prompt base" })).toBeFocused();
  await expect(encerramento.getByRole("tabpanel")).not.toBeEmpty();

  await listaDePersonas(pagina)
    .getByRole("link", { name: /Johnny Dev/ })
    .click();
  const johnny = painelDaPersona(pagina, "Johnny Dev");
  await expect(johnny).toContainText("johnny@fabriquinha.local");
  await johnny.getByRole("tab", { name: "Onde atua" }).click();
  await expect(johnny.getByRole("tabpanel")).toContainText("Implementar");
});

test("o e-mail inválido mostra o erro da API ao lado do campo e nada é gravado; depois a Arquiteta é criada e vai à alocação da Configuração (CA-2, CA-4)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  await abrirPersonasPeloMenu(pagina);

  await pagina.getByRole("button", { name: "Nova persona" }).click();
  await expect(pagina.getByRole("heading", { name: "Nova persona" })).toBeVisible();
  await expect(pagina.getByLabel("Nome", { exact: true })).toBeFocused();
  await expect(listaDePersonas(pagina).getByRole("link", { name: /Desenvolvimento/ })).not.toHaveAttribute(
    "aria-current",
  );
  await preencherArquiteta(pagina, "sem-arroba");
  await pagina.getByRole("button", { name: "Cadastrar persona" }).click();
  const campoDoEmail = pagina.locator(".campo", { has: pagina.getByLabel("Autor Git · e-mail") });
  await expect(campoDoEmail.locator(".msg-erro")).toContainText("e-mail do autor Git inválido");
  await expect(pagina.getByLabel("Autor Git · e-mail")).toHaveAttribute("aria-invalid", "true");
  await expect(listaDePersonas(pagina)).toHaveCount(8);
  await pagina.reload();
  await expect(listaDePersonas(pagina)).toHaveCount(8);

  await pagina.getByRole("button", { name: "Nova persona" }).click();
  await preencherArquiteta(pagina, "arquiteta@fabriquinha.local");
  await pagina.getByRole("button", { name: "Cadastrar persona" }).click();
  await expect(pagina).toHaveURL(/\/personas\/9$/);
  await expect(listaDePersonas(pagina)).toHaveCount(9);
  await expect(listaDePersonas(pagina).nth(8)).toContainText("Arquiteta");
  const arquiteta = painelDaPersona(pagina, "Arquiteta");
  await expect(arquiteta).toContainText("arquiteta@fabriquinha.local");
  await expect(arquiteta).toContainText("claude-opus-5-5");
  await expect(arquiteta).toContainText(/Esforço\s*high/);
  await arquiteta.getByRole("tab", { name: "Onde atua" }).click();
  await expect(arquiteta.getByRole("tabpanel")).toContainText("Não está alocada a nenhuma etapa");

  await pagina.goto(`${fabriquinha.base}/config?projeto=loja`);
  await expect(pagina.getByLabel("Persona de Implementar").locator("option")).toContainText([
    "Desenvolvimento",
    "Revisão",
    "Encerramento",
    "Arquiteta",
  ]);
});

test("trocar o effort da Desenvolvimento aparece no histórico dela, com o instante (CA-3)", async ({ pagina }) => {
  await abrirPersonasPeloMenu(pagina);
  const desenvolvimento = painelDaPersona(pagina, "Desenvolvimento");
  await desenvolvimento.evaluate((painel) => {
    painel.dataset.telaAnterior = "";
  });
  await listaDePersonas(pagina)
    .getByRole("link", { name: /Desenvolvimento/ })
    .click();
  await expect(pagina).toHaveURL(/\/personas\/1$/);
  await expect(pagina.locator("[data-tela-anterior]")).toHaveCount(0);
  await desenvolvimento.getByRole("tab", { name: "Histórico" }).click();
  await expect(desenvolvimento.getByRole("tabpanel")).toContainText("Nenhuma alteração desde o cadastro.");

  await desenvolvimento.getByRole("button", { name: "Editar" }).click();
  await expect(pagina.getByRole("heading", { name: "Editar Desenvolvimento" })).toBeVisible();
  await expect(pagina.getByLabel("Nome", { exact: true })).toHaveAttribute("readonly", "");
  await pagina.getByLabel("Effort").selectOption("high");
  await pagina.getByRole("button", { name: "Salvar persona" }).click();

  await expect(desenvolvimento).toContainText(/Esforço\s*high/);
  await expect(desenvolvimento.getByRole("tab", { name: "Histórico" })).toHaveAttribute("aria-selected", "true");
  const alteracao = desenvolvimento.locator("table.tabela-historico-da-persona tbody tr");
  await expect(alteracao).toHaveCount(1);
  await expect(alteracao.locator("code")).toHaveText("effort");
  await expect(alteracao.locator("td").nth(2)).toHaveText("medium");
  await expect(alteracao.locator("td").nth(4)).toHaveText("high");
  await expect(alteracao.locator("time")).toHaveAttribute("datetime", /^\d{4}-\d{2}-\d{2}T/);

  await desenvolvimento.getByRole("button", { name: "Editar" }).click();
  await pagina.getByRole("button", { name: "Cancelar" }).click();
  await expect(desenvolvimento.getByRole("tab", { name: "Histórico" })).toHaveAttribute("aria-selected", "true");
});

test("a página da demanda mostra a autoria da rodada e da demanda, e os selos levam a /personas/:id (CA-5, CA-6, CA-7)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaDasPersonas(fabriquinha);
  await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("demanda I-230");

  const rodada = pagina.locator("#I-230\\.R1 .dm-autoria-rodada");
  await expect(rodada).toContainText("planejou Desenvolvimento");
  await expect(rodada).toContainText("implementou Desenvolvimento");
  await expect(rodada).toContainText("revisou Revisão");
  await expect(rodada).toContainText("encerrou Encerramento");

  const quadro = pagina.getByRole("region", { name: "Autoria da demanda" });
  await expect(quadro).toContainText("planejou Desenvolvimento");
  await expect(quadro).toContainText("revisou a demanda Revisão");
  await expect(quadro).toContainText("encerrou Encerramento");

  const ticket = pagina.locator("li", { hasText: "I-230.T2" }).first();
  await expect(ticket.locator(".selo-persona").first()).toHaveAttribute("href", `/personas/${String(DESENVOLVIMENTO)}`);
  const pr = pagina.locator("#I-230\\.R1 .dm-linha", { hasText: "PR #7" }).first();
  await expect(pr.locator(".selo-persona")).toHaveAttribute("href", `/personas/${String(ENCERRAMENTO)}`);
  const revisao = pagina.locator(".dm-decisao", { hasText: "por Agente" });
  await expect(revisao.locator(".selo-persona")).toHaveText("Revisão");
  await expect(revisao.locator(".selo-persona")).toHaveAttribute("href", `/personas/${String(REVISAO)}`);

  await revisao.locator(".selo-persona").click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas/${String(REVISAO)}`);
  await expect(pagina.getByRole("heading", { level: 2, name: "Revisão" })).toBeVisible();
});

const rostoDaPersonaNaLista = (pagina: Page, id: number) =>
  listaDePersonas(pagina).locator(`a[href="/personas/${String(id)}"] img.avatar-persona`);
const rostoDaPersonaNoDetalhe = (pagina: Page) => pagina.locator(".identidade-da-persona img.avatar-persona");

test("a persona migrada e a persona nova aparecem com rosto ilustrado, sem iniciais, na lista e no detalhe (CA-1, CA-2)", async ({
  pagina,
}) => {
  await abrirPersonasPeloMenu(pagina);
  const desenvolvimento = listaDePersonas(pagina).getByRole("link", { name: /Desenvolvimento/ });
  await expect(desenvolvimento.locator("img.avatar-persona")).toHaveAttribute("alt", "Rosto de Desenvolvimento");
  expect(await rostoCarregado(rostoDaPersonaNaLista(pagina, DESENVOLVIMENTO))).toBe(true);
  await expect(pagina.locator("[data-sigla]")).toHaveCount(0);
  await expect(desenvolvimento.locator("span.avatar-persona")).toHaveCount(0);
  await expect(rostoDaPersonaNoDetalhe(pagina)).toHaveAttribute("alt", "Rosto de Desenvolvimento");
  expect(await rostoCarregado(rostoDaPersonaNoDetalhe(pagina))).toBe(true);

  await pagina.getByRole("button", { name: "Nova persona" }).click();
  await preencherArquiteta(pagina, "arquiteta@fabriquinha.local");
  await pagina.getByRole("button", { name: "Cadastrar persona" }).click();
  await expect(pagina).toHaveURL(/\/personas\/9$/);
  await expect(rostoDaPersonaNaLista(pagina, 9)).toHaveAttribute("alt", "Rosto de Arquiteta");
  expect(await rostoCarregado(rostoDaPersonaNaLista(pagina, 9))).toBe(true);
  await expect(rostoDaPersonaNoDetalhe(pagina)).toHaveAttribute("alt", "Rosto de Arquiteta");
  expect(await rostoCarregado(rostoDaPersonaNoDetalhe(pagina))).toBe(true);
});

test("o rosto da persona continua o mesmo depois de reiniciar o serviço (CA-4)", async ({ pagina, fabriquinha }) => {
  await abrirPersonasPeloMenu(pagina);
  const antes = await impressaoDoRosto(rostoDaPersonaNoDetalhe(pagina));
  const svgAntes = await (await pagina.request.get(`${fabriquinha.base}/api/personas/1/rosto.svg`)).text();

  fabriquinha.servico.kill("SIGTERM");
  await new Promise((resolve) => fabriquinha.servico.once("exit", resolve));
  const nova = await fabriquinha.reiniciar();
  const paginaNova = pagina;
  await paginaNova.goto(nova.link);
  await paginaNova.goto(`${nova.base}/personas/1`);
  await expect(rostoDaPersonaNoDetalhe(paginaNova)).toBeVisible();
  expect(await rostoCarregado(rostoDaPersonaNoDetalhe(paginaNova))).toBe(true);
  expect(await impressaoDoRosto(rostoDaPersonaNoDetalhe(paginaNova))).toBe(antes);
  expect(await (await paginaNova.request.get(`${nova.base}/api/personas/1/rosto.svg`)).text()).toBe(svgAntes);
});

test("o detalhe, a persona da etapa no SDLC e o selo do andamento mostram o mesmo rosto, e o rosto novo vale nas telas, sem linha no histórico (CA-3, CA-5, CA-6, CA-7)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  configurarEtapaDeImplementar(fabriquinha.raiz);
  semearDemandaDasPersonas(fabriquinha);
  const rostoDaEtapa = () => pagina.locator('a.persona-da-etapa[href="/personas/1"] img.avatar-persona').first();
  const rostoDoSelo = () => pagina.locator('a.selo-persona[href="/personas/1"] img.avatar-persona').first();
  const abrirSdlc = () => pagina.goto(`${fabriquinha.base}/projects/loja/sdlc`);
  const abrirAndamento = () => pagina.goto(`${fabriquinha.base}/demandas/I-230`);

  await pagina.goto(`${fabriquinha.base}/personas/1`);
  const detalhe = rostoDaPersonaNoDetalhe(pagina);
  await expect(detalhe).toBeVisible();
  expect(await rostoCarregado(detalhe)).toBe(true);
  const rostoAntigo = await impressaoDoRosto(detalhe);

  await abrirSdlc();
  await expect(rostoDaEtapa()).toBeVisible();
  expect(await rostoCarregado(rostoDaEtapa())).toBe(true);
  expect(await impressaoDoRosto(rostoDaEtapa())).toBe(rostoAntigo);
  await expect(pagina.locator("[data-sigla]")).toHaveCount(0);

  await abrirAndamento();
  await expect(rostoDoSelo()).toBeVisible();
  expect(await rostoCarregado(rostoDoSelo())).toBe(true);
  expect(await impressaoDoRosto(rostoDoSelo())).toBe(rostoAntigo);
  await expect(pagina.locator("[data-sigla]")).toHaveCount(0);

  await pagina.goto(`${fabriquinha.base}/personas/1`);
  await pagina.evaluate(() => {
    (window as unknown as { semRecarregar: boolean }).semRecarregar = true;
  });
  await pagina.getByRole("button", { name: "Gerar outro rosto" }).click();
  await expect.poll(() => impressaoDoRosto(rostoDaPersonaNoDetalhe(pagina))).not.toBe(rostoAntigo);
  expect(await pagina.evaluate(() => (window as unknown as { semRecarregar?: boolean }).semRecarregar)).toBe(true);
  const rostoNovo = await impressaoDoRosto(rostoDaPersonaNoDetalhe(pagina));

  const desenvolvimento = painelDaPersona(pagina, "Desenvolvimento");
  await desenvolvimento.getByRole("tab", { name: "Histórico" }).click();
  await expect(desenvolvimento.getByRole("tabpanel")).toContainText("Nenhuma alteração desde o cadastro.");

  await abrirPersonasPeloMenu(pagina);
  expect(await impressaoDoRosto(rostoDaPersonaNaLista(pagina, 1))).toBe(rostoNovo);
  await abrirSdlc();
  await expect(rostoDaEtapa()).toBeVisible();
  expect(await impressaoDoRosto(rostoDaEtapa())).toBe(rostoNovo);
  await abrirAndamento();
  await expect(rostoDoSelo()).toBeVisible();
  expect(await impressaoDoRosto(rostoDoSelo())).toBe(rostoNovo);
});

test("cada rosto tem fundo claro próprio e é o mesmo nos temas claro e escuro (CA-8)", async ({
  pagina,
  fabriquinha,
}) => {
  await abrirPersonasPeloMenu(pagina);
  const ids = [1, 2, 3];
  const impressoes: Record<string, string[]> = { light: [], dark: [] };
  for (const tema of ["light", "dark"] as const) {
    await alternarTemaPara(pagina, tema);
    for (const id of ids) {
      const rosto = rostoDaPersonaNaLista(pagina, id);
      await expect(rosto).toBeVisible();
      expect(await rostoCarregado(rosto)).toBe(true);
      await expect(rosto).toHaveCSS("border-radius", "50%");
      impressoes[tema]?.push(await impressaoDoRosto(rosto));
    }
  }
  expect(impressoes.dark).toEqual(impressoes.light);
  for (const id of ids) expect(await luminanciaDoFundoDoSvg(pagina, fabriquinha.base, id)).toBeGreaterThan(0.75);
});

test("o rosto aparece inteiro e quadrado, dentro do círculo, nas quatro telas e nos dois temas (CA-9)", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  configurarEtapaDeImplementar(fabriquinha.raiz);
  semearDemandaDasPersonas(fabriquinha);
  const telas = [
    ["lista", `/personas/1`, () => rostoDaPersonaNaLista(pagina, 1)],
    ["detalhe", `/personas/1`, () => rostoDaPersonaNoDetalhe(pagina)],
    ["selo", `/demandas/I-230`, () => pagina.locator('a.selo-persona[href="/personas/1"] img.avatar-persona').first()],
    [
      "etapa",
      `/projects/loja/sdlc`,
      () => pagina.locator('a.persona-da-etapa[href="/personas/1"] img.avatar-persona').first(),
    ],
  ] as const;
  for (const tema of ["light", "dark"] as const) {
    for (const [nome, caminho, rostoDaTela] of telas) {
      await pagina.goto(`${fabriquinha.base}${caminho}`);
      await alternarTemaPara(pagina, tema);
      const rosto = rostoDaTela();
      await expect(rosto).toBeVisible();
      expect(await rostoCarregado(rosto)).toBe(true);
      const caixa = await rosto.boundingBox();
      expect(caixa?.width).toBeGreaterThan(0);
      expect(caixa?.height).toBe(caixa?.width);
      await expect(rosto).toHaveCSS("border-radius", "50%");
      await expect(rosto).toHaveCSS("object-fit", "cover");
      await fotografar(pagina, info, `rosto-${nome}-${tema}`);
    }
  }
});

test("as quatro telas que mostram rostos só pedem coisas ao servidor da Fabriquinha (CA-10)", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  configurarEtapaDeImplementar(fabriquinha.raiz);
  semearDemandaDasPersonas(fabriquinha);
  const enderecos: string[] = [];
  pagina.on("request", (pedido) => enderecos.push(pedido.url()));
  for (const caminho of ["/personas", "/personas/1", "/projects/loja/sdlc", "/demandas/I-230"]) {
    await pagina.goto(`${fabriquinha.base}${caminho}`);
    await expect(pagina.locator("img.avatar-persona").first()).toBeVisible();
    expect(await rostoCarregado(pagina.locator("img.avatar-persona").first())).toBe(true);
  }
  expect(enderecos.filter((endereco) => /^https?:/.test(endereco) && !endereco.startsWith(fabriquinha.base))).toEqual(
    [],
  );
});

const campoDoModelo = (pagina: Page) => pagina.locator(".campo", { has: pagina.getByLabel("Modelo", { exact: true }) });

test("o modelo se escolhe pelo provedor e depois por um modelo dele, e a troca de provedor limpa o modelo (CA-1, CA-2, CA-3, CA-4)", async ({
  pagina,
}) => {
  await abrirPersonasPeloMenu(pagina);
  await pagina.getByRole("button", { name: "Nova persona" }).click();
  const provedor = pagina.getByLabel("Provedor");
  const modelo = pagina.getByLabel("Modelo", { exact: true });
  await expect(provedor.locator("option")).toHaveText(["Escolha o provedor", "claude-bridge", "github-copilot"]);
  await expect(modelo).toBeDisabled();

  await provedor.selectOption("claude-bridge");
  await expect(modelo).toBeEnabled();
  await expect(modelo.locator("option")).toHaveText(["Escolha o modelo", "claude-opus-5-5", "claude-sonnet-5-5"]);
  await modelo.selectOption("claude-opus-5-5");

  await provedor.selectOption("github-copilot");
  await expect(modelo).toHaveValue("");
  await expect(modelo.locator("option")).toHaveText(["Escolha o modelo", "gpt-5"]);

  await preencherArquitetaSemModelo(pagina, "arquiteta@fabriquinha.local");
  await escolherModelo(pagina, "claude-bridge", "claude-opus-5-5");
  await pagina.getByRole("button", { name: "Cadastrar persona" }).click();
  await expect(pagina).toHaveURL(/\/personas\/9$/);
  await expect(listaDePersonas(pagina).nth(8)).toContainText("Arquiteta");
  await expect(painelDaPersona(pagina, "Arquiteta").getByText("claude-opus-5-5")).toHaveAttribute(
    "title",
    "claude-bridge/claude-opus-5-5",
  );
});

test.describe("com a Desenvolvimento gravada com um modelo que o pi não lista mais", () => {
  test.use({ roteiroDoPi: roteiroComModelos(["claude-bridge  claude-opus-5-5", "github-copilot  gpt-5"]) });

  test("o par aparece como indisponível e salvar sem trocar mostra o erro e mantém o par antigo (CA-5, CA-6)", async ({
    pagina,
  }) => {
    await abrirPersonasPeloMenu(pagina);
    const desenvolvimento = painelDaPersona(pagina, "Desenvolvimento");
    await desenvolvimento.getByRole("button", { name: "Editar" }).click();
    const modelo = pagina.getByLabel("Modelo", { exact: true });
    await expect(pagina.getByLabel("Provedor")).toHaveValue("claude-bridge");
    await expect(modelo.locator("option:checked")).toHaveText("claude-sonnet-5-5 (indisponível)");

    await pagina.getByRole("button", { name: "Salvar persona" }).click();
    await expect(campoDoModelo(pagina).locator(".msg-erro")).toHaveText("escolha um modelo disponível");
    await expect(modelo).toHaveAttribute("aria-invalid", "true");

    await pagina.reload();
    await expect(painelDaPersona(pagina, "Desenvolvimento").getByText("claude-sonnet-5-5")).toHaveAttribute(
      "title",
      "claude-bridge/claude-sonnet-5-5",
    );
  });
});

test.describe("com o pi fora do ar", () => {
  test.use({
    roteiroDoPi: [{ marcas: true, listaDeModelos: { stderr: "pi fora do ar", codigo: 1 } }],
  });

  test("o formulário avisa que não listou os modelos e não deixa salvar (CA-13)", async ({ pagina }) => {
    await abrirPersonasPeloMenu(pagina);
    await pagina.getByRole("button", { name: "Nova persona" }).click();
    await expect(campoDoModelo(pagina).locator(".msg-erro")).toHaveText("não foi possível listar os modelos do pi");
    await expect(pagina.getByRole("button", { name: "Cadastrar persona" })).toBeDisabled();
  });
});

const semearMemoriaEFeedbackDaRevisao = (raiz: string): void => {
  const banco = abrirBancoDaFabriquinha(raiz);
  editarArquivoDaMemoria(banco, REVISAO, "memoria.md", "Rodar o check antes de aprovar", EM);
  registrarEntradaDaMemoria(banco, {
    persona_id: REVISAO,
    fonte: "feedback",
    texto: "apontar o arquivo e a linha",
    demanda_id: "I-230",
    artefato_tipo: "decisao",
    artefato_id: "1",
    em: EM,
  });
  banco.close();
};

const fotografarNosTemasENaTelaEstreita = async (pagina: Page, info: TestInfo, nome: string): Promise<void> => {
  for (const tema of ["light", "dark"] as const) {
    await alternarTemaPara(pagina, tema);
    await fotografar(pagina, info, `${nome}-${tema}`);
  }
  const tamanhoOriginal = pagina.viewportSize() ?? { width: 1440, height: 900 };
  await pagina.setViewportSize({ width: 375, height: 800 });
  await fotografar(pagina, info, `${nome}-estreita`);
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await pagina.setViewportSize(tamanhoOriginal);
};

test("a deletada aparece na lista das deletadas, abre em leitura pelo link da demanda e volta ao ser restaurada (CA-9 a CA-14)", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearDemandaDasPersonas(fabriquinha);
  semearMemoriaEFeedbackDaRevisao(fabriquinha.raiz);
  await abrirPersonasPeloMenu(pagina);
  await pagina.getByRole("link", { name: "Ver Personas Deletadas" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas?situacao=deletadas`);
  await expect(pagina.getByText("Nenhuma persona deletada.")).toBeVisible();
  await expect(pagina.locator(".painel-da-persona")).toHaveCount(0);
  await pagina.getByRole("button", { name: "Nova persona" }).click();
  await pagina.getByRole("button", { name: "Cancelar" }).click();
  await expect(pagina.locator(".painel-da-persona")).toHaveCount(0);
  await fotografarNosTemasENaTelaEstreita(pagina, info, "deletadas-vazia");

  const statusDaDelecao = await pagina.evaluate(
    async ([id, substituta_id]) =>
      (
        await fetch(`/api/personas/${String(id)}/deletar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ substituta_id }),
        })
      ).status,
    [REVISAO, DESENVOLVIMENTO],
  );
  expect(statusDaDelecao).toBe(204);
  await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
  await pagina
    .locator(`a[href="/personas/${String(REVISAO)}"]`)
    .first()
    .click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas/${String(REVISAO)}`);
  const revisao = painelDaPersona(pagina, "Revisão");
  await expect(revisao.getByText(/^Deletada em \d\d\/\d\d$/)).toBeVisible();
  await expect(listaDePersonas(pagina)).toHaveCount(1);
  await expect(listaDePersonas(pagina)).toContainText(/Revisão\s*Deletada em \d\d\/\d\d/);
  await expect(revisao.getByRole("button", { name: /Gerar outro rosto|Editar|Conversar|Deletar/ })).toHaveCount(0);

  const conteudoDasAbas: [aba: string, conteudo: string][] = [
    ["Memória", "memoria.md"],
    ["Aprendizados", "Nenhum aprendizado ainda."],
    ["Feedbacks", "apontar o arquivo e a linha"],
    ["Onde atua", "Não está alocada"],
    ["Métricas", "a nota e a reprovação do PR"],
    ["Prompt base", "Revis"],
    ["Histórico", "Nenhuma alteração desde o cadastro."],
  ];
  const painelDaAba = revisao.getByRole("tabpanel");
  for (const [aba, conteudo] of conteudoDasAbas) {
    await revisao.getByRole("tab", { name: aba }).click();
    await expect(painelDaAba).toContainText(conteudo);
    await expect(painelDaAba.locator("button:not([data-abrir]), textarea")).toHaveCount(0);
  }
  await revisao.getByRole("tab", { name: "Memória" }).click();
  await painelDaAba.getByRole("button", { name: "memoria.md" }).click();
  await expect(painelDaAba.locator("pre.prompt-da-persona")).toHaveText("Rodar o check antes de aprovar");
  await expect(painelDaAba.locator(".historico-da-memoria > li")).toHaveCount(1);
  await expect(painelDaAba.locator("button:not([data-abrir]), textarea")).toHaveCount(0);
  await fotografarNosTemasENaTelaEstreita(pagina, info, "deletada-em-leitura");

  await pagina.getByRole("link", { name: "Ver Personas Ativas" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas`);
  await expect(listaDePersonas(pagina)).toHaveCount(7);
  await pagina.getByRole("link", { name: "Ver Personas Deletadas" }).click();
  const recusa = "a persona Revisão não está deletada";
  await pagina.route(
    `**/api/personas/${String(REVISAO)}/restaurar`,
    (rota) => rota.fulfill({ status: 409, json: { erro: recusa } }),
    { times: 1 },
  );
  await revisao.getByRole("button", { name: "Restaurar" }).click();
  await expect(pagina.getByText(recusa)).toBeVisible();
  await expect(revisao.getByRole("button", { name: "Restaurar" })).toBeVisible();
  await revisao.getByRole("button", { name: "Restaurar" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas/${String(REVISAO)}`);
  await expect(revisao.getByRole("button", { name: "Editar" })).toBeVisible();
  await expect(revisao.getByRole("button", { name: "Conversar" })).toBeVisible();
  await expect(revisao.getByRole("button", { name: "Gerar outro rosto" })).toBeVisible();
  await expect(revisao.getByRole("button", { name: "Deletar" })).toBeVisible();
  await expect(revisao.getByText(/Deletada em/)).toHaveCount(0);
  await expect(listaDePersonas(pagina)).toHaveCount(8);
});

const configurarSegundoProjeto = (raiz: string): void => {
  const repositorio = join(raiz, "vitrine");
  mkdirSync(repositorio);
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarProjeto(
    banco,
    Projeto.parse({
      nome: "vitrine",
      branch_base: "main",
      chave_sonarqube: "vitrine",
      raiz_git: realpathSync(repositorio),
      hospedagem: "github",
    }),
  );
  banco.close();
};

const fotografarConfirmacao = async (pagina: Page, info: TestInfo, nome: string): Promise<void> => {
  for (const tema of ["light", "dark"] as const) {
    await pagina.locator("html").evaluate((html, escolhido) => {
      html.setAttribute("data-theme", escolhido);
    }, tema);
    await fotografar(pagina, info, `${nome}-${tema}`);
  }
  const tamanhoOriginal = pagina.viewportSize() ?? { width: 1440, height: 900 };
  await pagina.setViewportSize({ width: 375, height: 800 });
  await fotografar(pagina, info, `${nome}-estreita`);
  const sobraHorizontal = await pagina.getByRole("dialog").evaluate((dialogo) => {
    const { left, right } = dialogo.getBoundingClientRect();
    return Math.max(-left, right - window.innerWidth, dialogo.scrollWidth - dialogo.clientWidth);
  });
  expect(sobraHorizontal).toBeLessThanOrEqual(0);
  await pagina.setViewportSize(tamanhoOriginal);
};

const abrirConfirmacaoDeDeletar = async (pagina: Page, nome: string): Promise<Locator> => {
  await painelDaPersona(pagina, nome).getByRole("button", { name: "Deletar" }).click();
  const confirmacao = pagina.getByRole("dialog", { name: `Deletar ${nome}?` });
  await expect(confirmacao).toBeVisible();
  return confirmacao;
};

test("deletar pede confirmação e, da persona alocada, a substituta, que assume as etapas nos dois projetos (CA-1 a CA-6)", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  configurarSegundoProjeto(fabriquinha.raiz);
  await abrirPersonasPeloMenu(pagina);
  await listaDePersonas(pagina)
    .getByRole("link", { name: /Johnny Dev/ })
    .click();

  const confirmacao = await abrirConfirmacaoDeDeletar(pagina, "Johnny Dev");
  await expect(confirmacao.getByRole("listitem")).toHaveText([/^loja .*Implementar/, /^vitrine .*Implementar/]);
  await fotografarConfirmacao(pagina, info, "deletar-alocada");
  await confirmacao.getByRole("button", { name: "Cancelar" }).click();
  await expect(pagina.getByRole("dialog")).toHaveCount(0);
  await expect(listaDePersonas(pagina)).toHaveCount(8);

  await abrirConfirmacaoDeDeletar(pagina, "Johnny Dev");
  const substituta = confirmacao.getByLabel("Quem assume essas etapas");
  await expect(substituta.locator("option")).toHaveCount(8);
  await expect(substituta.locator("option", { hasText: "Johnny Dev" })).toHaveCount(0);
  await confirmacao.getByRole("button", { name: "Deletar persona" }).click();
  await expect(confirmacao.getByRole("alert")).toHaveText("Escolha quem assume essas etapas.");
  await expect(substituta).toHaveAttribute("aria-invalid", "true");
  await fotografarConfirmacao(pagina, info, "deletar-sem-substituta");
  await pagina.reload();
  await expect(listaDePersonas(pagina)).toHaveCount(8);

  await abrirConfirmacaoDeDeletar(pagina, "Johnny Dev");
  await substituta.selectOption({ label: "Revisão" });
  await confirmacao.getByRole("button", { name: "Deletar persona" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas`);
  await expect(listaDePersonas(pagina)).toHaveCount(7);
  await expect(listaDePersonas(pagina).filter({ hasText: "Johnny Dev" })).toHaveCount(0);
  for (const nome of ["loja", "vitrine"]) {
    await pagina.goto(`${fabriquinha.base}/config?projeto=${nome}`);
    await expect(pagina.getByLabel("Persona de Implementar").locator("option:checked")).toHaveText("Revisão");
  }

  await pagina.goto(`${fabriquinha.base}/personas/${String(ENCERRAMENTO)}`);
  const semAlocacao = await abrirConfirmacaoDeDeletar(pagina, "Encerramento");
  await expect(semAlocacao.getByRole("combobox")).toHaveCount(0);
  await semAlocacao.getByRole("button", { name: "Deletar persona" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/personas`);
  await expect(listaDePersonas(pagina)).toHaveCount(6);
  await expect(listaDePersonas(pagina).filter({ hasText: "Encerramento" })).toHaveCount(0);
});

test("a recusa da API aparece na confirmação, que fica aberta, e a persona continua na lista (CA-8)", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  await abrirPersonasPeloMenu(pagina);
  const confirmacao = await abrirConfirmacaoDeDeletar(pagina, "Desenvolvimento");
  await confirmacao.getByLabel("Quem assume essas etapas").selectOption({ label: "Revisão" });
  const statusDaDelecaoDaSubstituta = await pagina.evaluate(
    async (id) => (await fetch(`/api/personas/${String(id)}/deletar`, { method: "POST" })).status,
    REVISAO,
  );
  expect(statusDaDelecaoDaSubstituta).toBe(204);
  await confirmacao.getByRole("button", { name: "Deletar persona" }).click();
  await expect(confirmacao.getByRole("alert")).toContainText("a substituta Revisão foi deletada");
  await expect(confirmacao).toBeVisible();
  await fotografarConfirmacao(pagina, info, "deletar-recusada");
  await pagina.reload();
  await expect(listaDePersonas(pagina).filter({ hasText: "Desenvolvimento" })).toHaveCount(1);
});
