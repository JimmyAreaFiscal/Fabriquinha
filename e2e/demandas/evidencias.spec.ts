import type { Locator, Page, TestInfo } from "@playwright/test";
import { projeto, expect, test } from "../apoio.ts";
import {
  EVIDENCIAS_DOS_OUTROS_20_TIPOS,
  semearEvidenciasSemVisualizacaoPropria,
  semearPlanoDeTresRodadas,
  semearPlanoGrande,
  semearUmaEvidenciaDeCadaTipo,
} from "../demandas-apoio.ts";

const CAIXA = "dialog[open]";

async function abrirEvidenciaNaCaixa(pagina: Page, base: string, demanda: string, chip: string): Promise<Locator> {
  await pagina.goto(`${base}/demandas/${demanda}`);
  await pagina.locator(`.dm-artefatos button[data-titulo="${chip}"]`).click();
  const caixa = pagina.locator(CAIXA);
  await expect(caixa.locator("[data-caixa-titulo]")).toHaveText(chip);
  return caixa;
}

const abrirOPlano = (pagina: Page, base: string, demanda: string): Promise<Locator> =>
  abrirEvidenciaNaCaixa(pagina, base, demanda, "Plano");

async function abrirChipDaEvidenciaDaDemanda(pagina: Page, nome: string): Promise<Locator> {
  await pagina.locator(`.dm-artefatos [data-evidencia="${nome} · demanda"]`).click();
  const caixa = pagina.locator(CAIXA);
  await expect(caixa.locator("[data-caixa-titulo]")).toHaveText(nome);
  await expect(caixa.locator(".caixa-origem")).toHaveText(/^Da demanda · /);
  return caixa;
}

async function abrirOsDadosDaLimpeza(pagina: Page): Promise<Locator> {
  await pagina.locator('.dm-artefatos [data-evidencia="Demonstração da limpeza · demanda"]').click();
  const caixa = pagina.locator(CAIXA);
  await caixa.getByRole("button", { name: "Dados" }).click();
  await expect(caixa.getByRole("button", { name: "Dados" })).toHaveAttribute("aria-pressed", "true");
  await expect(caixa.locator("[data-caixa-titulo]")).toHaveText("Demonstração da limpeza");
  return caixa;
}

test("CA-1 a CA-3: o plano abre em Rodadas, na ordem de execução, com os critérios da demanda", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanoDeTresRodadas(fabriquinha.raiz);
  const caixa = await abrirOPlano(pagina, fabriquinha.base, "I-220");

  await expect(caixa.getByRole("tab", { selected: true })).toHaveText("Rodadas");
  await expect(caixa.locator("pre")).toHaveCount(0);
  const rodadas = caixa.locator(".ev-rodada");
  await expect(rodadas).toHaveCount(3);
  const cabeca = (posicao: number) => rodadas.nth(posicao).locator(":scope > .ev-cabeca");
  await expect(cabeca(0)).toContainText("R1");
  await expect(cabeca(0)).toContainText("Guardar o cupom na sessão");
  await expect(cabeca(1)).toContainText("R2");
  await expect(cabeca(2)).toContainText("R3");
  await expect(cabeca(0)).not.toContainText("E2E");
  await expect(cabeca(1)).not.toContainText("E2E");
  await expect(cabeca(2)).toContainText("E2E");
  await expect(cabeca(0)).not.toContainText("depende de");
  await expect(cabeca(1)).toContainText("depende de R1");
  await expect(cabeca(2)).toContainText("depende de R1");

  const ticketsDaR1 = rodadas.nth(0).locator(".ev-ticket");
  await expect(ticketsDaR1).toHaveCount(2);
  await expect(ticketsDaR1.nth(0)).toContainText("T1");
  await expect(ticketsDaR1.nth(0)).toContainText("Ler o cupom");
  await expect(ticketsDaR1.nth(0)).toContainText("Faz o ticket 1 da rodada 1.");
  await expect(ticketsDaR1.nth(0)).not.toContainText("depende de");
  await expect(ticketsDaR1.nth(1)).toContainText("T2");
  await expect(ticketsDaR1.nth(1)).toContainText("Validar a validade");
  await expect(ticketsDaR1.nth(1).locator(".md strong")).toHaveText("vencido");
  await expect(ticketsDaR1.nth(1)).toContainText("depende de T1");

  const criterioNaR1 = rodadas.nth(0).locator(".ev-criterios li", { hasText: "CA-1" });
  await expect(criterioNaR1).toContainText(
    "Dado um cupom do tipo 1, quando o cliente recarrega a página, então o cupom 1 continua aplicado",
  );
  const ausente = rodadas.nth(2).locator(".ev-criterios li", { hasText: "CA-9" });
  await expect(ausente).toContainText("critério ausente na demanda");
  await expect(rodadas.nth(2)).toContainText("Fechar o cupom ponta a ponta");
  await expect(rodadas.nth(2).locator(".ev-ticket")).toContainText("Provar o fluxo");
});

test("CA-4 e CA-5: a aba Arquivos e os arquivos previstos de cada rodada e ticket são árvores por pasta", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanoDeTresRodadas(fabriquinha.raiz);
  const caixa = await abrirOPlano(pagina, fabriquinha.base, "I-220");

  const rodadas = caixa.locator(".ev-rodada");
  const arquivosDaRodada = rodadas.nth(0).locator(":scope > .ev-arquivos");
  await expect(arquivosDaRodada.locator(":scope > .ev-arvore")).toBeHidden();
  await arquivosDaRodada.locator(":scope > summary").click();
  await expect(arquivosDaRodada.locator(":scope > summary")).toHaveText("Arquivos previstos 2");
  await expect(arquivosDaRodada.locator("summary .mono")).toHaveText(["src/carrinho/", "validade/"]);
  await expect(arquivosDaRodada.locator("li > .mono")).toHaveText(["regra.ts", "cupom.ts"]);

  const arquivosDoTicket = rodadas.nth(0).locator(".ev-ticket").nth(0).locator(".ev-arquivos");
  await arquivosDoTicket.locator(":scope > summary").click();
  await expect(arquivosDoTicket.locator(":scope > summary")).toHaveText("Arquivos previstos 1");
  await expect(arquivosDoTicket.locator("summary .mono")).toHaveText(["src/carrinho/"]);
  await expect(arquivosDoTicket.locator("li > .mono")).toHaveText(["cupom.ts"]);

  await caixa.getByRole("tab", { name: "Arquivos (6)" }).click();
  const arvore = caixa.locator("[data-painel=arquivos] .ev-arvore").first();
  await expect(arvore).toBeVisible();
  await expect(arvore.locator("summary")).toHaveText([
    "docs/guia/cupom/1",
    "e2e/1",
    "src/4",
    "carrinho/2",
    "validade/1",
    "server/1",
    "web/1",
  ]);
  const pastaWeb = arvore.locator("details").last();
  await expect(pastaWeb.locator(":scope > summary")).toHaveText("web/1");
  await expect(pastaWeb.locator("li > .mono")).toHaveText(["**"]);
});

test("CA-6: a aba Cobertura mostra a matriz de critérios por rodada, com o que está sem rodada em vermelho", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearPlanoDeTresRodadas(fabriquinha.raiz);
  const caixa = await abrirOPlano(pagina, fabriquinha.base, "I-220");

  await expect(caixa.locator(".ev-resumo .pill-falha")).toHaveText("CA-3 sem rodada");
  await caixa.getByRole("tab", { name: "Cobertura" }).click();
  const matriz = caixa.locator("[data-painel=cobertura] .ev-matriz");
  await expect(matriz.locator("thead th")).toHaveText(["Critério", "R1", "R2", "R3", ""]);
  const linha = (criterio: string) => matriz.locator("tbody tr", { hasText: criterio });
  await expect(matriz.locator("tbody tr")).toHaveCount(4);

  await expect(linha("CA-1")).toContainText("Dado um cupom do tipo 1");
  await expect(linha("CA-1").locator("td.ev-marca")).toHaveText(["●", "", ""]);
  await expect(linha("CA-2").locator("td.ev-marca")).toHaveText(["●", "●", ""]);
  await expect(linha("CA-2")).toContainText("2 rodadas");
  await expect(linha("CA-2").locator(".pill-falha")).toHaveCount(0);
  await expect(linha("CA-3").locator("td.ev-marca")).toHaveText(["", "", ""]);
  await expect(linha("CA-3")).toHaveClass(/ev-sem-rodada/);
  await expect(linha("CA-3").locator(".pill-falha")).toHaveText("sem rodada");
  await expect(linha("CA-9").locator("td.ev-marca")).toHaveText(["", "", "●"]);
  await expect(linha("CA-9")).toContainText("critério ausente na demanda");
});

test("CA-7: cada um dos outros 20 tipos abre numa visualização própria, com o resultado em pílula e sem JSON", async ({
  pagina,
  fabriquinha,
}) => {
  test.setTimeout(120_000);
  projeto(fabriquinha.raiz);
  semearUmaEvidenciaDeCadaTipo(fabriquinha.raiz);
  expect(EVIDENCIAS_DOS_OUTROS_20_TIPOS).toHaveLength(19);
  await pagina.goto(`${fabriquinha.base}/demandas/I-223`);

  for (const { nome, pilulaDoResumo } of EVIDENCIAS_DOS_OUTROS_20_TIPOS) {
    const caixa = await abrirChipDaEvidenciaDaDemanda(pagina, nome);
    const dados = caixa.locator(".dm-dados");
    await expect(dados, nome).not.toBeEmpty();
    await expect(caixa.locator("pre"), `${nome}: JSON cru na caixa`).toHaveCount(0);
    await expect(dados, `${nome}: chaves ou aspas de JSON`).not.toContainText(/[{}"]/);
    await expect(dados.locator(".ev-conteudo"), nome).toBeVisible();
    await expect(dados.locator(".dm-evidencia-generica"), `${nome}: caiu no genérico`).toHaveCount(0);
    if (pilulaDoResumo)
      await expect(dados.locator(`.ev-resumo .${pilulaDoResumo.classe}`), nome).toHaveText(pilulaDoResumo.texto);
    await pagina.keyboard.press("Escape");
    await expect(pagina.locator(CAIXA)).toHaveCount(0);
  }
});

test("CA-8: o plano antigo e o tipo sem visualização própria abrem na visualização genérica, sem JSON", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearEvidenciasSemVisualizacaoPropria(fabriquinha.raiz);

  const planoAntigo = await abrirOPlano(pagina, fabriquinha.base, "I-222");
  await expect(planoAntigo.locator(".ev-plano")).toHaveCount(0);
  await expect(planoAntigo.locator(".dm-evidencia-generica")).toContainText("Rodada antiga");
  await expect(planoAntigo.locator(".dm-evidencia-generica")).toContainText("Feito no formato antigo.");
  await expect(planoAntigo.locator(".dm-dados")).not.toContainText(/[{}"]/);
  await pagina.keyboard.press("Escape");
  await expect(pagina.locator(CAIXA)).toHaveCount(0);

  const limpeza = await abrirOsDadosDaLimpeza(pagina);
  const generica = limpeza.locator(".dm-evidencia-generica");
  await expect(generica.locator("dt").first()).toHaveText("removidas");
  await expect(generica.locator("dt", { hasText: "sobras" })).toBeVisible();
  await expect(generica.getByText("Nenhum item.")).toBeVisible();
  await expect(generica.locator("table th")).toHaveText(["tipo", "alvo"]);
  await expect(generica.locator("table tbody tr")).toHaveCount(2);
  await expect(generica.locator("table tbody tr").nth(0)).toContainText("worktrees/loja/I-222/demanda");
  await expect(limpeza.locator(".dm-dados")).not.toContainText(/[{}"]/);
  await expect(limpeza.locator("pre")).toHaveCount(0);
});

test("CA-9: a lista de anexos fica acima da visualização, a imagem abre na caixa e o HTML no iframe", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearEvidenciasSemVisualizacaoPropria(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-222`);

  const caixa = await abrirOsDadosDaLimpeza(pagina);
  const anexos = caixa.locator(".dm-anexos");
  await expect(anexos.getByRole("link", { name: "notas.txt" })).toBeVisible();
  await expect(anexos.getByRole("link", { name: "print.png" })).toBeVisible();
  await expect(anexos.getByRole("link", { name: "resumo.html" })).toBeVisible();
  const caixaDosAnexos = await anexos.boundingBox();
  const caixaDaVisualizacao = await caixa.locator(".dm-dados").boundingBox();
  expect(caixaDosAnexos?.y).toBeLessThan(caixaDaVisualizacao?.y ?? 0);
  await expect(caixa.locator(".dm-evidencia-generica")).toBeVisible();

  await anexos.getByRole("link", { name: "print.png" }).click();
  await expect(caixa.locator("img")).toBeVisible();
  await expect(caixa.locator("[data-caixa-titulo]")).toHaveText("print.png");
  await expect(caixa.getByRole("button", { name: "Dados" })).toHaveCount(0);
  await pagina.keyboard.press("Escape");

  await pagina.locator('.dm-artefatos [data-evidencia="Demonstração da limpeza · demanda"]').click();
  await expect(caixa.getByRole("button", { name: "Documento" })).toHaveAttribute("aria-pressed", "true");
  await expect(caixa.getByRole("link", { name: "Abrir em nova aba" })).toHaveAttribute("href", /resumo|anexos/);
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Resumo da limpeza" })).toBeVisible();
});

test("o seletor Documento | Dados sai da janela quando ela fecha e quando o Auditor volta para a página anterior", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearEvidenciasSemVisualizacaoPropria(fabriquinha.raiz);
  const seletor = pagina.locator("[data-caixa] [data-seletor-de-visao]");
  await pagina.goto(`${fabriquinha.base}/home`);
  await pagina.evaluate(() => {
    history.pushState(null, "", "/demandas/I-222");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const chipDaLimpeza = pagina.locator('.dm-artefatos [data-evidencia="Demonstração da limpeza · demanda"]');

  await chipDaLimpeza.click();
  await expect(seletor).toHaveCount(1);
  await pagina.keyboard.press("Escape");
  await expect(pagina.locator(CAIXA)).toHaveCount(0);
  await expect(seletor).toHaveCount(0);

  await chipDaLimpeza.click();
  await expect(seletor).toHaveCount(1);
  await pagina.goBack();
  await expect(pagina).toHaveURL(/\/home$/);
  await expect(seletor).toHaveCount(0);
});

interface MedidasDaCaixa {
  larguraDoCorpo: [number, number];
  larguraDosDados: [number, number];
  alturaDoCorpo: [number, number];
  rolagemVertical: string;
  larguraDaMatriz: [number, number] | null;
  celulasComPalavraQuebrada: string[];
}

async function medirACaixa(pagina: Page): Promise<MedidasDaCaixa> {
  return pagina.evaluate(() => {
    const corpo = document.querySelector<HTMLElement>("dialog[open] [data-caixa-corpo]");
    const dados = corpo?.querySelector<HTMLElement>(".dm-dados");
    const matriz = corpo?.querySelector<HTMLElement>(".ev-matriz:not([hidden])");
    if (!corpo || !dados) throw new Error("a caixa da evidência não abriu");
    const contexto = document.createElement("canvas").getContext("2d");
    const larguraDaPalavraMaisLonga = (celula: HTMLElement): number => {
      let maior = 0;
      const percurso = document.createTreeWalker(celula, NodeFilter.SHOW_TEXT);
      for (let no = percurso.nextNode(); no; no = percurso.nextNode()) {
        if (!no.parentElement) continue;
        const estiloDoTexto = getComputedStyle(no.parentElement);
        if (contexto) {
          contexto.font = estiloDoTexto.font;
          contexto.textRendering = estiloDoTexto.textRendering === "geometricprecision" ? "geometricPrecision" : "auto";
        }
        for (const palavra of (no.textContent ?? "").split(/[\s-]+/).filter(Boolean))
          maior = Math.max(maior, contexto?.measureText(palavra).width ?? 0);
      }
      return maior;
    };
    const celulasComPalavraQuebrada = [
      ...corpo.querySelectorAll<HTMLElement>(".dm-evidencia-tabela th, .dm-evidencia-tabela td"),
    ]
      .filter((celula) => celula.offsetParent !== null && !celula.querySelector(".mono"))
      .filter((celula) => {
        const estilo = getComputedStyle(celula);
        const utilizavel = celula.clientWidth - parseFloat(estilo.paddingLeft) - parseFloat(estilo.paddingRight);
        return larguraDaPalavraMaisLonga(celula) > utilizavel + 1;
      })
      .map((celula) => celula.innerText);
    return {
      celulasComPalavraQuebrada,
      larguraDoCorpo: [corpo.scrollWidth, corpo.clientWidth],
      larguraDosDados: [dados.scrollWidth, dados.clientWidth],
      alturaDoCorpo: [corpo.scrollHeight, corpo.clientHeight],
      rolagemVertical: getComputedStyle(corpo).overflowY,
      larguraDaMatriz: matriz && matriz.offsetParent !== null ? [matriz.scrollWidth, matriz.clientWidth] : null,
    };
  });
}

async function conferirEFotografar(
  pagina: Page,
  info: TestInfo,
  nome: string,
  { conteudoLongo, matrizLarga }: { conteudoLongo: boolean; matrizLarga: boolean },
): Promise<void> {
  const medidas = await medirACaixa(pagina);
  expect(medidas.larguraDoCorpo[0], `${nome}: o corpo da caixa rola na horizontal`).toBeLessThanOrEqual(
    medidas.larguraDoCorpo[1],
  );
  expect(medidas.larguraDosDados[0], `${nome}: o conteúdo passa da largura da caixa`).toBeLessThanOrEqual(
    medidas.larguraDosDados[1],
  );
  expect(["auto", "scroll"]).toContain(medidas.rolagemVertical);
  if (conteudoLongo)
    expect(medidas.alturaDoCorpo[0], `${nome}: o conteúdo cabe sem rolar`).toBeGreaterThan(medidas.alturaDoCorpo[1]);
  expect(medidas.celulasComPalavraQuebrada, `${nome}: células em que uma palavra quebra no meio`).toEqual([]);
  if (medidas.larguraDaMatriz) {
    const [conteudo, visivel] = medidas.larguraDaMatriz;
    if (matrizLarga) expect(conteudo, `${nome}: a matriz larga rola dentro do quadro`).toBeGreaterThan(visivel);
  }
  await info.attach(nome, { body: await pagina.locator(CAIXA).screenshot(), contentType: "image/png" });
}

test("CA-10: a caixa do plano grande, do plano antigo e do tipo genérico rola dentro da caixa a 1440 e a 375", async ({
  pagina,
  fabriquinha,
}, info) => {
  test.setTimeout(120_000);
  projeto(fabriquinha.raiz);
  semearPlanoGrande(fabriquinha.raiz);
  semearEvidenciasSemVisualizacaoPropria(fabriquinha.raiz);

  for (const [largura, altura] of [
    [1440, 900],
    [375, 812],
  ] as const) {
    await pagina.setViewportSize({ width: largura, height: altura });
    const sufixo = String(largura);

    const plano = await abrirOPlano(pagina, fabriquinha.base, "I-221");
    await expect(plano.locator(".ev-rodada")).toHaveCount(13);
    await expect(plano.locator(".ev-ticket")).toHaveCount(24);
    await expect(plano.getByRole("tab", { name: "Arquivos (178)" })).toBeVisible();
    await conferirEFotografar(pagina, info, `plano-rodadas-${sufixo}`, { conteudoLongo: true, matrizLarga: false });
    await plano.getByRole("tab", { name: "Cobertura" }).click();
    await expect(plano.locator("[data-painel=cobertura] tbody tr")).toHaveCount(4);
    await conferirEFotografar(pagina, info, `plano-cobertura-${sufixo}`, {
      conteudoLongo: false,
      matrizLarga: largura === 375,
    });
    await plano.getByRole("tab", { name: "Arquivos (178)" }).click();
    await conferirEFotografar(pagina, info, `plano-arquivos-${sufixo}`, { conteudoLongo: true, matrizLarga: false });
    await pagina.keyboard.press("Escape");

    const antigo = await abrirOPlano(pagina, fabriquinha.base, "I-222");
    await expect(antigo.locator(".dm-evidencia-generica")).toBeVisible();
    await conferirEFotografar(pagina, info, `plano-antigo-${sufixo}`, { conteudoLongo: false, matrizLarga: false });
    await pagina.keyboard.press("Escape");

    await abrirOsDadosDaLimpeza(pagina);
    await expect(pagina.locator(`${CAIXA} .dm-evidencia-generica`)).toBeVisible();
    await conferirEFotografar(pagina, info, `demonstracao-limpeza-${sufixo}`, {
      conteudoLongo: false,
      matrizLarga: false,
    });
    await pagina.keyboard.press("Escape");
  }
});

test("CA-10: a caixa de cada um dos outros 20 tipos rola dentro da caixa a 1440 e a 375, sem passar da largura", async ({
  pagina,
  fabriquinha,
}, info) => {
  test.setTimeout(180_000);
  projeto(fabriquinha.raiz);
  semearUmaEvidenciaDeCadaTipo(fabriquinha.raiz);

  for (const [largura, altura] of [
    [1440, 900],
    [375, 812],
  ] as const) {
    await pagina.setViewportSize({ width: largura, height: altura });
    await pagina.goto(`${fabriquinha.base}/demandas/I-223`);
    for (const { tipo, nome } of EVIDENCIAS_DOS_OUTROS_20_TIPOS) {
      await abrirChipDaEvidenciaDaDemanda(pagina, nome);
      await conferirEFotografar(pagina, info, `${tipo}-${String(largura)}`, {
        conteudoLongo: false,
        matrizLarga: false,
      });
      await pagina.keyboard.press("Escape");
      await expect(pagina.locator(CAIXA)).toHaveCount(0);
    }
  }
});
