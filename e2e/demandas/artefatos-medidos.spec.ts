import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
import { gravarAgregadoPronto } from "../../apoio-testes/cenarios/cenarios_de_demanda.ts";
import { type AgregadoDemanda, gravarAnexos } from "../../apoio-testes/ciclo_de_vida/ciclo_de_vida_internos.ts";
import { registrarEventoDeInteracao, lerEventosDeArtefato } from "../../src/modulos/ciclo_de_vida/publico.ts";
import { guardarBytes } from "../../src/shared/armazenamento/arquivos.ts";
import { abrirBancoDaFabriquinha } from "../../src/server/system/banco_da_fabriquinha.ts";
import { expect, projeto, test } from "../apoio.ts";
import { abrirUsoDaFabriquinha, linhaDoArtefatoNoUso } from "../metricas-apoio.ts";

const HTML_ALTO = `<!doctype html><html><body><h1>Desenho alto</h1>${"<p>linha</p>".repeat(400)}<p id="fim">fim</p></body></html>`;
const HTML_CURTO = "<!doctype html><html><body><h1>Aula curta</h1></body></html>";
const TEXTO_LONGO = Array.from({ length: 400 }, (_, linha) => `linha ${String(linha + 1)} do log`).join("\n");
const MENSAGEM_LONGA = Array.from({ length: 200 }, (_, linha) => `parágrafo ${String(linha + 1)}`);
const SEGUNDOS_DO_VIDEO = 2;
const ENDERECO_DO_PR = "https://exemplo.com/pr/9";

const AUTOR = { tipo: "fabriquinha" };

function wavDeSilencio(segundos: number): Buffer {
  const taxa = 8000;
  const amostras = Buffer.alloc(taxa * segundos, 128);
  const cabecalho = Buffer.alloc(44);
  cabecalho.write("RIFF", 0);
  cabecalho.writeUInt32LE(36 + amostras.length, 4);
  cabecalho.write("WAVEfmt ", 8);
  cabecalho.writeUInt32LE(16, 16);
  cabecalho.writeUInt16LE(1, 20);
  cabecalho.writeUInt16LE(1, 22);
  cabecalho.writeUInt32LE(taxa, 24);
  cabecalho.writeUInt32LE(taxa, 28);
  cabecalho.writeUInt16LE(1, 32);
  cabecalho.writeUInt16LE(8, 34);
  cabecalho.write("data", 36);
  cabecalho.writeUInt32LE(amostras.length, 40);
  return Buffer.concat([cabecalho, amostras]);
}

const evidenciaDaDemanda = (demanda_id: string, tipo: string, dados: object, em: string) => ({
  demanda_id,
  tipo,
  dados,
  autor: AUTOR,
  em,
});

function agregadoSemeado(id: string, resto: object): AgregadoDemanda {
  return {
    demanda: {
      id,
      projeto: "loja",
      titulo: `Demanda ${id}`,
      tipo: "funcionalidade",
      descricao: "d",
      estado: "em_execucao",
      estado_alterado_em: new Date().toISOString(),
      criada_por: { tipo: "externo", ferramenta: "claude", sessao: id },
      enviada: true,
      branch: `fabriquinha/${id}`,
    },
    tickets: [],
    decisoes: [],
    evidencias: [],
    rodadas: [],
    dependencias_rodada: [],
    criterios_citados: [],
    dependencias_ticket: [],
    caminhos_ticket: [],
    arquivos_previstos_rodada: [],
    arquivos_previstos_demanda: [],
    versoes_plano: [],
    problemas: [],
    encerramentos_anteriores: [],
    tentativas: [],
    pull_requests: [],
    ...resto,
  } as unknown as AgregadoDemanda;
}

interface ArtefatosSemeados {
  shaDoHtmlAlto: string;
}

function semearArtefatos(raiz: string): ArtefatosSemeados {
  const banco = abrirBancoDaFabriquinha(raiz);
  const em = new Date().toISOString();
  gravarAgregadoPronto(
    banco,
    agregadoSemeado("I-301", {
      rodadas: [
        {
          demanda_id: "I-301",
          rodada_id: 1,
          titulo: "rodada 1",
          estado: "gate_pr",
          estado_alterado_em: em,
          e2e: false,
          branch: "fabriquinha/I-301-1",
        },
      ],
      tickets: [
        {
          demanda_id: "I-301",
          ticket_id: 1,
          etapa: "encerrar_rodada",
          estado: "em_execucao",
          estado_alterado_em: em,
          criado_por: AUTOR,
          rodada_id: 1,
        },
      ],
      evidencias: [
        evidenciaDaDemanda("I-301", "desenho_solucao", { resumo: "Desenho" }, em),
        evidenciaDaDemanda("I-301", "aula_codigo", { resumo: "Aula" }, em),
        evidenciaDaDemanda("I-301", "video_demonstracao", { roteiro: "Demonstração" }, em),
        evidenciaDaDemanda("I-301", "comprovacao_criterios", { criterios: [] }, em),
        evidenciaDaDemanda("I-301", "mensagem_pr", { paragrafos: MENSAGEM_LONGA }, em),
        {
          demanda_id: "I-301",
          ticket_id: 1,
          tipo: "pr_aberto",
          dados: { id: "9", url: ENDERECO_DO_PR },
          autor: AUTOR,
          em,
        },
      ],
      pull_requests: [
        { rodada_id: 1, numero: 9, url: ENDERECO_DO_PR, head: "abc123", estado: "aberto", atualizado_em: em },
      ],
    }),
  );
  const anexos = [
    ["desenho_solucao", "desenho.html", "text/html; charset=utf-8", Buffer.from(HTML_ALTO)],
    ["aula_codigo", "aula.html", "text/html; charset=utf-8", Buffer.from(HTML_CURTO)],
    ["video_demonstracao", "demo.wav", "video/wav", wavDeSilencio(SEGUNDOS_DO_VIDEO)],
    ["comprovacao_criterios", "log.txt", "text/plain; charset=utf-8", Buffer.from(TEXTO_LONGO)],
  ] as const;
  const guardados = anexos.map(([tipo, caminho, mime, conteudo]) => {
    const guardado = guardarBytes(banco, conteudo);
    gravarAnexos(banco, { demanda_id: "I-301", tipo }, [{ caminho, mime, ...guardado }]);
    return guardado;
  });
  banco.close();
  return { shaDoHtmlAlto: guardados[0]?.sha256 ?? "" };
}

function eventosGravados(raiz: string): string[] {
  const banco = abrirBancoDaFabriquinha(raiz);
  try {
    return lerEventosDeArtefato(banco, { de: "0000", ate: "9999-12-31T00:00:00.000Z" }).map(
      (evento) => `${evento.tipo}:${evento.demanda}:${evento.tipoDeArtefato}:${evento.classe}`,
    );
  } finally {
    banco.close();
  }
}

const contar = (eventos: string[], evento: string): number => eventos.filter((gravado) => gravado === evento).length;

const abertura = (tipoDeArtefato: string, classe: string) => `abertura_de_artefato:I-301:${tipoDeArtefato}:${classe}`;
const fim = (tipoDeArtefato: string, classe: string) => `fim_de_artefato:I-301:${tipoDeArtefato}:${classe}`;

async function abrirAbaDoAnexo(pagina: Page, nomeDoChip: string, nomeDoAnexo: string): Promise<Page> {
  await pagina.locator(`button[data-evidencia="${nomeDoChip}"]`).click();
  const [aba] = await Promise.all([
    pagina.context().waitForEvent("page"),
    pagina.locator("dialog[open]").getByRole("link", { name: nomeDoAnexo }).click(),
  ]);
  return aba;
}

const HTML_DA_AULA_DA_RODADA = (rodada_id: number) =>
  `<!doctype html><html><body><h1>Aula da rodada ${String(rodada_id)}</h1></body></html>`;

function semearDemandaComRodadasPorComecar(raiz: string): void {
  const banco = abrirBancoDaFabriquinha(raiz);
  const em = new Date().toISOString();
  const rodadas = (["concluida", "gate_pr", "implementar", "implementar"] as const).map((estado, indice) => ({
    demanda_id: "I-302",
    rodada_id: indice + 1,
    titulo: `rodada ${String(indice + 1)}`,
    estado,
    estado_alterado_em: em,
    e2e: false,
    branch: `fabriquinha/I-302-${String(indice + 1)}`,
  }));
  const encerramentos = [
    { rodada_id: 1, estado: "concluido" },
    { rodada_id: 2, estado: "em_execucao" },
  ];
  gravarAgregadoPronto(
    banco,
    agregadoSemeado("I-302", {
      rodadas,
      tickets: encerramentos.map(({ rodada_id, estado }) => ({
        demanda_id: "I-302",
        ticket_id: rodada_id,
        etapa: "encerrar_rodada",
        estado,
        estado_alterado_em: em,
        criado_por: AUTOR,
        rodada_id,
      })),
      evidencias: encerramentos.flatMap(({ rodada_id }) =>
        [
          { tipo: "comprovacao_criterios", dados: { criterios: [{ id: "CA-1", atendido: true }] } },
          { tipo: "execucao_testes", dados: { comandos: [{ codigoSaida: 0 }] } },
          { tipo: "matriz_fitness", dados: { linhas: [{ codigoSaida: 0 }] } },
          { tipo: "relatorio_sonar", dados: { issues: [] } },
          { tipo: "arquivos_alterados", dados: { arquivos: [{ adicionadas: 1259, removidas: 1187 }] } },
          { tipo: "aula_codigo", dados: { resumo: `Aula da rodada ${String(rodada_id)}` } },
        ].map((evidencia) => ({ ...evidencia, demanda_id: "I-302", ticket_id: rodada_id, autor: AUTOR, em })),
      ),
    }),
  );
  for (const { rodada_id } of encerramentos) {
    const guardado = guardarBytes(banco, Buffer.from(HTML_DA_AULA_DA_RODADA(rodada_id)));
    gravarAnexos(banco, { demanda_id: "I-302", ticket_id: rodada_id, tipo: "aula_codigo" }, [
      { caminho: "aula.html", mime: "text/html; charset=utf-8", ...guardado },
    ]);
  }
  banco.close();
}

test("a aula do código aparece no painel do PR e nos artefatos de cada rodada que já a entregou, com rodadas ainda por começar", async ({
  pagina,
  fabriquinha,
}, info) => {
  projeto(fabriquinha.raiz);
  semearDemandaComRodadasPorComecar(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-302`);
  await expect(pagina.locator("#pr-I-302\\.R2")).toBeVisible();
  await info.attach("aula-1440", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });

  const caixa = pagina.locator("dialog[open]");
  await pagina.locator("#pr-I-302\\.R2 .dm-indicador", { hasText: "Aula" }).click();
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Aula da rodada 2" })).toBeVisible();
  await pagina.keyboard.press("Escape");
  await expect(caixa).toHaveCount(0);

  await expect(pagina.locator(".dm-grupo-de-artefatos h3")).toHaveText(["Da rodada R2", "Da rodada R1"]);
  for (const rodada_id of [2, 1]) {
    await pagina
      .locator(".dm-grupo-de-artefatos", { hasText: `Da rodada R${String(rodada_id)}` })
      .locator('button[data-titulo="Aula do código"]')
      .click();
    await expect(
      caixa.frameLocator("iframe").getByRole("heading", { name: `Aula da rodada ${String(rodada_id)}` }),
    ).toBeVisible();
    await pagina.keyboard.press("Escape");
    await expect(caixa).toHaveCount(0);
  }

  await pagina.setViewportSize({ width: 375, height: 900 });
  expect(await pagina.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await info.attach("aula-375", { body: await pagina.screenshot({ fullPage: true }), contentType: "image/png" });
});

test("CA-1 a CA-3: o HTML do desenho abre na caixa; só rolar até o fim marca a leitura", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);
  const caixa = pagina.locator("dialog[open]");

  await pagina.locator('button[data-evidencia="Desenho da solução · demanda"]').click();
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Desenho alto" })).toBeVisible();
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(abertura("desenho_solucao", "html"));

  await pagina.keyboard.press("Escape");
  await expect(caixa).toHaveCount(0);
  expect(eventosGravados(fabriquinha.raiz)).not.toContain(fim("desenho_solucao", "html"));

  await pagina.locator('button[data-evidencia="Desenho da solução · demanda"]').click();
  await expect.poll(() => contar(eventosGravados(fabriquinha.raiz), abertura("desenho_solucao", "html"))).toBe(2);
  await caixa.frameLocator("iframe").locator("#fim").scrollIntoViewIfNeeded();
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("desenho_solucao", "html"));
});

test("CA-4 e CA-8: o HTML que cabe na caixa e os dados que ela rola chegam ao fim", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  await pagina.locator('button[data-evidencia="Aula do código · demanda"]').click();
  await expect
    .poll(() => eventosGravados(fabriquinha.raiz))
    .toEqual(expect.arrayContaining([abertura("aula_codigo", "html"), fim("aula_codigo", "html")]));
  await pagina.keyboard.press("Escape");

  await pagina.locator('button[data-evidencia="Mensagem do PR · demanda"]').click();
  await expect(pagina.locator("dialog[open] .dm-dados")).toContainText("parágrafo 200");
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(abertura("mensagem_pr", "dados"));
  expect(eventosGravados(fabriquinha.raiz)).not.toContain(fim("mensagem_pr", "dados"));
  await pagina.locator("dialog[open] [data-caixa-corpo]").evaluate((corpo) => {
    corpo.scrollTop = corpo.scrollHeight;
  });
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("mensagem_pr", "dados"));
});

test("CA-5 e CA-6: o vídeo abre no visualizador e só a reprodução até o fim, mesmo pulando, o marca", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  const aba = await abrirAbaDoAnexo(pagina, "Vídeo de demonstração · demanda", "demo.wav");
  await expect(aba).toHaveURL(/\/visualizador\?/);
  const video = aba.locator("video");
  await expect(video).toBeVisible();
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(abertura("video_demonstracao", "video"));
  expect(eventosGravados(fabriquinha.raiz)).not.toContain(fim("video_demonstracao", "video"));

  await video.evaluate(async (elemento: HTMLVideoElement) => {
    elemento.muted = true;
    await elemento.play();
    elemento.currentTime = elemento.duration - 0.4;
  });
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("video_demonstracao", "video"));
});

test("CA-7: o texto abre no visualizador e rolar até o fim o marca", async ({ pagina, fabriquinha }) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  const aba = await abrirAbaDoAnexo(pagina, "Comprovação dos critérios · demanda", "log.txt");
  await expect(aba.locator("[data-texto]")).toContainText("linha 400 do log");
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(abertura("comprovacao_criterios", "texto"));
  expect(eventosGravados(fabriquinha.raiz)).not.toContain(fim("comprovacao_criterios", "texto"));

  await aba.evaluate(() => {
    scrollTo(0, document.documentElement.scrollHeight);
  });
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("comprovacao_criterios", "texto"));
});

test("CA-6 e CA-10: abrir os dados do vídeo e o visualizador sem tocar não conta como visto até o fim no Uso da Fabriquinha", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  const aba = await abrirAbaDoAnexo(pagina, "Vídeo de demonstração · demanda", "demo.wav");
  await expect(aba.locator("video")).toBeVisible();
  await expect
    .poll(() => eventosGravados(fabriquinha.raiz))
    .toEqual(
      expect.arrayContaining([abertura("video_demonstracao", "dados"), abertura("video_demonstracao", "video")]),
    );
  await aba.close();

  await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
  await expect(await linhaDoArtefatoNoUso(pagina, "encerrar_rodada", "video_demonstracao")).toHaveText(
    /Vídeo de demonstração\s*escrito pelo agente\s*1 de 1\s*0 de 1/,
  );
});

test("CA-9: abrir o PR grava a abertura do tipo pr, e o Uso da Fabriquinha mostra a leitura como não medida", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.context().route(ENDERECO_DO_PR, (rota) => rota.fulfill({ status: 200, body: "<p>PR</p>" }));
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  const [aba] = await Promise.all([
    pagina.context().waitForEvent("page"),
    pagina.getByRole("link", { name: /Abrir PR #9/ }).click(),
  ]);
  await expect(aba).toHaveURL(ENDERECO_DO_PR);
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toEqual([abertura("pr", "pr")]);

  await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
  await expect(await linhaDoArtefatoNoUso(pagina, "encerrar_rodada", "pr")).toHaveText(
    /PR na hospedagem\s*gerado pela Fabriquinha\s*1 de 1\s*não medido\s*sem tokens/,
  );
});

test("CA-1 a CA-7 no Uso da Fabriquinha: o que foi aberto e lido aparece por tipo de artefato na etapa que o entrega, sem limiar nem sugestão", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);
  await pagina.locator('button[data-evidencia="Desenho da solução · demanda"]').click();
  await pagina.locator("dialog[open]").frameLocator("iframe").locator("#fim").scrollIntoViewIfNeeded();
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("desenho_solucao", "html"));
  await pagina.keyboard.press("Escape");
  await pagina.locator('button[data-evidencia="Aula do código · demanda"]').click();
  await expect.poll(() => eventosGravados(fabriquinha.raiz)).toContain(fim("aula_codigo", "html"));

  await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
  await expect(await linhaDoArtefatoNoUso(pagina, "entender_e_desenhar", "desenho_solucao")).toHaveText(
    /Desenho da solução\s*escrito na sua sessão\s*1 de 1\s*1 de 1\s*não medido/,
  );
  await expect(await linhaDoArtefatoNoUso(pagina, "encerrar_rodada", "aula_codigo")).toHaveText(
    /Aula do código\s*escrito pelo agente\s*1 de 1\s*1 de 1/,
  );
  await expect(await linhaDoArtefatoNoUso(pagina, "encerrar_rodada", "video_demonstracao")).toHaveText(
    /Vídeo de demonstração\s*escrito pelo agente\s*0 de 1\s*nada aberto/,
  );
  await expect(pagina.locator('details[data-etapa="encerrar_rodada"] > summary')).toHaveText(
    /Encerrar rodada\s*aprovação do PR\s*sem execução no período · entregou 5 artefatos\s*sem custo\s*1 de 5/,
  );
  await expect(pagina.getByRole("region", { name: "Fluxo por etapa" })).not.toContainText(/limiar|sugest/i);
});

test("CA-10 e CA-11: a linha do tipo mostra quantos foram abertos e lidos até o fim, e o nunca aberto mostra 0 e nada aberto", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  const banco = abrirBancoDaFabriquinha(fabriquinha.raiz);
  const em = new Date().toISOString();
  for (const id of ["I-302", "I-303", "I-304", "I-305"]) {
    gravarAgregadoPronto(
      banco,
      agregadoSemeado(id, { evidencias: [evidenciaDaDemanda(id, "plano", { titulo: "plano" }, em)] }),
    );
  }
  gravarAgregadoPronto(
    banco,
    agregadoSemeado("I-306", { evidencias: [evidenciaDaDemanda("I-306", "criterios_aceite", { criterios: [] }, em)] }),
  );
  const evento = (tipo: "abertura_de_artefato" | "fim_de_artefato", demanda: string) =>
    registrarEventoDeInteracao(banco, {
      tipo,
      projeto: "loja",
      demanda,
      instante: new Date().toISOString(),
      tipoDeArtefato: "plano",
      classe: "dados",
    });
  evento("abertura_de_artefato", "I-302");
  evento("fim_de_artefato", "I-302");
  evento("abertura_de_artefato", "I-303");
  banco.close();

  await abrirUsoDaFabriquinha(pagina, fabriquinha.base);
  await expect(await linhaDoArtefatoNoUso(pagina, "planejar", "plano")).toHaveText(
    /Plano\s*escrito pelo agente\s*2 de 4\s*1 de 2/,
  );
  await expect(await linhaDoArtefatoNoUso(pagina, "entender_e_desenhar", "criterios_aceite")).toHaveText(
    /Critérios de aceite\s*escrito na sua sessão\s*0 de 1\s*nada aberto/,
  );
  await expect(pagina.getByRole("region", { name: "Fluxo por etapa" })).not.toContainText(/limiar|sugest/i);
});

test("CA-12: com a rota de eventos falhando, o HTML, o vídeo e o PR abrem como sempre, sem mensagem de erro", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  semearArtefatos(fabriquinha.raiz);
  let tentativasDeGravar = 0;
  await pagina.context().route("**/api/interacao/eventos", (rota) => {
    tentativasDeGravar++;
    return rota.fulfill({ status: 500, body: '{"erro":"falhou"}' });
  });
  await pagina.context().route(ENDERECO_DO_PR, (rota) => rota.fulfill({ status: 200, body: "<p>PR</p>" }));
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);

  await pagina.locator('button[data-evidencia="Desenho da solução · demanda"]').click();
  const caixa = pagina.locator("dialog[open]");
  await expect(caixa.frameLocator("iframe").getByRole("heading", { name: "Desenho alto" })).toBeVisible();
  await pagina.keyboard.press("Escape");

  const abaDoVideo = await abrirAbaDoAnexo(pagina, "Vídeo de demonstração · demanda", "demo.wav");
  await expect(abaDoVideo.locator("video")).toBeVisible();
  await pagina.keyboard.press("Escape");

  const [abaDoPr] = await Promise.all([
    pagina.context().waitForEvent("page"),
    pagina.getByRole("link", { name: /Abrir PR #9/ }).click(),
  ]);
  await expect(abaDoPr).toHaveURL(ENDERECO_DO_PR);

  await expect.poll(() => tentativasDeGravar).toBeGreaterThanOrEqual(3);
  await expect(pagina.locator("[data-aviso]")).toBeHidden();
  await expect(abaDoVideo.locator("[data-aviso]")).toBeHidden();
  expect(eventosGravados(fabriquinha.raiz)).toEqual([]);
});

test("CA-13: baixar o HTML da caixa entrega o arquivo original, com o mesmo SHA-256 da demanda", async ({
  pagina,
  fabriquinha,
}) => {
  projeto(fabriquinha.raiz);
  const { shaDoHtmlAlto } = semearArtefatos(fabriquinha.raiz);
  await pagina.goto(`${fabriquinha.base}/demandas/I-301`);
  await pagina.locator('button[data-evidencia="Desenho da solução · demanda"]').click();
  await expect(
    pagina.locator("dialog[open]").frameLocator("iframe").getByRole("heading", { name: "Desenho alto" }),
  ).toBeVisible();

  const [download] = await Promise.all([
    pagina.waitForEvent("download"),
    pagina.locator("dialog[open]").getByRole("link", { name: "Baixar" }).click(),
  ]);
  expect(
    createHash("sha256")
      .update(readFileSync(await download.path()))
      .digest("hex"),
  ).toBe(shaDoHtmlAlto);
});
