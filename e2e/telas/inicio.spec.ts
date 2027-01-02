/**
 * Início (comparacao-sdlc §9.1, "Board com demanda"): o mês numa linha, "Para você" com o que falta fazer em cada item, os
 * agentes trabalhando e o board recolhido só com as demandas em andamento, com as colunas por estado da demanda e, na
 * execução, por estado da rodada; prints a 1440 e 375 px, sem rolagem horizontal da página (o board, mais largo que a
 * página de 1180 px, rola dentro dele). As Pendências têm a cor da fase ou do erro, com contraste legível nos dois temas.
 */
import type { Locator, Page, TestInfo } from "@playwright/test";
import type { PassoPi } from "../../apoio-testes/falsos/pi_falso.ts";
import { gravarAgregadoPronto, montarAgregadoDemanda } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { Endereco } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { hora } from "../../src/server/web/apresentacao/render.ts";
import { fotografar, projeto, expect, test } from "../apoio.ts";
import {
  semearDemandaConcluida,
  semearDemandaAguardandoMerge,
  semearDemandaOciosa,
  semearDemandas,
  semearDemandasDaPrevisao,
  semearHistoricoDaPrevisao,
  semearPlanejamentoComPi,
  semearTicketAberto,
} from "../demandas-apoio.ts";
import {
  aparenciaDe,
  type CorDaPendencia,
  corDoToken,
  PENDENCIAS_ESPERADAS,
  semearPendencias,
  TOKEN_DA_COR,
} from "../pendencias-apoio.ts";

/** A sessão autônoma do I-206.T3 com a execução aberta e o grupo do pi gravado: o pi roda. */
function sessaoRodando(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-i206-t3', 'ticket', 'I-206.T3', 'I-206', 'autonomo', 'c1');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha, grupo_processo) VALUES ('x1', 's-i206-t3', '${new Date().toISOString()}', NULL, 0, 4242);
  `);
  banco.close();
}

const abrirOBoard = async (pagina: Page): Promise<void> => {
  const board = pagina.locator("details[data-board]");
  await board.locator("summary").click();
  await expect(board).toHaveAttribute("open", "");
};

const coluna = (pagina: Page, nome: string): Locator =>
  pagina.locator(".coluna", { has: pagina.locator(".coluna-cabeca", { hasText: new RegExp(`^${nome} \\d`) }) });

test("o Início mostra o que aguarda, os agentes trabalhando e o board das demandas em andamento, e se atualiza sozinho", async ({
  pagina,
  fabriquinha,
}, info) => {
  const erros: string[] = [];
  pagina.on("console", (m) => {
    if (m.type() === "error") erros.push(m.text());
  });
  pagina.on("pageerror", (e) => erros.push(e.message));
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  sessaoRodando(fabriquinha.raiz);
  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  await nav.getByRole("link", { name: "Métricas" }).click();
  await nav.getByRole("link", { name: /^Para você/ }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/home`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Para você");
  await expect(pagina.locator(".inicio-mes")).toHaveText(
    /^\p{Lu}\p{Ll}+ · US\$ \d+,\d{2} · \d+ demandas? concluídas?$/u,
  );
  await expect(pagina.locator(".inicio-mes")).toHaveAttribute("href", "/metrics");

  const aguarda = pagina.getByRole("region", { name: "Itens que esperam você" });
  await expect(pagina.locator(".inicio-espera")).toHaveText(/^3 itens · o mais antigo espera há /);
  await expect(nav.getByRole("link", { name: /^Para você/ }).locator(".contador")).toHaveText("3");
  await expect(aguarda.locator(".pendencia-acao")).toHaveText([
    "Decidir rodada",
    "Reabrir o ticket",
    "Aprovar demanda",
  ]);
  await expect(aguarda.locator(".pendencia").first()).toContainText("I-206.R1");
  await expect(aguarda.locator("button")).toHaveCount(0);
  await expect(aguarda.locator(".pendencia").first().locator(".pendencia-contexto")).toContainText("destrava 1");
  await expect(aguarda.locator(".pendencia-contexto", { hasText: "destrava" })).toHaveCount(1);

  const agentes = pagina.getByRole("region", { name: "Agentes trabalhando" });
  await expect(agentes).toContainText("1 em andamento");
  await expect(agentes.locator(".rodando-linha")).toHaveCount(1);
  await expect(agentes.locator(".rodando-linha")).toContainText("I-206.T3");

  const regiaoDoBoard = pagina.getByRole("region", { name: "Board" });
  await expect(regiaoDoBoard).toContainText("3 demandas em andamento");
  await expect(regiaoDoBoard.locator(".board-etapas")).toBeHidden();
  await abrirOBoard(pagina);
  await expect(regiaoDoBoard).not.toContainText("I-217");
  const pr = coluna(pagina, "Aprovação do PR");
  await expect(pr.locator(".cartao")).toHaveCount(1);
  await expect(pr.locator(".cartao")).toContainText("I-206.R1");
  await expect(pr.locator(".cartao")).toContainText("aguarda você · gate");
  const desenvolvimento = coluna(pagina, "Desenvolvimento");
  await expect(desenvolvimento.locator(".cartao .id")).toHaveText(["I-206.R2", "I-207.R1"]);
  await expect(desenvolvimento.locator(".cartao").first()).toContainText(
    "I-206.T3 implementação · autônoma · sessão pi ativa",
  );
  await expect(desenvolvimento.locator(".cartao").first()).toContainText("em execução ·");
  await expect(desenvolvimento.locator(".cartao").last()).toContainText("aguarda você · bloqueado");
  await expect(desenvolvimento.locator(".cartao").last()).toContainText("bloqueada por I-206");
  await expect(desenvolvimento.locator(".cartao").last().locator(".pill .mono")).toHaveText("I-206");
  await expect(coluna(pagina, "Aprovação da demanda").locator(".cartao")).toContainText("aguarda você · gate");
  await expect(pagina.locator(".coluna-gate")).toHaveCount(3);

  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    const medidas = await pagina.evaluate(() => {
      const etapas = document.querySelector(".board-etapas");
      if (!etapas) throw new Error("o board não está na página");
      return {
        paginaRola: document.documentElement.scrollWidth > innerWidth,
        boardRola: etapas.scrollWidth > etapas.clientWidth,
        enderecosQuebrados: [...etapas.querySelectorAll(".id, .mono, .endereco")]
          .filter((e) => e.getClientRects().length > 1)
          .map((e) => e.textContent),
      };
    });
    expect(medidas.paginaRola).toBe(false);
    expect(medidas.boardRola, `o board rola dentro dele a ${String(largura)} px`).toBe(true);
    expect(medidas.enderecosQuebrados, "endereço quebrado no board").toEqual([]);
    await fotografar(pagina, info, `inicio-${String(largura)}`);
  }
  await pagina.setViewportSize({ width: 1440, height: 900 });

  semearDemandaOciosa(fabriquinha.raiz);
  await expect(regiaoDoBoard).toContainText("4 demandas em andamento", { timeout: 10_000 });
  await expect(coluna(pagina, "Aprovação da demanda").locator(".cartao .id")).toHaveText(["I-208", "I-209"]);

  await aguarda.getByRole("link", { name: /Decidir rodada/ }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-206`);
  await expect(nav.getByRole("link", { name: /^Para você/ })).toHaveAttribute("aria-current", "page");
  await pagina.getByRole("link", { name: "← Para você" }).click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/home`);
  await abrirOBoard(pagina);
  await coluna(pagina, "Desenvolvimento").locator(".cartao").last().click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-207`);
  expect(erros).toEqual([]);
});

test("o mês numa linha mostra o custo com ≥ e o aviso quando uma sessão não trouxe custo", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  const agora = new Date().toISOString();
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-com-custo', 'ticket', 'I-206.T1', 'I-206', 'autonomo', 'c1'), ('s-sem-custo', 'ticket', 'I-206.T2', 'I-206', 'autonomo', 'c2');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES
      ('xc', 's-com-custo', '${agora}', '${agora}', 0), ('xs', 's-sem-custo', '${agora}', '${agora}', 0);
    INSERT INTO uso_modelo_execucao (execucao_id, modelo_provedor, modelo_nome, tokens_entrada, tokens_saida, tokens_cache_leitura, tokens_cache_escrita, custo) VALUES
      ('xc', 'anthropic', 'claude-sonnet-5-5', 1000, 500, 0, 0, 4.2),
      ('xs', 'anthropic', 'claude-sonnet-5-5', 2000, 500, 0, 0, NULL);
  `);
  banco.close();
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.locator(".inicio-mes")).toContainText(" · ≥ US$ 4,20 (1 sessão sem custo) · ");
});

test("sem nada em andamento, o Início diz que nada aguarda nem roda e mostra as colunas vazias", async ({ pagina }) => {
  await expect(pagina.getByText("Nada aguarda você agora.")).toBeVisible();
  await expect(pagina.getByRole("region", { name: "Itens que esperam você" })).toHaveCount(0);
  await expect(pagina.getByText("Nenhuma sessão rodando.")).toBeVisible();
  await expect(pagina.getByRole("region", { name: "Problemas pós-encerramento" })).toHaveCount(0);
  await expect(pagina.getByRole("region", { name: "Board" })).toContainText("0 demandas em andamento");
  await abrirOBoard(pagina);
  await expect(pagina.locator(".coluna-vazia")).toHaveCount(11);
});

/** O que falta fazer em cada Pendência do cenário, como "Para você" o diz. */
const O_QUE_FALTA_FAZER: Readonly<Record<string, string>> = {
  "I-301": "Aprovar planejamento",
  "I-302.T1": "Reabrir o ticket",
  "I-303.R1": "Responder",
  "I-304": "Ver a demanda",
  "I-305": "Integrar PR #12",
  "I-306.T1": "Executar",
  "I-307": "Aprovar demanda",
  "I-308.R1": "Decidir rodada",
};

test("o Início lista uma Pendência de cada fase e de cada erro, inclusive o merge final, e a navegação conta as oito", async ({
  pagina,
  fabriquinha,
}) => {
  semearPendencias(fabriquinha.raiz);
  const nav = pagina.getByRole("navigation", { name: "Páginas" });
  await nav.getByRole("link", { name: "Métricas" }).click();
  await nav.getByRole("link", { name: /^Para você/ }).click();
  const aguarda = pagina.getByRole("region", { name: "Itens que esperam você" });
  await expect(pagina.locator(".inicio-espera")).toHaveText(/^8 itens · /);
  await expect(nav.getByRole("link", { name: /^Para você/ }).locator(".contador")).toHaveText("8");
  await expect(aguarda.locator(".pendencia-acao")).toHaveText(
    PENDENCIAS_ESPERADAS.map((pendenciaEsperada) => O_QUE_FALTA_FAZER[pendenciaEsperada.item] ?? ""),
  );
  for (const [i, { item }] of PENDENCIAS_ESPERADAS.entries()) {
    await expect(aguarda.locator(".pendencia").nth(i)).toContainText(item);
  }
});

interface LinhaMedida {
  ref: string;
  acao: string;
  cor: string | undefined;
  corDaAcao: string;
  fundo: string;
}

const COR_DAS_PENDENCIAS: readonly CorDaPendencia[] = ["verde", "amarela", "vermelha"];

const demandaDoItem = (item: string): string => /^I-\d+/.exec(item)?.[0] ?? item;

/** Mede todas as linhas de "Para você" numa avaliação só: o Início se redesenha a cada 5 s e troca os nós. */
const medirLinhasDasPendencias = (pagina: Page, cores: readonly CorDaPendencia[]): Promise<LinhaMedida[]> =>
  pagina.evaluate((nomesDeCor) => {
    const fundoDe = (no: Element | null): string => {
      for (let atual = no; atual; atual = atual.parentElement) {
        const fundo = getComputedStyle(atual).backgroundColor;
        if (fundo !== "transparent" && !fundo.endsWith(", 0)")) return fundo;
      }
      return "rgb(255, 255, 255)";
    };
    return [...document.querySelectorAll(".inicio-pendencias .pendencia")].map((linha) => {
      const acao = linha.querySelector(".pendencia-acao");
      return {
        ref: linha.querySelector(".pendencia-item")?.textContent ?? "",
        acao: acao?.textContent ?? "",
        cor: nomesDeCor.find((nome) => linha.classList.contains(nome)),
        corDaAcao: acao ? getComputedStyle(acao).color : "",
        fundo: fundoDe(acao),
      };
    });
  }, cores);

const medirMarcasDoBoard = (pagina: Page): Promise<{ ref: string; cor: string }[]> =>
  pagina.evaluate(() =>
    [...document.querySelectorAll(".board-etapas .cartao")].flatMap((cartao) =>
      [...cartao.querySelectorAll(".pill")]
        .filter((marca) => marca.textContent.startsWith("aguarda você"))
        .map((marca) => ({ ref: cartao.querySelector(".id")?.textContent ?? "", cor: getComputedStyle(marca).color })),
    ),
  );

function luminanciaRelativa(cor: string): number {
  const canais = (cor.match(/[\d.]+/g) ?? []).slice(0, 3).map((canal) => {
    const proporcao = Number(canal) / 255;
    return proporcao <= 0.03928 ? proporcao / 12.92 : ((proporcao + 0.055) / 1.055) ** 2.4;
  });
  if (canais.length < 3) throw new Error(`cor ilegível: ${cor}`);
  return [0.2126, 0.7152, 0.0722].reduce((soma, peso, i) => soma + peso * (canais[i] ?? 0), 0);
}

function contraste(texto: string, fundo: string): number {
  const [maisClara, maisEscura] = [luminanciaRelativa(texto), luminanciaRelativa(fundo)].sort((a, b) => b - a);
  return ((maisClara ?? 0) + 0.05) / ((maisEscura ?? 0) + 0.05);
}

test("cada Pendência tem o que falta fazer na cor da fase ou do erro, igual em Para você, no board, no quadro e no Projeto", async ({
  pagina,
  fabriquinha,
}) => {
  semearPendencias(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.getByRole("region", { name: "Itens que esperam você" }).locator(".pendencia")).toHaveCount(
    PENDENCIAS_ESPERADAS.length,
  );
  const linhas = await medirLinhasDasPendencias(pagina, COR_DAS_PENDENCIAS);
  const corDaLinhaPorItem = new Map<string, string>();
  for (const { item } of PENDENCIAS_ESPERADAS) {
    const { cor } = aparenciaDe(item);
    const token = await corDoToken(pagina, TOKEN_DA_COR[cor]);
    const linha = linhas.find((linhaMedida) => linhaMedida.ref === item);
    expect(linha, item).toMatchObject({ acao: O_QUE_FALTA_FAZER[item], cor, corDaAcao: token });
    corDaLinhaPorItem.set(item, token);
  }

  const marcasDoBoard = await medirMarcasDoBoard(pagina);
  expect(marcasDoBoard).toHaveLength(PENDENCIAS_ESPERADAS.length);
  for (const marca of marcasDoBoard) {
    const linha = linhas.find((linhaMedida) => demandaDoItem(linhaMedida.ref) === demandaDoItem(marca.ref));
    expect(marca.cor, `a marca do board de ${marca.ref}`).toBe(linha?.corDaAcao);
  }

  await pagina.goto(`${fabriquinha.base}/projects/loja/demandas`);
  await expect(pagina.locator(".dm-cartao .pill", { hasText: "aguarda você" })).toHaveCount(
    PENDENCIAS_ESPERADAS.length,
  );
  const marcasDoQuadro = await pagina.evaluate(() =>
    [...document.querySelectorAll(".dm-cartao .pill")]
      .filter((marca) => marca.textContent.startsWith("aguarda você"))
      .map((marca) => ({ texto: marca.textContent, cor: getComputedStyle(marca).color })),
  );
  await pagina.goto(`${fabriquinha.base}/projects/loja`);
  await expect(pagina.locator("[data-pendencia]")).toHaveCount(PENDENCIAS_ESPERADAS.length);
  const marcasDoProjeto = await pagina.evaluate(() =>
    [...document.querySelectorAll("[data-pendencia]")].map((situacao) => ({
      item: situacao.getAttribute("data-item"),
      cor: getComputedStyle(situacao).color,
    })),
  );
  for (const { item } of PENDENCIAS_ESPERADAS) {
    const esperada = corDaLinhaPorItem.get(item);
    expect(marcasDoQuadro.find((m) => m.texto.endsWith(` · ${item}`))?.cor, `o quadro de ${item}`).toBe(esperada);
    expect(marcasDoProjeto.find((m) => m.item === item)?.cor, `o Projeto de ${item}`).toBe(esperada);
  }
});

const TEMAS = [
  { tema: "dark", nome: "escuro" },
  { tema: "light", nome: "claro" },
] as const;

test("o que falta fazer, em cada cor, tem contraste de ao menos 4,5:1 contra a linha nos temas claro e escuro, e cada cor tem print", async ({
  pagina,
  fabriquinha,
}, info) => {
  semearPendencias(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/home`);
  const aguarda = pagina.getByRole("region", { name: "Itens que esperam você" });
  await expect(aguarda.locator(".pendencia")).toHaveCount(PENDENCIAS_ESPERADAS.length);
  for (const { tema, nome } of TEMAS) {
    await pagina.evaluate((aplicado) => {
      document.documentElement.dataset.theme = aplicado;
    }, tema);
    await expect(pagina.locator("html")).toHaveAttribute("data-theme", tema);
    const linhas = await medirLinhasDasPendencias(pagina, COR_DAS_PENDENCIAS);
    for (const cor of COR_DAS_PENDENCIAS) {
      const daCor = linhas.filter((linhaMedida) => linhaMedida.cor === cor);
      expect(daCor.length, `linhas ${cor}`).toBeGreaterThan(0);
      for (const linha of daCor) {
        expect(
          contraste(linha.corDaAcao, linha.fundo),
          `${linha.acao} (${cor}) no tema ${nome}`,
        ).toBeGreaterThanOrEqual(4.5);
      }
      const caminho = info.outputPath(`pendencia-${cor}-${nome}.png`);
      await aguarda.locator(`.pendencia.${cor}`).first().screenshot({ path: caminho });
      await info.attach(`pendencia-${cor}-${nome}`, { path: caminho, contentType: "image/png" });
    }
  }
});

const roteiroDoPiParado: PassoPi[] = [{ termina: "trava" }];

test.describe("I-281 CA-3", () => {
  test.use({ roteiroDoPi: roteiroDoPiParado });
  test("os agentes trabalhando do Início mostram por que o ticket parado não foi despachado", async ({
    pagina,
    fabriquinha,
  }) => {
    test.setTimeout(120_000);
    projeto(fabriquinha.raiz, "UPDATE configuracao SET limite_paralelismo = 1, agendador_ativo = 1, intervalo_min = 1");
    semearTicketAberto(fabriquinha.raiz);
    semearPlanejamentoComPi(fabriquinha.raiz, "Exportar pedidos em CSV");
    await pagina.goto(`${fabriquinha.base}/demandas/I-230`);
    await pagina.getByRole("button", { name: "Executar agora" }).click();
    await expect(pagina.locator(".dm-ticket", { hasText: "I-230.T1" })).toContainText(
      /Sessão pi ativa|Em execução \(sistema\)/,
    );

    await pagina.goto(`${fabriquinha.base}/home`);
    const parado = pagina
      .getByRole("region", { name: "Agentes trabalhando" })
      .locator(".rodando-linha", { hasText: "parado" });
    await expect(parado).toContainText("I-216.T1", { timeout: 90_000 });
    await expect(parado).toContainText("Limite de paralelismo cheio: 1 de 1 em uso");
  });
});

const HISTORICO_DA_PREVISAO = { planejar: 30, implementar: 20, revisar_rodada: 10, encerrar_rodada: 5 };

test("CA-1, CA-8 e CA-9: o Início prevê o total e cada demanda até o gate, e deixa fora a falha e as paradas num gate", async ({
  page,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearHistoricoDaPrevisao(fabriquinha.raiz, HISTORICO_DA_PREVISAO);
  semearDemandasDaPrevisao(fabriquinha.raiz);
  await page.goto(fabriquinha.link);
  const bloco = page.locator(".bloco-previsao");
  await expect(bloco.locator(".previsao-total")).toHaveText(/^todas nos gates em ~.+ · por volta de \d{2}:\d{2}$/);
  const calculada = bloco.locator(".previsao-calculada");
  await expect(calculada).toHaveText(/^calculada às \d{2}:\d{2}$/);
  const horarioDoCalculo = await calculada.textContent();
  await page.reload();
  await expect(page.locator(".bloco-previsao .previsao-calculada")).toHaveText(horarioDoCalculo ?? "");
  const linhas = bloco.locator(".linha-previsao");
  await expect(linhas).toHaveCount(3);
  const linhaDe = (demanda: string) => linhas.filter({ has: page.getByRole("link", { name: demanda, exact: true }) });
  await expect(linhaDe("I-240")).toContainText(/gate_planejamento\s+~(29|30) min · por volta de \d{2}:\d{2}/);
  await expect(linhaDe("I-241")).toContainText(/gate_pr\s+~(18|19|20) min · por volta de \d{2}:\d{2}/);
  await expect(linhaDe("I-242")).toContainText("sem previsão");
  await expect(linhaDe("I-242")).toContainText("o ticket 1 falhou e espera o Auditor");
  await expect(bloco).not.toContainText("I-243");
  await expect(bloco).not.toContainText("I-218");
});

test("CA-11: com todas as demandas paradas num gate ou concluídas, o Início diz que nada anda até os gates", async ({
  page,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandaOciosa(fabriquinha.raiz);
  semearDemandaAguardandoMerge(fabriquinha.raiz);
  semearDemandaConcluida(fabriquinha.raiz);
  await page.goto(fabriquinha.link);
  const bloco = page.locator(".bloco-previsao");
  await expect(bloco).toContainText("nenhum trabalho em andamento até os gates");
  await expect(bloco.locator(".previsao-total")).toHaveCount(0);
  await expect(bloco.locator(".linha-previsao")).toHaveCount(0);
});

const instanteDoProblema = "2026-12-10T12:00:00.000Z";

const ticketDoProblema = (demanda_id: string, ticket_id: number, etapa: string, status: string) => ({
  demanda_id,
  ticket_id,
  etapa,
  estado: status,
  estado_alterado_em: instanteDoProblema,
  criado_por: { tipo: "fabriquinha" },
});

const motivoLongoDoEncerramento =
  "o PR final não abriu porque a plataforma recusou a publicação da branch da rodada depois de três tentativas seguidas com erro de permissão no repositório remoto do projeto";

const tituloLongoDaTravada = "Publicar a branch da rodada no repositório remoto antes de abrir o PR final da demanda";

function semearDemandasQueVoltaramDoEncerramento(raiz: string, motivoDaTravada = "o PR final não abriu"): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-250", "revisar_demanda", {
      tickets: [ticketDoProblema("I-250", 1, "revisar_demanda", "aberto")],
      problemas: [
        {
          demanda_id: "I-250",
          numero: 1,
          origem: "fabriquinha",
          passo: "check_final",
          descricao: "o check final falhou",
          registrado_em: instanteDoProblema,
          ticket_id: 1,
        },
      ],
    }),
  );
  const travada = montarAgregadoDemanda("I-251", "encerrar_demanda", {
    tickets: [ticketDoProblema("I-251", 1, "encerrar_demanda", "falhou")],
    tentativas: [
      {
        ticket: Endereco.doTicket("I-251", 1),
        numero: 1,
        inicio: instanteDoProblema,
        fim: instanteDoProblema,
        processo_id: "x1",
        resultado: { tipo: "interrompida", por: { tipo: "fabriquinha" }, motivo: motivoDaTravada },
      },
    ],
  });
  gravarAgregadoPronto(banco, { ...travada, demanda: { ...travada.demanda, titulo: tituloLongoDaTravada } });
  banco.close();
}

test("CA-6 e CA-7: o Início lista a demanda reaberta e a travada no encerramento, com o passo ou o motivo e o link da página", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandasQueVoltaramDoEncerramento(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/home`);
  const bloco = pagina.getByRole("region", { name: "Problemas pós-encerramento" });
  await expect(bloco.locator(".rodando-linha")).toHaveCount(2);
  const reaberta = bloco.locator(".rodando-linha", { hasText: "I-250" });
  await expect(reaberta).toContainText("problema no passo check final");
  await expect(reaberta).toContainText("reaberta");
  await expect(reaberta).toHaveAttribute("href", "/demandas/I-250");
  const travada = bloco.locator(".rodando-linha", { hasText: "I-251" });
  await expect(travada).toContainText("o PR final não abriu");
  await expect(travada).toContainText("travada no encerramento");
  await travada.click();
  await expect(pagina).toHaveURL(`${fabriquinha.base}/demandas/I-251`);
});

for (const largura of [1440, 375]) {
  test(`CA-6 e CA-7: a ${String(largura)} px o passo e o motivo longo aparecem inteiros no bloco de problemas, sem corte nem estouro`, async ({
    pagina,
    fabriquinha,
  }) => {
    projeto(fabriquinha.raiz);
    semearDemandasQueVoltaramDoEncerramento(fabriquinha.raiz, motivoLongoDoEncerramento);
    await pagina.setViewportSize({ width: largura, height: 900 });
    await pagina.goto(`${fabriquinha.base}/home`);
    const bloco = pagina.getByRole("region", { name: "Problemas pós-encerramento" });
    await expect(bloco.locator(".problema-detalhe")).toHaveText([
      "problema no passo check final",
      motivoLongoDoEncerramento,
    ]);
    const medidas = await bloco.evaluate((secao) => ({
      blocoEstoura: secao.scrollWidth > secao.clientWidth,
      paginaRola: document.documentElement.scrollWidth > innerWidth,
      detalhesCortados: [...secao.querySelectorAll(".problema-detalhe")]
        .filter((e) => e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight)
        .map((e) => e.textContent),
      linhasForaDoBloco: [...secao.querySelectorAll(".problema-linha")]
        .filter((linha) => linha.getBoundingClientRect().right > secao.getBoundingClientRect().right)
        .map((linha) => linha.textContent),
      titulosCortados: [...secao.querySelectorAll(".problema-titulo")]
        .filter((e) => getComputedStyle(e).textOverflow === "ellipsis" || getComputedStyle(e).whiteSpace === "nowrap")
        .map((e) => e.textContent),
      sobraDoTextoNaLinha: [...secao.querySelectorAll(".problema-linha")].map((linha) =>
        Math.round(
          linha.getBoundingClientRect().width -
            (linha.querySelector(".problema-texto")?.getBoundingClientRect().width ?? 0),
        ),
      ),
      situacoesSemCorDePerigo: [...secao.querySelectorAll(".problema-linha")]
        .filter((linha) => {
          const situacao = linha.querySelector(".problema-situacao");
          const pontoDePerigo = linha.querySelector(".problema-ponto");
          return (
            !situacao ||
            !pontoDePerigo ||
            getComputedStyle(situacao).color !== getComputedStyle(pontoDePerigo).backgroundColor
          );
        })
        .map((linha) => linha.textContent),
    }));
    expect(medidas.blocoEstoura, "o bloco estoura a largura").toBe(false);
    expect(medidas.paginaRola, "a página rola na horizontal").toBe(false);
    expect(medidas.detalhesCortados, "passo ou motivo cortado").toEqual([]);
    expect(medidas.linhasForaDoBloco, "linha fora do bloco").toEqual([]);
    expect(medidas.titulosCortados, "título cortado").toEqual([]);
    expect(medidas.situacoesSemCorDePerigo, "situação sem a cor de perigo").toEqual([]);
    await expect(bloco.locator(".problema-titulo")).toHaveText(["demanda I-250", tituloLongoDaTravada]);
    if (largura === 375) expect(medidas.sobraDoTextoNaLinha, "o texto não ocupa a largura da linha").toEqual([0, 0]);
  });
}

const MOTIVO_LONGO_DA_FALHA =
  "o registro de pacotes interno não respondeu depois de três tentativas seguidas, com tempo esgotado em https://registro.exemplo.interno/pacotes/loja";

function semearTicketQueVoltaSozinho(raiz: string): string {
  const agora = new Date().toISOString();
  const banco = abrirBancoDaFabriquinha(raiz);
  gravarAgregadoPronto(
    banco,
    montarAgregadoDemanda("I-488", "em_execucao", {
      rodadas: [
        {
          demanda_id: "I-488",
          rodada_id: 1,
          titulo: "rodada 1",
          estado: "implementar",
          estado_alterado_em: agora,
          e2e: false,
          branch: "fabriquinha/I-488-1",
        },
      ],
      tickets: [
        {
          demanda_id: "I-488",
          ticket_id: 1,
          rodada_id: 1,
          etapa: "implementar",
          estado: "falhou",
          estado_alterado_em: agora,
          criado_por: { tipo: "fabriquinha" },
        },
      ],
      tentativas: [
        {
          ticket: Endereco.doTicket("I-488", 1),
          numero: 1,
          processo_id: "x488",
          inicio: agora,
          fim: agora,
          resultado: {
            tipo: "falha_infraestrutura",
            causa: "servico_externo_inacessivel",
            motivo: MOTIVO_LONGO_DA_FALHA,
          },
        },
      ],
    }),
  );
  banco.exec(`
    INSERT INTO trabalho_agentico VALUES ('s-i488-t1', 'ticket', 'I-488.T1', 'I-488', 'autonomo', 'c488');
    INSERT INTO processo_do_trabalho (id, trabalho_id, inicio, fim, falha) VALUES ('x488', 's-i488-t1', '${agora}', '${agora}', 1);
  `);
  banco.close();
  return new Date(Date.parse(agora) + 120_000).toISOString();
}

async function fotografarSemRolagemHorizontal(pagina: Page, info: TestInfo, nome: string): Promise<void> {
  for (const largura of [1440, 375]) {
    await pagina.setViewportSize({ width: largura, height: 900 });
    expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth), nome).toBe(true);
    await fotografar(pagina, info, `${nome}-${String(largura)}`);
  }
}

test("I-488: o ticket que volta sozinho diz quando no Início e na demanda, conta em Para você e sai ao ser reaberto", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  const voltaEm = semearTicketQueVoltaSozinho(fabriquinha.raiz);
  const aguarda = pagina.getByRole("region", { name: "Itens que esperam você" });
  const contador = pagina
    .getByRole("navigation", { name: "Páginas" })
    .getByRole("link", { name: /^Para você/ })
    .locator(".contador");
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(aguarda.locator(".pendencia")).toContainText("Volta sozinho quando o despacho for religado");
  await expect(aguarda.locator(".pendencia")).not.toContainText("Bloqueado");
  await expect(aguarda.locator(".pendencia")).not.toHaveClass(/vermelha/);
  await expect(contador).toHaveText("1");

  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  banco.exec("UPDATE configuracao SET agendador_ativo = 1");
  banco.close();
  const quandoVolta = `Volta sozinho às ${hora(voltaEm)}`;
  await expect(aguarda.locator(".pendencia")).toContainText(`${quandoVolta} · ${MOTIVO_LONGO_DA_FALHA}`, {
    timeout: 15_000,
  });
  await fotografarSemRolagemHorizontal(pagina, info, "inicio-volta-sozinho");

  await pagina.goto(`${fabriquinha.base}/sessions/s-i488-t1`);
  const pilula = pagina.locator(".identificacao-da-sessao .pill");
  await expect(pilula).toHaveText(`aguarda você · volta sozinho às ${hora(voltaEm)}`);
  await expect(pilula).toHaveClass(/pill-aguarda/);
  const cabeComOTextoMaisLongo = await pilula.evaluate((no) => {
    no.textContent = "aguarda você · volta sozinho quando o conjunto do Docker for conferido";
    return document.documentElement.scrollWidth <= innerWidth;
  });
  expect(cabeComOTextoMaisLongo).toBe(true);
  await pagina.getByRole("button", { name: "Detalhes da sessão" }).click();
  await expect(pagina.locator(".pendencias-da-sessao")).toContainText(`${quandoVolta} · ${MOTIVO_LONGO_DA_FALHA}`);
  await fotografar(pagina, info, "chat-volta-sozinho-375");

  await pagina.goto(`${fabriquinha.base}/demandas/I-488`);
  const link = pagina
    .getByRole("region", { name: "Aguarda você" })
    .getByRole("link", { name: /Reabrir o ticket I-488\.T1: Volta sozinho às / });
  await expect(link).toContainText(`${quandoVolta} · ${MOTIVO_LONGO_DA_FALHA}`);
  await fotografarSemRolagemHorizontal(pagina, info, "demanda-volta-sozinho");
  await link.click();
  await expect(pagina.locator("#I-488\\.T1")).toBeInViewport();
  await pagina.getByLabel(/Instrução/).fill("tente de novo");
  await pagina.getByRole("button", { name: "Reabrir" }).click();
  await expect(pagina.getByRole("region", { name: "Aguarda você" })).toHaveCount(0);

  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.locator(".inicio-espera")).toBeVisible();
  await expect(aguarda.getByText("Volta sozinho")).toHaveCount(0);
});

test("CA-8: sem demanda reaberta nem travada no encerramento, o Início não mostra o bloco de problemas", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearDemandas(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/home`);
  await expect(pagina.getByRole("heading", { level: 1 })).toHaveText("Para você");
  await expect(pagina.getByRole("region", { name: "Problemas pós-encerramento" })).toHaveCount(0);
});
