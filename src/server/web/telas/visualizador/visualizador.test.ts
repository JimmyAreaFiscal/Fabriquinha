import assert from "node:assert/strict";
import { test } from "node:test";
import {
  anexoDoLink,
  enderecoDoVisualizador,
  mensagemDaFalhaDoAnexo,
  pedidoDoVisualizador,
  visualizador,
} from "./visualizador.ts";

const LINK = "/api/demandas/I-351/anexos/abc123?tipo=video_demonstracao&ticket=7";

test("o link do anexo entrega a demanda e o SHA-256; outro caminho, nada", () => {
  assert.deepEqual(anexoDoLink(LINK), { demanda: "I-351", anexo: "abc123" });
  assert.equal(anexoDoLink("/api/demandas/I-351/anexos/abc123"), undefined);
  assert.equal(anexoDoLink("https://fora/api/demandas/I-351/anexos/abc123?tipo=x"), undefined);
  assert.equal(anexoDoLink("/outra/coisa?tipo=x"), undefined);
});

test("o endereço do visualizador leva o arquivo e o artefato, e volta como o mesmo pedido", () => {
  const endereco = enderecoDoVisualizador(
    { tipoDeArtefato: "video_demonstracao", ticket: "I-351.T5", anexo: "abc123", classe: "video" },
    "demo & cia.mp4",
    LINK,
  );
  assert.equal(
    endereco,
    "/visualizador?arquivo=%2Fapi%2Fdemandas%2FI-351%2Fanexos%2Fabc123%3Ftipo%3Dvideo_demonstracao%26ticket%3D7&nome=demo+%26+cia.mp4&tipo=video_demonstracao&classe=video&ticket=I-351.T5",
  );
  const pedido = pedidoDoVisualizador(new URL(endereco, "http://x").searchParams);
  assert.deepEqual(pedido, {
    demanda: "I-351",
    nome: "demo & cia.mp4",
    link: LINK,
    artefato: { tipoDeArtefato: "video_demonstracao", ticket: "I-351.T5", anexo: "abc123", classe: "video" },
  });
});

test("o artefato da rodada leva a rodada, e o pedido sem nome usa um nome padrão", () => {
  const endereco = enderecoDoVisualizador(
    { tipoDeArtefato: "mensagem_pr", rodada: "I-351.R1", classe: "texto" },
    "",
    LINK,
  );
  assert.deepEqual(pedidoDoVisualizador(new URL(endereco, "http://x").searchParams), {
    demanda: "I-351",
    nome: "anexo",
    link: LINK,
    artefato: { tipoDeArtefato: "mensagem_pr", rodada: "I-351.R1", anexo: "abc123", classe: "texto" },
  });
});

test("o pedido que não aponta um vídeo ou texto de uma demanda é recusado", () => {
  const pedido = (busca: string) => pedidoDoVisualizador(new URLSearchParams(busca));
  const arquivo = `arquivo=${encodeURIComponent(LINK)}`;
  assert.equal(pedido(""), undefined);
  assert.equal(pedido(`${arquivo}&tipo=plano&classe=html`), undefined);
  assert.equal(pedido(`${arquivo}&classe=video`), undefined);
  assert.equal(pedido("arquivo=https%3A%2F%2Ffora%2Fx&tipo=plano&classe=video"), undefined);
  assert.ok(pedido(`${arquivo}&tipo=plano&classe=texto`));
});

const pedidoDe = (classe: "video" | "texto"): Parameters<typeof visualizador>[0] => ({
  demanda: "I-351",
  nome: "<b>demo</b>",
  link: LINK,
  artefato: { tipoDeArtefato: "video_demonstracao", anexo: "abc123", classe },
});

test("o vídeo abre com controles e o texto num pre vazio; os dois têm o botão de baixar o original", () => {
  const video = visualizador(pedidoDe("video"));
  assert.match(
    video,
    /<video controls src="\/api\/demandas\/I-351\/anexos\/abc123\?tipo=video_demonstracao&#38;ticket=7" data-video><\/video>/,
  );
  assert.doesNotMatch(video, /<pre/);
  const texto = visualizador(pedidoDe("texto"));
  assert.match(texto, /<pre class="dm-dados" data-texto><\/pre>/);
  assert.doesNotMatch(texto, /<video/);
  for (const html of [video, texto]) {
    assert.match(html, /<h1>&#60;b&#62;demo&#60;\/b&#62;<\/h1>/);
    assert.match(html, /<a class="btn" href="[^"]*ticket=7&#38;baixar" download>Baixar original<\/a>/);
  }
});

test("a falha ao abrir o anexo mostra o campo erro do corpo e, sem ele, a mensagem genérica com o status", async () => {
  const erro = "o anexo notas.txt está corrompido (restaure-o de um backup do armazenamento)";
  assert.equal(await mensagemDaFalhaDoAnexo(Response.json({ erro }, { status: 409 })), erro);
  const generica = (status: number): string => `Não foi possível abrir o anexo (${String(status)})`;
  assert.equal(await mensagemDaFalhaDoAnexo(new Response("<html>", { status: 502 })), generica(502));
  assert.equal(await mensagemDaFalhaDoAnexo(Response.json({ erro: 3 }, { status: 500 })), generica(500));
  assert.equal(await mensagemDaFalhaDoAnexo(Response.json(null, { status: 500 })), generica(500));
});
