import assert from "node:assert/strict";
import { test } from "node:test";
import { cenarioDemandas } from "../../../../../apoio-testes/servidor_web_de_teste.ts";
import {
  lerEventosDeArtefato,
  lerEventosDeInteracao,
  lerEventosDeVisita,
} from "../../../../modulos/interacao/publico.ts";

const SEMPRE = { de: "2020-01-01T00:00:00.000Z", ate: "2100-01-01T00:00:00.000Z" };
const SHA = "a".repeat(64);
const desenho = { tipo: "abertura_de_artefato", demanda: "I-206", tipoDeArtefato: "desenho_solucao", classe: "html" };

test("a abertura do HTML do desenho é gravada com o projeto da demanda e o instante do servidor, e a resposta é 204", async () => {
  const { banco, pedir } = await cenarioDemandas();

  const r = await pedir("/api/interacao/eventos", {
    metodo: "POST",
    corpo: { ...desenho, rodada: "I-206.R1", anexo: SHA },
  });

  assert.equal(r.status, 204);
  const [evento, ...outros] = lerEventosDeArtefato(banco, SEMPRE);
  assert.deepEqual(outros, []);
  assert.deepEqual(
    { ...evento, instante: undefined },
    {
      ...desenho,
      projeto: "loja",
      rodada: "I-206.R1",
      anexo: SHA,
      instante: undefined,
    },
  );
  assert.match(String(evento?.instante), /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.deepEqual(lerEventosDeInteracao(banco, SEMPRE), []);
});

test("o fim dos dados da evidência e a abertura do PR são aceitos sem anexo; o fim do vídeo, com anexo", async () => {
  const { banco, pedir } = await cenarioDemandas();
  const corpos = [
    { tipo: "fim_de_artefato", demanda: "I-206", tipoDeArtefato: "plano", ticket: "I-206.T1", classe: "dados" },
    { tipo: "abertura_de_artefato", demanda: "I-206", tipoDeArtefato: "pr", rodada: "I-206.R1", classe: "pr" },
    { tipo: "fim_de_artefato", demanda: "I-206", tipoDeArtefato: "video_demonstracao", classe: "video", anexo: SHA },
  ];

  for (const corpo of corpos)
    assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 204);

  assert.deepEqual(
    lerEventosDeArtefato(banco, SEMPRE).map(({ tipo, tipoDeArtefato, classe }) => [tipo, tipoDeArtefato, classe]),
    [
      ["fim_de_artefato", "plano", "dados"],
      ["abertura_de_artefato", "pr", "pr"],
      ["fim_de_artefato", "video_demonstracao", "video"],
    ],
  );
});

test("o evento inválido é recusado com 422 e nada é gravado", async () => {
  const { banco, pedir } = await cenarioDemandas();
  const invalidos = [
    {},
    { ...desenho, anexo: SHA, tipo: "clique" },
    { ...desenho, anexo: SHA, tipoDeArtefato: "inventado" },
    { ...desenho, anexo: SHA, classe: "pdf" },
    { ...desenho, anexo: SHA, demanda: "" },
    { ...desenho, anexo: SHA, tempo: 3 },
    { ...desenho, anexo: SHA, ticket: "I-206.T1", rodada: "I-206.R1" },
    desenho,
    { ...desenho, classe: "dados", anexo: SHA },
    { ...desenho, tipoDeArtefato: "pr", anexo: SHA },
    { tipo: "abertura_de_artefato", demanda: "I-206", tipoDeArtefato: "pr", classe: "html", anexo: SHA },
    { tipo: "fim_de_artefato", demanda: "I-206", tipoDeArtefato: "pr", classe: "pr" },
  ];

  for (const corpo of invalidos) {
    const r = await pedir("/api/interacao/eventos", { metodo: "POST", corpo });
    assert.equal(r.status, 422, JSON.stringify(corpo));
  }
  assert.match(
    String((await pedir("/api/interacao/eventos", { metodo: "POST", corpo: invalidos.at(-1) })).json().erro),
    /o PR só tem abertura/,
  );
  assert.deepEqual(lerEventosDeArtefato(banco, SEMPRE), []);
});

test("a demanda que não existe é 404, e sem o cookie da sessão é 401", async () => {
  const { pedir } = await cenarioDemandas();
  const corpo = { ...desenho, demanda: "I-999", anexo: SHA };

  assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 404);
  assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo, cookie: false })).status, 401);
});

test("a gravação que falha vai para o log e a resposta continua 204", async (t) => {
  const { banco, pedir } = await cenarioDemandas();
  banco.exec("DROP TABLE eventos_de_interacao");
  const noLog = t.mock.method(console, "error", () => undefined);

  const r = await pedir("/api/interacao/eventos", { metodo: "POST", corpo: { ...desenho, anexo: SHA } });

  assert.equal(r.status, 204);
  assert.equal(noLog.mock.callCount(), 1);
});

test("a visita, o clique e o fim da visita são gravados com o projeto e o instante do servidor, ligados pelo id da visita", async () => {
  const { banco, pedir } = await cenarioDemandas();
  const corpos = [
    { tipo: "visita_de_tela", visita: "v1", pagina: "metricas" },
    { tipo: "visita_de_tela", visita: "v2", pagina: "heatmap", projeto: "loja" },
    { tipo: "visita_de_tela", visita: "v3", pagina: "demanda", demanda: "I-206" },
    { tipo: "clique_na_visita", visita: "v3", elemento: "botao", demanda: "I-206" },
    { tipo: "fim_da_visita", visita: "v3", demanda: "I-206" },
  ];

  for (const corpo of corpos)
    assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 204);

  const eventos = lerEventosDeVisita(banco, SEMPRE);
  assert.deepEqual(
    eventos.map(({ instante: _, ...resto }) => resto),
    [
      { tipo: "visita_de_tela", visita: "v1", pagina: "metricas" },
      { tipo: "visita_de_tela", visita: "v2", pagina: "heatmap", projeto: "loja" },
      { tipo: "visita_de_tela", visita: "v3", pagina: "demanda", projeto: "loja", demanda: "I-206" },
      { tipo: "clique_na_visita", visita: "v3", elemento: "botao", projeto: "loja", demanda: "I-206" },
      { tipo: "fim_da_visita", visita: "v3", projeto: "loja", demanda: "I-206" },
    ],
  );
  assert.match(String(eventos[0]?.instante), /^\d{4}-\d\d-\d\dT[\d:.]+Z$/);
  assert.deepEqual(
    lerEventosDeVisita(banco, { ...SEMPRE, projeto: "loja" }).map(({ visita }) => visita),
    ["v2", "v3", "v3", "v3"],
  );
  assert.deepEqual(lerEventosDeArtefato(banco, SEMPRE), []);
  assert.deepEqual(lerEventosDeInteracao(banco, SEMPRE), []);
});

test("a visita às páginas de personas é aceita e gravada sem projeto nem demanda", async () => {
  const { banco, pedir } = await cenarioDemandas();
  for (const corpo of [
    { tipo: "visita_de_tela", visita: "v1", pagina: "personas" },
    { tipo: "visita_de_tela", visita: "v2", pagina: "persona" },
  ])
    assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 204, JSON.stringify(corpo));

  assert.deepEqual(
    lerEventosDeVisita(banco, SEMPRE).map(({ instante: _, ...resto }) => resto),
    [
      { tipo: "visita_de_tela", visita: "v1", pagina: "personas" },
      { tipo: "visita_de_tela", visita: "v2", pagina: "persona" },
    ],
  );
});

test("o evento de visita inválido é recusado com 422, a demanda ou o projeto que não existe é 404, e nada é gravado", async () => {
  const { banco, pedir } = await cenarioDemandas();
  const invalidos = [
    { tipo: "visita_de_tela", pagina: "metricas" },
    { tipo: "visita_de_tela", visita: "", pagina: "metricas" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "inventada" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "metricas", projeto: "loja" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "demanda" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "heatmap" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "metricas", tempo: 3 },
    { tipo: "clique_na_visita", visita: "v1", elemento: "Salvar" },
    { tipo: "clique_na_visita", visita: "v1", elemento: "botao", texto: "Salvar" },
    { tipo: "clique_na_visita", visita: "v1" },
    { tipo: "fim_da_visita", visita: "v1", permanencia: 3 },
  ];

  for (const corpo of invalidos)
    assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 422, JSON.stringify(corpo));
  for (const corpo of [
    { tipo: "fim_da_visita", visita: "v1", demanda: "I-999" },
    { tipo: "visita_de_tela", visita: "v1", pagina: "heatmap", projeto: "inexistente" },
  ])
    assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo })).status, 404, JSON.stringify(corpo));
  assert.deepEqual(lerEventosDeVisita(banco, SEMPRE), []);
});

test("a visita sem o cookie da sessão é 401, e a gravação que falha vai para o log e a resposta continua 204", async (t) => {
  const { banco, pedir } = await cenarioDemandas();
  const corpo = { tipo: "visita_de_tela", visita: "v1", pagina: "metricas" };
  assert.equal((await pedir("/api/interacao/eventos", { metodo: "POST", corpo, cookie: false })).status, 401);
  banco.exec("DROP TABLE eventos_de_interacao");
  const noLog = t.mock.method(console, "error", () => undefined);

  const r = await pedir("/api/interacao/eventos", { metodo: "POST", corpo });

  assert.equal(r.status, 204);
  assert.equal(noLog.mock.callCount(), 1);
});
