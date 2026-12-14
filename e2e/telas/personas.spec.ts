/**
 * Personas (I-345): o menu lista as três padrão e abre a primeira, que mostra onde atua; cria a Arquiteta, que vai à
 * alocação da Configuração; edita o effort e confere o histórico; o e-mail inválido mostra o erro no campo; e a página da
 * demanda mostra a autoria e os selos que levam a /personas/:id.
 */
import type { Page } from "@playwright/test";
import {
  abrirTrabalhoDoAgente,
  gravarAgregadoPronto,
  montarAgregadoDemanda,
  montarRodada,
  montarTicket,
} from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test, type Fabriquinha } from "../apoio.ts";

const DESENVOLVIMENTO = 1;
const REVISAO = 2;
const ENCERRAMENTO = 3;
const EM = "2026-10-11T12:00:00.000Z";

const abrirPersonasPeloMenu = async (pagina: Page): Promise<void> => {
  await pagina.getByRole("navigation", { name: "Páginas" }).getByRole("link", { name: "Personas" }).click();
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Personas");
};

const preencherArquiteta = async (pagina: Page, email: string): Promise<void> => {
  await pagina.getByLabel("Nome", { exact: true }).fill("Arquiteta");
  await pagina.getByLabel("Papel").fill("Desenha a solução antes de implementar");
  await pagina.getByLabel("Autor Git · nome").fill("Arquiteta");
  await pagina.getByLabel("Autor Git · e-mail").fill(email);
  await pagina.getByLabel("Modelo (provedor/nome)").fill("claude-bridge/claude-opus-5-5");
  await pagina.getByLabel("Effort").selectOption("high");
  await pagina.getByLabel("Prompt base").fill("Você é a Arquiteta: desenha antes de implementar.");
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
